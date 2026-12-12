import type {ChromeAiAvailability, ChromeBuiltInGlobals} from '../chrome-ai/types.ts';

export type AiMode = 'auto' | 'chrome' | 'gemini';
export type ActiveAiEngine = 'gemini' | 'chrome' | 'none';

export interface ChromeAiCapabilities {
  languageModel: ChromeAiAvailability;
  languageModelVision: ChromeAiAvailability;
  summarizer: ChromeAiAvailability;
  writer: ChromeAiAvailability;
  rewriter: ChromeAiAvailability;
  proofreader: ChromeAiAvailability;
  translator: boolean;
  languageDetector: ChromeAiAvailability;
}

export const AI_MODE_STORAGE_KEY = 'aiMode';

export function chromeAiGlobals(): ChromeBuiltInGlobals {
  return globalThis as unknown as ChromeBuiltInGlobals;
}

async function safeAvailability(probe?: () => Promise<ChromeAiAvailability>): Promise<ChromeAiAvailability> {
  if (!probe) return 'unavailable';
  try {
    const status = await probe();
    if (status === 'available' || status === 'downloadable' || status === 'downloading') return status;
    return 'unavailable';
  } catch {
    return 'unavailable';
  }
}

/**
 * Probes every Chrome Built-in AI task API independently so missing/flagged APIs degrade gracefully.
 */
export async function probeChromeAiCapabilities(): Promise<ChromeAiCapabilities> {
  const api = chromeAiGlobals();
  const [languageModel, languageModelVision, summarizer, writer, rewriter, proofreader, languageDetector] =
    await Promise.all([
      safeAvailability(() =>
        api.LanguageModel!.availability({
          expectedInputs: [{type: 'text', languages: ['en']}],
          expectedOutputs: [{type: 'text', languages: ['en']}],
        }),
      ),
      safeAvailability(() =>
        api.LanguageModel!.availability({
          expectedInputs: [{type: 'image'}, {type: 'text', languages: ['en']}],
          expectedOutputs: [{type: 'text', languages: ['en']}],
        }),
      ),
      safeAvailability(() =>
        api.Summarizer!.availability({
          type: 'key-points',
          format: 'markdown',
          outputLanguage: 'en',
        }),
      ),
      safeAvailability(() => api.Writer!.availability({outputLanguage: 'en'})),
      safeAvailability(() => api.Rewriter!.availability({outputLanguage: 'en'})),
      safeAvailability(() => api.Proofreader!.availability({expectedInputLanguages: ['en']})),
      safeAvailability(() => api.LanguageDetector!.availability()),
    ]);

  return {
    languageModel,
    languageModelVision,
    summarizer,
    writer,
    rewriter,
    proofreader,
    translator: typeof api.Translator?.availability === 'function' && typeof api.Translator?.create === 'function',
    languageDetector,
  };
}

export function isUsableAvailability(status: ChromeAiAvailability): boolean {
  return status !== 'unavailable';
}

export function isChromeAiSupported(capabilities: ChromeAiCapabilities): boolean {
  return isUsableAvailability(capabilities.languageModel) || isUsableAvailability(capabilities.summarizer);
}

export function isChromeAiReady(capabilities: ChromeAiCapabilities): boolean {
  return capabilities.languageModel === 'available' || capabilities.summarizer === 'available';
}

export function resolveActiveEngine(
  mode: AiMode,
  hasGeminiKey: boolean,
  capabilities: ChromeAiCapabilities,
): ActiveAiEngine {
  const chromeSupported = isChromeAiSupported(capabilities);
  if (mode === 'gemini') return hasGeminiKey ? 'gemini' : 'none';
  if (mode === 'chrome') return chromeSupported ? 'chrome' : 'none';
  if (hasGeminiKey) return 'gemini';
  return chromeSupported ? 'chrome' : 'none';
}

export function normalizeAiMode(value: unknown): AiMode {
  return value === 'chrome' || value === 'gemini' ? value : 'auto';
}

export async function readAiMode(): Promise<AiMode> {
  try {
    const storage = (
      globalThis as {chrome?: {storage?: {local?: {get?: (key: string) => Promise<Record<string, unknown>>}}}}
    ).chrome?.storage?.local;
    const stored = await storage?.get?.(AI_MODE_STORAGE_KEY);
    return normalizeAiMode(stored?.[AI_MODE_STORAGE_KEY]);
  } catch {
    return 'auto';
  }
}

export async function writeAiMode(mode: AiMode): Promise<void> {
  const storage = (
    globalThis as {chrome?: {storage?: {local?: {set?: (items: Record<string, unknown>) => Promise<void>}}}}
  ).chrome?.storage?.local;
  await storage?.set?.({[AI_MODE_STORAGE_KEY]: mode});
}

export async function enableChromeBuiltInAi(
  onProgress?: (percent: number, label: string) => void,
): Promise<ChromeAiCapabilities> {
  const api = chromeAiGlobals();
  const monitor = (label: string) => ({
    monitor(target: {
      addEventListener: (type: 'downloadprogress', cb: (event: {loaded?: number; total?: number}) => void) => void;
    }) {
      target.addEventListener('downloadprogress', event => {
        const total = event.total || 1;
        const pct = Math.min(100, Math.max(0, Math.round(((event.loaded ?? 0) / total) * 100)));
        onProgress?.(pct, label);
      });
    },
  });

  if (api.LanguageModel) {
    const status = await safeAvailability(() =>
      api.LanguageModel!.availability({
        expectedInputs: [{type: 'text', languages: ['en']}],
        expectedOutputs: [{type: 'text', languages: ['en']}],
      }),
    );
    if (status !== 'unavailable') {
      const session = await api.LanguageModel.create({
        expectedInputs: [{type: 'text', languages: ['en']}],
        expectedOutputs: [{type: 'text', languages: ['en']}],
        ...monitor('Downloading Chrome AI model'),
      });
      session.destroy();
    }
  }

  if (api.Summarizer) {
    const status = await safeAvailability(() =>
      api.Summarizer!.availability({type: 'key-points', outputLanguage: 'en'}),
    );
    if (status !== 'unavailable') {
      const summarizer = await api.Summarizer.create({
        type: 'key-points',
        format: 'markdown',
        outputLanguage: 'en',
        ...monitor('Preparing Summarizer'),
      });
      summarizer.destroy();
    }
  }

  return probeChromeAiCapabilities();
}
