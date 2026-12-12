import {cleanRows} from '../../domain/transcript.ts';
import type {CaptionRow} from '../../domain/timeline.ts';
import {transcribeAudioChunk} from '../gemini.ts';
import {decodeAudioToMono16k, encodeWav16k, sliceAudioChunks} from './audio-extractor.ts';
import {WhisperClient} from './whisper.ts';

export type TranscriptionEngine = 'gemini' | 'whisper';

export interface TranscriptionProgress {
  engine: TranscriptionEngine;
  stage: 'extracting' | 'loading-model' | 'transcribing' | 'done';
  completedChunks: number;
  totalChunks: number;
  completedSeconds: number;
  totalSeconds: number;
  modelProgress?: number;
  message: string;
}

export async function resolveTranscriptionEngine(): Promise<{engine: TranscriptionEngine; geminiKey?: string}> {
  const api = (
    globalThis as {
      chrome?: {
        storage?: {session?: {get?: (key: string) => Promise<Record<string, unknown>>}};
      };
    }
  ).chrome;

  try {
    const stored = await api?.storage?.session?.get?.('geminiKey');
    const key = typeof stored?.geminiKey === 'string' ? stored.geminiKey.trim() : '';
    if (key) return {engine: 'gemini', geminiKey: key};
  } catch {
    // Fall back to in-browser Whisper when session storage is unavailable.
  }
  return {engine: 'whisper'};
}

export async function transcribeLocalVideoFile(
  file: File,
  {
    signal,
    onProgress,
    onChunk,
  }: {
    signal?: AbortSignal;
    onProgress?: (progress: TranscriptionProgress) => void;
    onChunk?: (allRows: CaptionRow[], progress: TranscriptionProgress) => void;
  } = {},
): Promise<{engine: TranscriptionEngine; rows: CaptionRow[]}> {
  const {engine, geminiKey} = await resolveTranscriptionEngine();
  onProgress?.({
    engine,
    stage: 'extracting',
    completedChunks: 0,
    totalChunks: 0,
    completedSeconds: 0,
    totalSeconds: 0,
    message: 'Extracting audio from video…',
  });

  const pcm = await decodeAudioToMono16k(file);
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  const chunks = sliceAudioChunks(pcm, engine === 'gemini' ? 45 : 30);
  const totalSeconds = chunks.reduce((sum, item) => sum + item.duration, 0);
  let collected: CaptionRow[] = [];

  if (engine === 'gemini' && geminiKey) {
    for (let index = 0; index < chunks.length; index++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const chunk = chunks[index];
      const wav = encodeWav16k(chunk.samples);
      const rows = await transcribeAudioChunk(geminiKey, wav, chunk.startOffset, chunk.duration, signal);
      collected = cleanRows([...collected, ...rows]);
      const completedSeconds = Math.min(totalSeconds, chunk.startOffset + chunk.duration);
      const progress: TranscriptionProgress = {
        engine,
        stage: 'transcribing',
        completedChunks: index + 1,
        totalChunks: chunks.length,
        completedSeconds,
        totalSeconds,
        message: `Transcribing with Gemini (${index + 1}/${chunks.length})…`,
      };
      onProgress?.(progress);
      onChunk?.(collected, progress);
    }
    return {engine, rows: collected};
  }

  const whisper = new WhisperClient(info => {
    if (info.stage === 'loading-model') {
      const pct = info.progress !== undefined ? ` (${Math.round(info.progress)}%)` : '';
      onProgress?.({
        engine: 'whisper',
        stage: 'loading-model',
        completedChunks: 0,
        totalChunks: chunks.length,
        completedSeconds: 0,
        totalSeconds,
        modelProgress: info.progress,
        message: `Loading local Whisper model${pct}…`,
      });
    }
  });

  try {
    for (let index = 0; index < chunks.length; index++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const chunk = chunks[index];
      onProgress?.({
        engine: 'whisper',
        stage: 'transcribing',
        completedChunks: index,
        totalChunks: chunks.length,
        completedSeconds: chunk.startOffset,
        totalSeconds,
        message: `Transcribing locally with Whisper (${index + 1}/${chunks.length})…`,
      });
      const rows = await whisper.transcribeChunk(chunk.samples, chunk.startOffset, chunk.duration, signal);
      collected = cleanRows([...collected, ...rows]);
      const completedSeconds = Math.min(totalSeconds, chunk.startOffset + chunk.duration);
      const progress: TranscriptionProgress = {
        engine: 'whisper',
        stage: 'transcribing',
        completedChunks: index + 1,
        totalChunks: chunks.length,
        completedSeconds,
        totalSeconds,
        message: `Transcribing locally with Whisper (${index + 1}/${chunks.length})…`,
      };
      onProgress?.(progress);
      onChunk?.(collected, progress);
    }
    return {engine: 'whisper', rows: collected};
  } finally {
    whisper.terminate();
  }
}
