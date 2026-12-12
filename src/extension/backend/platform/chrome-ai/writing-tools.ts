import {DEFAULT_LANGUAGE, getLanguage} from '../../domain/languages.ts';
import {chromeAiGlobals} from '../ai/capabilities.ts';
import {promptNanoText} from './prompt.ts';

export type RewriteStyle = 'shorter' | 'longer' | 'simpler' | 'formal';
export type TextTransformAction = 'expand' | 'proofread' | RewriteStyle;

function rewriterOptionsFor(style: RewriteStyle) {
  if (style === 'shorter') return {length: 'shorter' as const, tone: 'as-is' as const};
  if (style === 'longer') return {length: 'longer' as const, tone: 'as-is' as const};
  if (style === 'simpler') return {length: 'as-is' as const, tone: 'more-casual' as const};
  return {length: 'as-is' as const, tone: 'more-formal' as const};
}

function rewriteInstruction(style: RewriteStyle, language: string): string {
  const base =
    style === 'shorter'
      ? 'Rewrite the text to be noticeably shorter, concise, and punchy while keeping key facts.'
      : style === 'longer'
        ? 'Expand the text slightly with clearer explanation and a practical detail while staying accurate.'
        : style === 'simpler'
          ? 'Rewrite the text in simpler, beginner-friendly language without jargon.'
          : 'Rewrite the text in a clear, formal, exam-ready academic tone.';
  return `${base}\n\n${getLanguage(language).instruction}`;
}

/**
 * Expands a rough personal note into a clear study note using Chrome's Writer API (falling back to Prompt API).
 */
export async function expandNoteWithChrome(
  draft: string,
  {
    sharedContext = '',
    language = DEFAULT_LANGUAGE,
    signal,
  }: {sharedContext?: string; language?: string; signal?: AbortSignal} = {},
): Promise<string> {
  const clean = draft.trim();
  if (!clean) return '';
  const api = chromeAiGlobals().Writer;
  if (api?.create && api?.availability) {
    try {
      const status = await api.availability({outputLanguage: 'en'});
      if (status !== 'unavailable') {
        const writer = await api.create({
          sharedContext: sharedContext || undefined,
          tone: 'neutral',
          format: 'markdown',
          length: 'medium',
          expectedInputLanguages: ['en'],
          outputLanguage: 'en',
          signal,
        });
        try {
          const written = await writer.write(
            `Expand this brief study note into a clear 2–4 sentence explanation with key takeaways:\n${clean}`,
            {context: sharedContext || undefined, signal},
          );
          if (written.trim()) return written.trim();
        } finally {
          writer.destroy();
        }
      }
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }

  const system = [
    'Expand the learner’s rough study note into a concise, accurate 2–4 sentence study note. Keep all technical terms accurate.',
    sharedContext ? `Lecture context: ${sharedContext.slice(0, 500)}` : '',
    getLanguage(language).instruction,
  ]
    .filter(Boolean)
    .join('\n\n');
  return (await promptNanoText(system, clean, signal)).trim();
}

/**
 * Rewrites notes or explanations using Chrome's Rewriter API (falling back to Prompt API).
 */
export async function rewriteTextWithChrome(
  text: string,
  {
    style = 'shorter',
    sharedContext = '',
    language = DEFAULT_LANGUAGE,
    signal,
  }: {style?: RewriteStyle; sharedContext?: string; language?: string; signal?: AbortSignal} = {},
): Promise<string> {
  const clean = text.trim();
  if (!clean) return '';
  const api = chromeAiGlobals().Rewriter;
  if (api?.create && api?.availability) {
    try {
      const status = await api.availability({outputLanguage: 'en'});
      if (status !== 'unavailable') {
        const opts = rewriterOptionsFor(style);
        const rewriter = await api.create({
          sharedContext: sharedContext || undefined,
          tone: opts.tone,
          length: opts.length,
          format: 'markdown',
          expectedInputLanguages: ['en'],
          outputLanguage: 'en',
          signal,
        });
        try {
          const rewritten = await rewriter.rewrite(clean, {context: sharedContext || undefined, signal});
          if (rewritten.trim()) return rewritten.trim();
        } finally {
          rewriter.destroy();
        }
      }
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }

  return (await promptNanoText(rewriteInstruction(style, language), clean, signal)).trim();
}

/**
 * Fixes grammar, spelling, and readability using Chrome's Proofreader API (falling back to Prompt API).
 */
export async function proofreadTextWithChrome(text: string, {signal}: {signal?: AbortSignal} = {}): Promise<string> {
  const clean = text.trim();
  if (!clean) return '';
  const api = chromeAiGlobals().Proofreader;
  if (api?.create && api?.availability) {
    try {
      const status = await api.availability({expectedInputLanguages: ['en']});
      if (status !== 'unavailable') {
        const proofreader = await api.create({expectedInputLanguages: ['en'], signal});
        try {
          const result = await proofreader.proofread(clean, {signal});
          const corrected = typeof result === 'string' ? result : (result?.correctedInput ?? result?.corrected ?? '');
          if (corrected.trim()) return corrected.trim();
        } finally {
          proofreader.destroy();
        }
      }
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }

  return (
    await promptNanoText(
      'Fix spelling, grammar, punctuation, and clarity in this study note without changing its meaning or adding extra commentary. Return only the corrected text.',
      clean,
      signal,
    )
  ).trim();
}
