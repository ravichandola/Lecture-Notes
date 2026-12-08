import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {RefObject} from 'react';
import {DUB_DUCK_LEVEL, buildDubCues, dubCueIndexAt, fitSpeechRate, nextDubAction, pendingTranslationIndexes} from '../../domain/dubbing.ts';
import type {DubCue} from '../../domain/dubbing.ts';
import type {CaptionRow} from '../../domain/timeline.ts';
import {createHindiTranslator} from '../../platform/translate/hindi-translator.ts';
import type {HindiTranslator} from '../../platform/translate/hindi-translator.ts';
import {createHindiSpeech} from '../../platform/tts/hindi-speech.ts';
import type {HindiSpeech} from '../../platform/tts/hindi-speech.ts';

/**
 * Hindi audio (beta) for the local player: translates the captions a few lines ahead of the playhead and speaks
 * each line in time with the video while the original audio is ducked. Planning lives in domain/dubbing.ts,
 * translation and speech in platform/; this hook only wires them to the <video> element's events.
 */
export type HindiDubPhase = 'off' | 'starting' | 'on' | 'error';

export interface HindiDubState {
  phase: HindiDubPhase;
  /** True while the line at the playhead is still being translated. */
  catchingUp: boolean;
  message: string;
  /** Multiply the user's volume by this for the video's own audio. */
  duckFactor: number;
  toggle: () => void;
}

interface Engines {
  translator: HindiTranslator;
  speech: HindiSpeech;
}

const cueKey = (cue: DubCue) => cue.start.toFixed(1) + '|' + cue.text;

function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : 'Hindi audio stopped unexpectedly.';
}

export function useHindiDub({
  videoRef,
  videoUrl,
  rows,
  duration,
  volume,
  muted,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  videoUrl: string;
  rows: readonly CaptionRow[];
  duration: number;
  volume: number;
  muted: boolean;
}): HindiDubState {
  const [phase, setPhase] = useState<HindiDubPhase>('off');
  const [message, setMessage] = useState('');
  const [catchingUp, setCatchingUp] = useState(false);
  const [engines, setEngines] = useState<Engines | null>(null);

  const roundedDuration = Math.round(duration);
  const cues = useMemo(() => buildDubCues(rows, roundedDuration), [rows, roundedDuration]);
  const cuesRef = useRef(cues);
  cuesRef.current = cues;
  const translationsRef = useRef(new Map<string, string>());
  const outputRef = useRef({volume, muted});
  outputRef.current = {volume, muted};
  const startTokenRef = useRef(0);

  const stop = useCallback((nextPhase: HindiDubPhase = 'off', nextMessage = '') => {
    startTokenRef.current++;
    // The [engines] effect cleanup below silences the voice and releases the translator.
    setEngines(null);
    setCatchingUp(false);
    setPhase(nextPhase);
    setMessage(nextMessage);
  }, []);

  const toggle = useCallback(() => {
    if (phase === 'on' || phase === 'starting') {
      stop();
      return;
    }
    if (!cuesRef.current.length) {
      setPhase('error');
      setMessage('Load subtitles or transcribe this video first.');
      return;
    }
    const token = ++startTokenRef.current;
    setPhase('starting');
    setMessage('Getting Hindi audio ready…');
    const sample = cuesRef.current.slice(0, 6).map(cue => cue.text).join(' ');
    // Started inside the click so Chrome may download its translation model (needs a user gesture).
    void Promise.all([createHindiTranslator(sample), createHindiSpeech()]).then(([translator, speech]) => {
      if (token !== startTokenRef.current) {
        translator.destroy();
        return;
      }
      setEngines({translator, speech});
      setPhase('on');
      setMessage(translator.engine === 'passthrough' ? 'Already in Hindi: reading captions aloud' : `Voice: ${speech.voiceName}`);
    }, error => {
      if (token === startTokenRef.current) {
        setPhase('error');
        setMessage(errorMessage(error));
      }
    });
  }, [phase, stop]);

  // A different video means different lines.
  useEffect(() => {
    translationsRef.current = new Map();
  }, [videoUrl]);

  // Release the translator and silence the voice when the player closes.
  useEffect(() => () => {
    startTokenRef.current++;
  }, []);
  useEffect(() => () => {
    engines?.speech.cancel();
    engines?.translator.destroy();
  }, [engines]);

  useEffect(() => {
    const video = videoRef.current;
    if (!engines || !video) return;
    const {translator, speech} = engines;
    const abort = new AbortController();
    let lastStarted = -1;
    let speakingIndex = -1;
    let translating = false;

    const translationOf = (index: number) => {
      const cue = cuesRef.current[index];
      return cue ? translationsRef.current.get(cueKey(cue)) : undefined;
    };
    const isTranslated = (index: number) => translationOf(index) !== undefined;

    const silence = () => {
      speakingIndex = -1;
      lastStarted = -1;
      speech.cancel();
    };

    const pumpTranslations = () => {
      if (translating || abort.signal.aborted) return;
      const cuesNow = cuesRef.current;
      const indexes = pendingTranslationIndexes(cuesNow, video.currentTime, isTranslated);
      if (!indexes.length) return;
      translating = true;
      const batch = indexes.map(index => cuesNow[index]);
      void translator.translate(batch.map(cue => cue.text), abort.signal).then(lines => {
        batch.forEach((cue, position) => translationsRef.current.set(cueKey(cue), lines[position] ?? cue.text));
      }, error => {
        if (abort.signal.aborted) return;
        stop('error', errorMessage(error));
      }).finally(() => {
        translating = false;
        if (!abort.signal.aborted) tick();
      });
    };

    const tick = () => {
      pumpTranslations();
      const cuesNow = cuesRef.current;
      const time = video.currentTime;
      const active = dubCueIndexAt(cuesNow, time);
      setCatchingUp(active >= 0 && !isTranslated(active));
      if (video.paused || video.seeking) return;

      const action = nextDubAction({cues: cuesNow, time, lastStarted, speakingIndex, isTranslated});
      if (action.type !== 'speak') return;
      if (action.interrupt) speech.cancel();
      const cue = cuesNow[action.index];
      const text = translationOf(action.index) ?? cue.text;
      const {volume: userVolume, muted: isMuted} = outputRef.current;
      lastStarted = action.index;
      speakingIndex = action.index;
      const index = action.index;
      void speech.speak(text, {
        rate: fitSpeechRate(text, cue.end - time, video.playbackRate),
        volume: isMuted ? 0 : userVolume,
      }).then(() => {
        if (speakingIndex === index) speakingIndex = -1;
      });
    };

    video.addEventListener('timeupdate', tick);
    video.addEventListener('play', tick);
    video.addEventListener('pause', silence);
    video.addEventListener('seeking', silence);
    video.addEventListener('seeked', tick);
    tick();
    return () => {
      abort.abort();
      video.removeEventListener('timeupdate', tick);
      video.removeEventListener('play', tick);
      video.removeEventListener('pause', silence);
      video.removeEventListener('seeking', silence);
      video.removeEventListener('seeked', tick);
      speech.cancel();
    };
  }, [engines, videoRef, videoUrl, stop]);

  return {
    phase,
    catchingUp: phase === 'on' && catchingUp,
    message,
    duckFactor: phase === 'on' ? DUB_DUCK_LEVEL : 1,
    toggle,
  };
}
