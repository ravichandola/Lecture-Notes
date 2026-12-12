/**
 * Speaks Hindi lines through the browser's Web Speech API. Callers only see `speak` and `cancel`; finding a
 * Hindi voice and Chrome's speechSynthesis quirks stay in this file.
 */
export interface HindiSpeech {
  readonly voiceName: string;
  /** Resolves when the line finishes or is cancelled. */
  speak(text: string, options: {rate: number; volume: number}): Promise<void>;
  cancel(): void;
}

export class HindiVoiceUnavailableError extends Error {
  constructor(reason: 'no-speech-api' | 'no-voice') {
    super(
      reason === 'no-speech-api'
        ? 'This browser cannot synthesise speech.'
        : "No Hindi voice is installed. Add one in your system's speech settings, then try again.",
    );
    this.name = 'HindiVoiceUnavailableError';
  }
}

function speechApi(): SpeechSynthesis | null {
  return typeof globalThis.speechSynthesis === 'object' && typeof SpeechSynthesisUtterance === 'function'
    ? globalThis.speechSynthesis
    : null;
}

/** Chrome fills the voice list asynchronously; wait briefly for it. */
function loadVoices(api: SpeechSynthesis, timeoutMs = 2000): Promise<SpeechSynthesisVoice[]> {
  const now = api.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      api.removeEventListener('voiceschanged', done);
      resolve(api.getVoices());
    };
    const timer = setTimeout(done, timeoutMs);
    api.addEventListener('voiceschanged', done);
  });
}

type VoiceLike = Pick<SpeechSynthesisVoice, 'lang' | 'name'> & Partial<Pick<SpeechSynthesisVoice, 'localService'>>;

const isHindi = (voice: VoiceLike) => /^hi([-_]|$)/i.test(voice.lang);

/**
 * The learner's chosen voice when it is installed; otherwise a Google voice (clearer than most system voices),
 * then hi-IN, then any Hindi voice.
 */
export function pickHindiVoice<T extends VoiceLike>(voices: readonly T[], preferredName = ''): T | null {
  const hindi = voices.filter(isHindi);
  return (
    (preferredName ? hindi.find(voice => voice.name === preferredName) : undefined) ??
    hindi.find(voice => /google/i.test(voice.name)) ??
    hindi.find(voice => /^hi[-_]IN$/i.test(voice.lang)) ??
    hindi[0] ??
    null
  );
}

/** A Hindi voice the learner can pick. On-device voices start speaking faster than network (Google) ones. */
export interface HindiVoiceOption {
  name: string;
  onDevice: boolean;
}

export async function listHindiVoices(): Promise<HindiVoiceOption[]> {
  const api = speechApi();
  if (!api) return [];
  return (await loadVoices(api)).filter(isHindi).map(voice => ({name: voice.name, onDevice: voice.localService}));
}

export async function createHindiSpeech(preferredName = ''): Promise<HindiSpeech> {
  const api = speechApi();
  if (!api) throw new HindiVoiceUnavailableError('no-speech-api');
  const voices = await loadVoices(api);
  const voice = pickHindiVoice(voices, preferredName);
  if (!voice) throw new HindiVoiceUnavailableError('no-voice');

  let current: SpeechSynthesisUtterance | null = null;

  return {
    voiceName: voice.name,
    speak(text, {rate, volume}) {
      return new Promise<void>(resolve => {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.voice = voice;
        utterance.lang = voice.lang;
        utterance.rate = rate;
        utterance.volume = Math.max(0, Math.min(1, volume));
        const finish = () => {
          if (current === utterance) current = null;
          resolve();
        };
        // cancel() fires 'error' with 'interrupted'/'canceled'; both just end the line.
        utterance.onend = finish;
        utterance.onerror = finish;
        current = utterance;
        api.speak(utterance);
      });
    },
    cancel() {
      current = null;
      api.cancel();
    },
  };
}
