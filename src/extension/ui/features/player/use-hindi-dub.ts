import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {RefObject} from 'react';
import {
  DUB_MAX_HOLD_SECONDS,
  DUB_PRELOAD_LINES,
  buildDubCues,
  dubCueIndexAt,
  dubSpeechRate,
  nextDubAction,
  pendingTranslationIndexes,
} from '../../../backend/domain/dubbing.ts';
import type {DubCue, DubDuckLevel, DubHoldReason} from '../../../backend/domain/dubbing.ts';
import type {CaptionRow} from '../../../backend/domain/timeline.ts';
import {createHindiTranslator} from '../../../backend/platform/translate/hindi-translator.ts';
import type {HindiTranslator} from '../../../backend/platform/translate/hindi-translator.ts';
import {createHindiSpeech, listHindiVoices} from '../../../backend/platform/tts/hindi-speech.ts';
import type {HindiSpeech, HindiVoiceOption} from '../../../backend/platform/tts/hindi-speech.ts';

/**
 * Hindi audio (beta) for the NoteStream Player: translates the captions a few lines ahead of the playhead and speaks
 * each line at a natural pace while the original audio is ducked. When a line runs longer than its moment, the
 * video waits for it, like a dubbed video. Planning lives in domain/dubbing.ts,
 * translation and speech in platform/; this hook only wires them to the <video> element.
 */
export type HindiDubPhase = 'off' | 'starting' | 'on' | 'error';

export interface HindiDubState {
  phase: HindiDubPhase;
  /** Why the dub is holding the video right now ('' when it is not). */
  holdReason: DubHoldReason | '';
  message: string;
  /** Multiply the user's volume by this for the video's own audio. */
  duckFactor: number;
  /** Hindi voices installed in this browser/OS. */
  voices: HindiVoiceOption[];
  /** The voice speaking now ('' when off). */
  activeVoice: string;
  toggle: () => void;
  stop: () => void;
}

type VideoWithFrameCallback = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: () => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

const cueKey = (cue: DubCue) => cue.start.toFixed(1) + '|' + cue.text;

function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : 'Hindi audio stopped unexpectedly.';
}

function readyMessage(translator: HindiTranslator, speech: HindiSpeech) {
  return translator.engine === 'passthrough'
    ? 'Already in Hindi: reading captions aloud'
    : `Voice: ${speech.voiceName}`;
}

