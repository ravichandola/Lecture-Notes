import {packNumberedLines, unpackNumberedLines} from '../../domain/dubbing.ts';
import {chromeAiGlobals} from '../ai/capabilities.ts';
import {readGeminiSessionKey} from '../ai/router.ts';
import {detectLanguageWithChrome} from '../chrome-ai/language.ts';
import type {ChromeTranslatorInstance} from '../chrome-ai/types.ts';
import {translateTextWithGemini} from '../gemini.ts';

/**
 * Turns lecture lines into Hindi for the player's dub. Callers see one small interface; which engine runs
 * (Chrome's on-device Translator, the user's Gemini key, or nothing when the lecture is already Hindi) is
 * decided here.
 */
export type HindiTranslatorEngine = 'chrome' | 'gemini' | 'passthrough';

export interface HindiTranslator {
  readonly engine: HindiTranslatorEngine;
  /** Translates each line; the result has the same length and order. */
  translate(lines: readonly string[], signal?: AbortSignal): Promise<string[]>;
  destroy(): void;
}

export class HindiTranslatorUnavailableError extends Error {
  constructor() {
    super('Hindi translation needs Chrome\'s built-in Translator (Chrome 138+) or a Gemini key.');
    this.name = 'HindiTranslatorUnavailableError';
  }
}

const TARGET = 'hi';

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
}

function passthroughTranslator(): HindiTranslator {
  return {
    engine: 'passthrough',
    translate: async lines => [...lines],
    destroy: () => {},
  };
}

function chromeTranslator(instance: ChromeTranslatorInstance): HindiTranslator {
  return {
    engine: 'chrome',
    async translate(lines, signal) {
      throwIfAborted(signal);
      // One request per line, all in flight together: the batch is ready as soon as its slowest line is.
      const translated = await Promise.all(lines.map(line => instance.translate(line, {signal})));
      return translated.map((text, index) => text.trim() || lines[index]);
    },
    destroy: () => instance.destroy(),
  };
}

function geminiTranslator(apiKey: string): HindiTranslator {
  const label = 'Hindi in Devanagari script. Keep each [n] line number at the start of its line';
  return {
    engine: 'gemini',
    async translate(lines, signal) {
      if (!lines.length) return [];
      // One request per batch; fall back to one per line when the numbered reply does not line up.
      const reply = await translateTextWithGemini(apiKey, packNumberedLines(lines), label, signal);
      const unpacked = unpackNumberedLines(reply, lines.length);
      if (unpacked) return unpacked.map((text, index) => text || lines[index]);
      const out: string[] = [];
      for (const line of lines) {
        throwIfAborted(signal);
        out.push((await translateTextWithGemini(apiKey, line, 'Hindi in Devanagari script', signal)).trim() || line);
      }
      return out;
    },
    destroy: () => {},
  };
}

/**
 * Picks the best available engine. Call it from a click handler: Chrome only downloads a missing translation
 * model while the page has a fresh user gesture.
 */
export async function createHindiTranslator(sample: string, signal?: AbortSignal): Promise<HindiTranslator> {
  const detected = await detectLanguageWithChrome(sample, signal).catch(() => null);
  if (detected?.language === TARGET && detected.confidence >= 0.6) return passthroughTranslator();
  const sourceLanguage = detected && detected.confidence >= 0.6 ? detected.language : 'en';

  const api = chromeAiGlobals().Translator;
  if (api?.availability && api.create) {
    try {
      const status = await api.availability({sourceLanguage, targetLanguage: TARGET});
      if (status !== 'unavailable') {
        return chromeTranslator(await api.create({sourceLanguage, targetLanguage: TARGET, signal}));
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      // Fall through to Gemini.
    }
  }

  throwIfAborted(signal);
  const key = await readGeminiSessionKey();
  if (key) return geminiTranslator(key);
  throw new HindiTranslatorUnavailableError();
}
