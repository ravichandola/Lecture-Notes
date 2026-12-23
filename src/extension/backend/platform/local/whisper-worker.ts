import {env, pipeline} from '@huggingface/transformers';
import type {AutomaticSpeechRecognitionPipeline} from '@huggingface/transformers';
import type {CaptionRow} from '../../domain/timeline.ts';

type WorkerRequest =
  | {type: 'init'; ortBaseUrl: string; model?: string}
  | {type: 'transcribe'; id: number; samples: Float32Array; offsetSeconds: number; durationSeconds: number};

const DEFAULT_MODEL = 'onnx-community/whisper-tiny';

let transcriberPromise: Promise<AutomaticSpeechRecognitionPipeline> | undefined;

async function createTranscriber(ortBaseUrl: string, model: string): Promise<AutomaticSpeechRecognitionPipeline> {
  env.allowLocalModels = false;
  env.useBrowserCache = true;
  env.useWasmCache = false;
  if (env.backends.onnx.wasm) {
    env.backends.onnx.wasm.proxy = false;
    env.backends.onnx.wasm.numThreads = 1;
    // The onnxruntime-web/webgpu build that transformers uses expects the asyncify runtime, shipped in build/ort/.
    env.backends.onnx.wasm.wasmPaths = {
      mjs: ortBaseUrl + 'ort-wasm-simd-threaded.asyncify.mjs',
      wasm: ortBaseUrl + 'ort-wasm-simd-threaded.asyncify.wasm',
    };
  }

  const progressCallback = (progress: unknown) => {
    self.postMessage({type: 'model-progress', progress});
  };

  const hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
  if (hasWebGpu) {
    try {
      const adapter = await (
        navigator as Navigator & {gpu?: {requestAdapter?: () => Promise<unknown>}}
      ).gpu?.requestAdapter?.();
      if (adapter) {
        return await pipeline('automatic-speech-recognition', model, {
          device: 'webgpu',
          dtype: {encoder_model: 'fp32', decoder_model_merged: 'q4'},
          progress_callback: progressCallback,
        });
      }
    } catch {
      // Fall back to WASM when WebGPU initialization is unsupported.
    }
  }

  return await pipeline('automatic-speech-recognition', model, {
    device: 'wasm',
    dtype: 'q8',
    progress_callback: progressCallback,
  });
}

function getTranscriber(ortBaseUrl: string, model = DEFAULT_MODEL): Promise<AutomaticSpeechRecognitionPipeline> {
  transcriberPromise ??= createTranscriber(ortBaseUrl, model).catch(error => {
    transcriberPromise = undefined;
    throw error;
  });
  return transcriberPromise;
}

function normalizeWhisperChunks(result: unknown, offsetSeconds: number, durationSeconds: number): CaptionRow[] {
  const output = result as {
    text?: string;
    chunks?: {text?: string; timestamp?: [number | null, number | null]}[];
  } | null;
  const rows: CaptionRow[] = [];
  if (Array.isArray(output?.chunks) && output.chunks.length) {
    for (const chunk of output.chunks) {
      const text = typeof chunk?.text === 'string' ? chunk.text.replace(/\s+/g, ' ').trim() : '';
      if (!text) continue;
      const localStart =
        typeof chunk.timestamp?.[0] === 'number' && Number.isFinite(chunk.timestamp[0])
          ? Math.max(0, Math.min(durationSeconds, chunk.timestamp[0]))
          : 0;
      rows.push({start: Math.floor((offsetSeconds + localStart) * 10) / 10, text});
    }
  } else if (typeof output?.text === 'string' && output.text.trim()) {
    rows.push({start: Math.floor(offsetSeconds * 10) / 10, text: output.text.replace(/\s+/g, ' ').trim()});
  }
  return rows;
}

let activeOrtBase = '';
let activeModel = DEFAULT_MODEL;

self.addEventListener('message', async (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  if (message.type === 'init') {
    activeOrtBase = message.ortBaseUrl;
    activeModel = message.model || DEFAULT_MODEL;
    try {
      await getTranscriber(activeOrtBase, activeModel);
      self.postMessage({type: 'ready'});
    } catch (error) {
      self.postMessage({type: 'init-error', error: error instanceof Error ? error.message : String(error)});
    }
    return;
  }

  if (message.type === 'transcribe') {
    try {
      const asr = await getTranscriber(activeOrtBase, activeModel);
      const output = await asr(message.samples, {
        return_timestamps: true,
        chunk_length_s: 30,
        stride_length_s: 5,
      });
      const rows = normalizeWhisperChunks(output, message.offsetSeconds, message.durationSeconds);
      self.postMessage({type: 'chunk-result', id: message.id, rows});
    } catch (error) {
      self.postMessage({
        type: 'chunk-error',
        id: message.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
});
