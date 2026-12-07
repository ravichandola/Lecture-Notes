import {chromeAiGlobals} from '../ai/capabilities.ts';
import type {ChromeSummarizerOptions} from './types.ts';

export async function isSummarizerAvailable(): Promise<boolean> {
  const api = chromeAiGlobals().Summarizer;
  if (!api?.availability) return false;
  try {
    return (await api.availability({type: 'key-points', format: 'markdown', outputLanguage: 'en'})) !== 'unavailable';
  } catch {
    return false;
  }
}

export async function summarizeWithChrome(
  input: string,
  {
    type = 'key-points',
    format = 'markdown',
    length = 'medium',
    sharedContext = '',
    context = '',
    outputLanguage = 'en',
    signal,
  }: Omit<ChromeSummarizerOptions, 'monitor'> & {context?: string} = {},
): Promise<string> {
  const clean = input.trim();
  if (!clean) return '';
  const api = chromeAiGlobals().Summarizer;
  if (!api?.create) throw new Error('Chrome Summarizer API is unavailable in this browser.');

  const status = await api.availability({type, format, outputLanguage});
  if (status === 'unavailable') throw new Error('Chrome Summarizer is not available on this device.');

  const instance = await api.create({
    type,
    format,
    length,
    sharedContext: sharedContext || undefined,
    expectedInputLanguages: ['en'],
    outputLanguage,
    signal,
  });
  try {
    return (await instance.summarize(clean, {context: context || undefined, signal})).trim();
  } finally {
    instance.destroy();
  }
}

export function extractBulletLines(markdown: string): string[] {
  return markdown
    .split(/\r?\n/)
    .map(line => line.replace(/^\s*(?:[-*•]+|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
}
