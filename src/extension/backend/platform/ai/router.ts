import {
  enableChromeBuiltInAi,
  isChromeAiReady,
  isChromeAiSupported,
  probeChromeAiCapabilities,
  readAiMode,
  resolveActiveEngine,
  writeAiMode,
} from './capabilities.ts';
import type {ActiveAiEngine, AiMode, ChromeAiCapabilities} from './capabilities.ts';

export interface AiRuntimeState {
  mode: AiMode;
  hasGeminiKey: boolean;
  engine: ActiveAiEngine;
  chromeSupported: boolean;
  chromeReady: boolean;
  needsDownload: boolean;
  capabilities: ChromeAiCapabilities;
}

export async function readGeminiSessionKey(): Promise<string> {
  try {
    const storage = (
      globalThis as {chrome?: {storage?: {session?: {get?: (key: string) => Promise<Record<string, unknown>>}}}}
    ).chrome?.storage?.session;
    const stored = await storage?.get?.('geminiKey');
    return typeof stored?.geminiKey === 'string' ? stored.geminiKey.trim() : '';
  } catch {
    return '';
  }
}

export async function getAiRuntimeState(explicitGeminiKey?: string): Promise<AiRuntimeState> {
  const [mode, sessionKey, capabilities] = await Promise.all([
    readAiMode(),
    explicitGeminiKey !== undefined ? Promise.resolve(explicitGeminiKey.trim()) : readGeminiSessionKey(),
    probeChromeAiCapabilities(),
  ]);
  const hasGeminiKey = Boolean(sessionKey);
  const chromeSupported = isChromeAiSupported(capabilities);
  const chromeReady = isChromeAiReady(capabilities);
  const engine = resolveActiveEngine(mode, hasGeminiKey, capabilities);
  const needsDownload =
    chromeSupported &&
    !chromeReady &&
    (capabilities.languageModel === 'downloadable' ||
      capabilities.languageModel === 'downloading' ||
      capabilities.summarizer === 'downloadable' ||
      capabilities.summarizer === 'downloading');

  return {
    mode,
    hasGeminiKey,
    engine,
    chromeSupported,
    chromeReady,
    needsDownload,
    capabilities,
  };
}

export async function setAiMode(mode: AiMode): Promise<AiMode> {
  await writeAiMode(mode);
  return mode;
}

export async function activateChromeAi(
  onProgress?: (percent: number, label: string) => void,
): Promise<ChromeAiCapabilities> {
  return enableChromeBuiltInAi(onProgress);
}

export type {ActiveAiEngine, AiMode, ChromeAiCapabilities};