export function useHindiDub({
  videoRef,
  videoUrl,
  rows,
  duration,
  volume,
  muted,
  voiceName,
  duckLevel,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  videoUrl: string;
  rows: readonly CaptionRow[];
  duration: number;
  volume: number;
  muted: boolean;
  /** The learner's chosen voice; '' picks the best installed one. */
  voiceName: string;
  duckLevel: DubDuckLevel;
}): HindiDubState {
  const [phase, setPhase] = useState<HindiDubPhase>('off');
  const [message, setMessage] = useState('');
  const [holdReason, setHoldReason] = useState<DubHoldReason | ''>('');
  const [translator, setTranslator] = useState<HindiTranslator | null>(null);
  const [speech, setSpeech] = useState<HindiSpeech | null>(null);
  const [voices, setVoices] = useState<HindiVoiceOption[]>([]);

  const roundedDuration = Math.round(duration);
  const cues = useMemo(() => buildDubCues(rows, roundedDuration), [rows, roundedDuration]);
  const cuesRef = useRef(cues);
  cuesRef.current = cues;
  const translationsRef = useRef(new Map<string, string>());
  const outputRef = useRef({volume, muted});
  outputRef.current = {volume, muted};
  const startTokenRef = useRef(0);
  const voiceNameRef = useRef(voiceName);
  voiceNameRef.current = voiceName;
  /** The voice name the current speech engine was created for, so a menu change can be detected. */
  const requestedVoiceRef = useRef(voiceName);

  const translationOf = useCallback((index: number) => {
    const cue = cuesRef.current[index];
    return cue ? translationsRef.current.get(cueKey(cue)) : undefined;
  }, []);
  const isTranslated = useCallback((index: number) => translationOf(index) !== undefined, [translationOf]);

  /** Translates the next pending lines from `time`; resolves once they are stored. */
  const translateAhead = useCallback(
    async (engine: HindiTranslator, time: number, batchSize: number, signal?: AbortSignal) => {
      const cuesNow = cuesRef.current;
      const indexes = pendingTranslationIndexes(cuesNow, time, isTranslated, {batchSize});
      if (!indexes.length) return false;
      const batch = indexes.map(index => cuesNow[index]);
      const lines = await engine.translate(
        batch.map(cue => cue.text),
        signal,
      );
      batch.forEach((cue, position) => translationsRef.current.set(cueKey(cue), lines[position] ?? cue.text));
      return true;
    },
    [isTranslated],
  );

  const stop = useCallback((nextPhase: HindiDubPhase = 'off', nextMessage = '') => {
    startTokenRef.current++;
    // The engine effects below silence the voice and release the translator.
    setTranslator(null);
    setSpeech(null);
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
    const isCurrent = () => token === startTokenRef.current;
    setPhase('starting');
    setMessage('Getting Hindi audio ready…');
    const sample = cuesRef.current
      .slice(0, 6)
      .map(cue => cue.text)
      .join(' ');
    const requestedVoice = voiceNameRef.current;
    // Started inside the click so Chrome may download its translation model (needs a user gesture).
    const translatorPromise = createHindiTranslator(sample);
    void (async () => {
      let createdTranslator: HindiTranslator | null = null;
      try {
        const [nextTranslator, nextSpeech] = await Promise.all([translatorPromise, createHindiSpeech(requestedVoice)]);
        createdTranslator = nextTranslator;
        if (!isCurrent()) throw new DOMException('Aborted', 'AbortError');
        // Translate the first lines before reporting ready, so playback never starts on a silent gap.
        setMessage('Translating the first lines…');
        await translateAhead(nextTranslator, videoRef.current?.currentTime ?? 0, DUB_PRELOAD_LINES);
        if (!isCurrent()) throw new DOMException('Aborted', 'AbortError');
        requestedVoiceRef.current = requestedVoice;
        setTranslator(nextTranslator);
        setSpeech(nextSpeech);
        setPhase('on');
        setMessage(readyMessage(nextTranslator, nextSpeech));
      } catch (error) {
        if (!isCurrent()) {
          createdTranslator?.destroy();
          return;
        }
        createdTranslator?.destroy();
        setPhase('error');
        setMessage(errorMessage(error));
      }
    })();
  }, [phase, stop, translateAhead, videoRef]);

  // Voices can appear late (Chrome loads them asynchronously) or change when the OS adds one.
  useEffect(() => {
    let active = true;
    void listHindiVoices().then(list => {
      if (active) setVoices(list);
    });
    return () => {
      active = false;
    };
  }, []);

  // Switching voice in the menu while the dub plays swaps only the speech engine.
  useEffect(() => {
    if (!speech || !translator || requestedVoiceRef.current === voiceName) return;
    requestedVoiceRef.current = voiceName;
    let active = true;
    void createHindiSpeech(voiceName).then(
      next => {
        if (!active) return;
        setSpeech(next);
        setMessage(readyMessage(translator, next));
      },
      error => {
        if (active) setMessage(errorMessage(error));
      },
    );
    return () => {
      active = false;
    };
  }, [voiceName, speech, translator]);

  // A different video means different lines.
  useEffect(() => {
    translationsRef.current = new Map();
  }, [videoUrl]);

  useEffect(
    () => () => {
      startTokenRef.current++;
    },
    [],
  );
  useEffect(() => () => translator?.destroy(), [translator]);
  useEffect(() => () => speech?.cancel(), [speech]);

  useEffect(() => {
    const video = videoRef.current as VideoWithFrameCallback | null;
    if (!translator || !speech || !video) return;
    const voice: HindiSpeech = speech;
    const abort = new AbortController();
    let lastStarted = -1;
    let speakingIndex = -1;
    let translating = false;
    let frameHandle = 0;
    let frameKind: 'video' | 'animation' | '' = '';
    /** Set while the dub itself has paused the video to wait for a line. */
    let hold: DubHoldReason | '' = '';
    let holdTimer: ReturnType<typeof setTimeout> | undefined;
    /** The next play/pause event was caused by the dub, not the learner. */
    let ownPlay = false;
    let ownPause = false;

    const publishHold = (reason: DubHoldReason | '') => {
      hold = reason;
      setHoldReason(reason);
    };

    const startHold = (reason: DubHoldReason) => {
      if (hold === reason) return;
      const wasHolding = Boolean(hold);
      publishHold(reason);
      if (!wasHolding) {
        clearTimeout(holdTimer);
        holdTimer = setTimeout(onHoldTimeout, DUB_MAX_HOLD_SECONDS * 1000);
      }
      if (!video.paused) {
        ownPause = true;
        video.pause();
      }
    };

    const endHold = () => {
      if (!hold) return;
      clearTimeout(holdTimer);
      publishHold('');
      if (video.paused && !video.ended) {
        ownPlay = true;
        void video.play().catch(() => {
          ownPlay = false;
        });
      }
    };

    /** Safety net: a voice that never reports finishing, or a translation that never arrives. */
    function onHoldTimeout() {
      if (hold === 'voice') {
        speakingIndex = -1;
        voice.cancel();
      } else if (hold === 'translation') {
        lastStarted = dubCueIndexAt(cuesRef.current, video!.currentTime);
      }
      endHold();
      tick();
    }

    const silence = () => {
      speakingIndex = -1;
      lastStarted = -1;
      voice.cancel();
    };

    const pumpTranslations = () => {
      if (translating || abort.signal.aborted) return;
      translating = true;
      void translateAhead(translator, video.currentTime, 4, abort.signal).then(
        didWork => {
          translating = false;
          if (didWork && !abort.signal.aborted) tick();
        },
        error => {
          translating = false;
          if (!abort.signal.aborted) stop('error', errorMessage(error));
        },
      );
    };

    function tick() {
      if (!video || abort.signal.aborted) return;
      pumpTranslations();
      // A pause by the learner stops the dub; a pause by the dub (a hold) keeps deciding.
      if (video.seeking || (video.paused && !hold)) return;

      const cuesNow = cuesRef.current;
      const time = video.currentTime;
      const action = nextDubAction({cues: cuesNow, time, lastStarted, speakingIndex, isTranslated});
      if (action.type === 'hold') {
        startHold(action.reason);
        return;
      }
      if (action.type === 'none') {
        endHold();
        return;
      }
      const index = action.index;
      const text = translationOf(index) ?? cuesNow[index].text;
      const {volume: userVolume, muted: isMuted} = outputRef.current;
      lastStarted = index;
      speakingIndex = index;
      void voice
        .speak(text, {
          rate: dubSpeechRate(video.playbackRate),
          volume: isMuted ? 0 : userVolume,
        })
        .then(() => {
          if (speakingIndex !== index) return;
          speakingIndex = -1;
          tick();
        });
      endHold();
    }

    // timeupdate fires only ~4×/s; checking on every rendered frame starts each line within a frame of its cue.
    const cancelFrame = () => {
      if (frameKind === 'video') video.cancelVideoFrameCallback?.(frameHandle);
      else if (frameKind === 'animation') cancelAnimationFrame(frameHandle);
      frameKind = '';
    };
    const onFrame = () => {
      frameKind = '';
      tick();
      scheduleFrame();
    };
    function scheduleFrame() {
      if (abort.signal.aborted || video!.paused || frameKind) return;
      if (typeof video!.requestVideoFrameCallback === 'function') {
        frameKind = 'video';
        frameHandle = video!.requestVideoFrameCallback(onFrame);
      } else {
        frameKind = 'animation';
        frameHandle = requestAnimationFrame(onFrame);
      }
    }

    const onPlay = () => {
      if (ownPlay) {
        ownPlay = false;
      } else if (hold) {
        // The learner pressed play while the video waited: cut the finishing line and speak the next one now,
        // or, if the next line is still being translated, skip it rather than pausing again.
        const skippedTranslation = hold === 'translation';
        clearTimeout(holdTimer);
        publishHold('');
        silence();
        if (skippedTranslation) lastStarted = dubCueIndexAt(cuesRef.current, video.currentTime);
      }
      tick();
      scheduleFrame();
    };
    const onPause = () => {
      cancelFrame();
      if (ownPause) {
        ownPause = false;
        return;
      }
      clearTimeout(holdTimer);
      publishHold('');
      silence();
    };
    const onSeeking = () => {
      silence();
      endHold();
    };

    // timeupdate stays as a fallback: frame callbacks pause in background tabs.
    video.addEventListener('timeupdate', tick);
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('seeking', onSeeking);
    video.addEventListener('seeked', tick);
    if (!video.paused) {
      tick();
      scheduleFrame();
    }
    return () => {
      abort.abort();
      cancelFrame();
      clearTimeout(holdTimer);
      video.removeEventListener('timeupdate', tick);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('seeking', onSeeking);
      video.removeEventListener('seeked', tick);
      voice.cancel();
      // Turning the dub off mid-hold must not leave the video paused.
      if (hold && video.paused && !video.ended) void video.play().catch(() => {});
      setHoldReason('');
    };
  }, [translator, speech, videoRef, videoUrl, stop, translateAhead, translationOf, isTranslated]);

  return {
    phase,
    holdReason: phase === 'on' ? holdReason : '',
    message,
    duckFactor: phase === 'on' ? duckLevel : 1,
    voices,
    activeVoice: phase === 'on' ? (speech?.voiceName ?? '') : '',
    toggle,
    stop,
  };
}
