export type ChromeAiAvailability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

export interface ChromeAiDownloadProgressEvent {
  loaded?: number;
  total?: number;
}

export interface ChromeAiMonitor {
  addEventListener: (type: 'downloadprogress', listener: (event: ChromeAiDownloadProgressEvent) => void) => void;
}

export interface ChromeLanguageModelParams {
  defaultTopK?: number;
  maxTopK?: number;
  defaultTemperature?: number;
  maxTemperature?: number;
}

export type ChromePromptContentPart =
  | {type: 'text'; value: string}
  | {type: 'image'; value: Blob | ImageBitmap | HTMLCanvasElement}
  | {type: 'audio'; value: Blob};

export interface ChromePromptMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ChromePromptContentPart[];
}

export interface ChromeLanguageModelOptions {
  expectedInputs?: {type: 'text' | 'image' | 'audio'; languages?: string[]}[];
  expectedOutputs?: {type: 'text'; languages?: string[]}[];
  initialPrompts?: ChromePromptMessage[];
  temperature?: number;
  topK?: number;
  signal?: AbortSignal;
  monitor?: (monitor: ChromeAiMonitor) => void;
}

export interface ChromeLanguageModelSession {
  prompt: (
    input: string | ChromePromptMessage[],
    options?: {signal?: AbortSignal; responseConstraint?: object | RegExp; omitResponseConstraintInput?: boolean},
  ) => Promise<string>;
  promptStreaming?: (
    input: string | ChromePromptMessage[],
    options?: {signal?: AbortSignal; responseConstraint?: object | RegExp},
  ) => AsyncIterable<string>;
  clone?: (options?: {signal?: AbortSignal}) => Promise<ChromeLanguageModelSession>;
  destroy: () => void;
  inputUsage?: number;
  inputQuota?: number;
}

export interface ChromeLanguageModelApi {
  availability: (
    options?: Pick<ChromeLanguageModelOptions, 'expectedInputs' | 'expectedOutputs'>,
  ) => Promise<ChromeAiAvailability>;
  create: (options?: ChromeLanguageModelOptions) => Promise<ChromeLanguageModelSession>;
  params?: () => Promise<ChromeLanguageModelParams>;
}

export interface ChromeSummarizerOptions {
  sharedContext?: string;
  type?: 'key-points' | 'tldr' | 'teaser' | 'headline';
  format?: 'markdown' | 'plain-text';
  length?: 'short' | 'medium' | 'long';
  expectedInputLanguages?: string[];
  outputLanguage?: string;
  signal?: AbortSignal;
  monitor?: (monitor: ChromeAiMonitor) => void;
}

export interface ChromeSummarizerInstance {
  summarize: (input: string, options?: {context?: string; signal?: AbortSignal}) => Promise<string>;
  destroy: () => void;
}

export interface ChromeSummarizerApi {
  availability: (options?: ChromeSummarizerOptions) => Promise<ChromeAiAvailability>;
  create: (options?: ChromeSummarizerOptions) => Promise<ChromeSummarizerInstance>;
}

export interface ChromeWriterOptions {
  sharedContext?: string;
  tone?: 'formal' | 'neutral' | 'casual';
  format?: 'markdown' | 'plain-text';
  length?: 'short' | 'medium' | 'long';
  expectedInputLanguages?: string[];
  outputLanguage?: string;
  signal?: AbortSignal;
  monitor?: (monitor: ChromeAiMonitor) => void;
}

export interface ChromeWriterInstance {
  write: (input: string, options?: {context?: string; signal?: AbortSignal}) => Promise<string>;
  destroy: () => void;
}

export interface ChromeWriterApi {
  availability: (options?: ChromeWriterOptions) => Promise<ChromeAiAvailability>;
  create: (options?: ChromeWriterOptions) => Promise<ChromeWriterInstance>;
}

export interface ChromeRewriterOptions {
  sharedContext?: string;
  tone?: 'as-is' | 'more-formal' | 'more-casual';
  format?: 'as-is' | 'markdown' | 'plain-text';
  length?: 'as-is' | 'shorter' | 'longer';
  expectedInputLanguages?: string[];
  outputLanguage?: string;
  signal?: AbortSignal;
  monitor?: (monitor: ChromeAiMonitor) => void;
}

export interface ChromeRewriterInstance {
  rewrite: (input: string, options?: {context?: string; signal?: AbortSignal}) => Promise<string>;
  destroy: () => void;
}

export interface ChromeRewriterApi {
  availability: (options?: ChromeRewriterOptions) => Promise<ChromeAiAvailability>;
  create: (options?: ChromeRewriterOptions) => Promise<ChromeRewriterInstance>;
}

export interface ChromeProofreaderOptions {
  expectedInputLanguages?: string[];
  signal?: AbortSignal;
  monitor?: (monitor: ChromeAiMonitor) => void;
}

export interface ChromeProofreadCorrection {
  startIndex: number;
  endIndex: number;
  correction: string;
}

export interface ChromeProofreaderResult {
  correctedInput?: string;
  corrected?: string;
  corrections?: ChromeProofreadCorrection[];
}

export interface ChromeProofreaderInstance {
  proofread: (input: string, options?: {signal?: AbortSignal}) => Promise<ChromeProofreaderResult | string>;
  destroy: () => void;
}

export interface ChromeProofreaderApi {
  availability: (options?: ChromeProofreaderOptions) => Promise<ChromeAiAvailability>;
  create: (options?: ChromeProofreaderOptions) => Promise<ChromeProofreaderInstance>;
}

export interface ChromeTranslatorOptions {
  sourceLanguage: string;
  targetLanguage: string;
  signal?: AbortSignal;
  monitor?: (monitor: ChromeAiMonitor) => void;
}

export interface ChromeTranslatorInstance {
  translate: (input: string, options?: {signal?: AbortSignal}) => Promise<string>;
  destroy: () => void;
}

export interface ChromeTranslatorApi {
  availability: (
    options: Pick<ChromeTranslatorOptions, 'sourceLanguage' | 'targetLanguage'>,
  ) => Promise<ChromeAiAvailability>;
  create: (options: ChromeTranslatorOptions) => Promise<ChromeTranslatorInstance>;
}

export interface ChromeLanguageDetectorOptions {
  expectedInputLanguages?: string[];
  signal?: AbortSignal;
  monitor?: (monitor: ChromeAiMonitor) => void;
}

export interface ChromeDetectedLanguage {
  detectedLanguage: string;
  confidence: number;
}

export interface ChromeLanguageDetectorInstance {
  detect: (input: string, options?: {signal?: AbortSignal}) => Promise<ChromeDetectedLanguage[]>;
  destroy: () => void;
}

export interface ChromeLanguageDetectorApi {
  availability: (options?: ChromeLanguageDetectorOptions) => Promise<ChromeAiAvailability>;
  create: (options?: ChromeLanguageDetectorOptions) => Promise<ChromeLanguageDetectorInstance>;
}

export interface ChromeBuiltInGlobals {
  LanguageModel?: ChromeLanguageModelApi;
  Summarizer?: ChromeSummarizerApi;
  Writer?: ChromeWriterApi;
  Rewriter?: ChromeRewriterApi;
  Proofreader?: ChromeProofreaderApi;
  Translator?: ChromeTranslatorApi;
  LanguageDetector?: ChromeLanguageDetectorApi;
}
