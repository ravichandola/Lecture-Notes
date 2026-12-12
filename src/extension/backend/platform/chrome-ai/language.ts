import type {CaptionRow} from '../../domain/timeline.ts';
import {chromeAiGlobals} from '../ai/capabilities.ts';
import {promptNanoText} from './prompt.ts';

export const TRANSLATION_TARGETS = [
  {code: 'en', label: 'English'},
  {code: 'hi', label: 'Hindi'},
  {code: 'es', label: 'Spanish'},
  {code: 'fr', label: 'French'},
  {code: 'de', label: 'German'},
  {code: 'ja', label: 'Japanese'},
] as const;

export type TranslationTargetCode = (typeof TRANSLATION_TARGETS)[number]['code'];

export interface DetectedLanguageResult {
  language: string;
  confidence: number;
}

export async function detectLanguageWithChrome(
  text: string,
  signal?: AbortSignal,
): Promise<DetectedLanguageResult | null> {
  const sample = text.trim().slice(0, 1500);
  if (sample.length < 3) return null;
  const api = chromeAiGlobals().LanguageDetector;
  if (api?.create && api?.availability) {
    try {
      const status = await api.availability();
      if (status !== 'unavailable') {
        const detector = await api.create({signal});
        try {
          const results = await detector.detect(sample, {signal});
          const top = results[0];
          if (top?.detectedLanguage && top.detectedLanguage !== 'und') {
            return {language: top.detectedLanguage, confidence: top.confidence ?? 0};
          }
        } finally {
          detector.destroy();
        }
      }
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }
  if (/[\u0900-\u097f]/.test(sample)) return {language: 'hi', confidence: 0.9};
  return null;
}

function targetLabel(code: string): string {
  return TRANSLATION_TARGETS.find(item => item.code === code)?.label ?? code;
}

export async function translateTextWithChrome(
  text: string,
  {
    sourceLanguage,
    targetLanguage = 'en',
    signal,
  }: {sourceLanguage?: string; targetLanguage?: string; signal?: AbortSignal} = {},
): Promise<string> {
  const clean = text.trim();
  if (!clean) return '';

  const resolvedSource = sourceLanguage || (await detectLanguageWithChrome(clean, signal))?.language || 'en';
  if (resolvedSource === targetLanguage) return clean;

  const api = chromeAiGlobals().Translator;
  if (api?.create && api?.availability) {
    try {
      const status = await api.availability({sourceLanguage: resolvedSource, targetLanguage});
      if (status !== 'unavailable') {
        const translator = await api.create({sourceLanguage: resolvedSource, targetLanguage, signal});
        try {
          const translated = await translator.translate(clean, {signal});
          if (translated.trim()) return translated.trim();
        } finally {
          translator.destroy();
        }
      }
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }

  return (
    await promptNanoText(
      `Translate the following study text into ${targetLabel(targetLanguage)}. Keep technical identifiers and code intact. Return only the translated text.`,
      clean,
      signal,
    )
  ).trim();
}

/**
 * Pre-translates non-English captions into English using Chrome's Translator API when available,
 * preserving original timestamps so Nano notes stay accurate on foreign-language lectures.
 */
export async function translateCaptionsForNano(
  rows: readonly CaptionRow[],
  targetLanguage = 'en',
  signal?: AbortSignal,
): Promise<CaptionRow[]> {
  if (!rows.length) return [];
  const sample = rows
    .slice(0, 6)
    .map(r => r.text)
    .join(' ');
  const detected = await detectLanguageWithChrome(sample, signal).catch(() => null);
  if (!detected || detected.language === targetLanguage || detected.confidence < 0.65) {
    return [...rows];
  }

  const api = chromeAiGlobals().Translator;
  if (!api?.create || !api?.availability) return [...rows];
  try {
    const status = await api.availability({sourceLanguage: detected.language, targetLanguage});
    if (status === 'unavailable') return [...rows];
    const translator = await api.create({sourceLanguage: detected.language, targetLanguage, signal});
    try {
      const translated: CaptionRow[] = [];
      for (const row of rows) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        const text = (await translator.translate(row.text, {signal})).trim();
        translated.push({start: row.start, text: text || row.text});
      }
      return translated;
    } finally {
      translator.destroy();
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    return [...rows];
  }
}
