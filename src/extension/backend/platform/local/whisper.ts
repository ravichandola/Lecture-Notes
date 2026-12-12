import type {CaptionRow} from '../../domain/timeline.ts';

export interface WhisperProgress {
  stage: 'loading-model' | 'transcribing';
  status?: string;
  file?: string;
  progress?: number;
}

export class WhisperClient {
  private worker: Worker | null = null;
  private readyPromise: Promise<void> | null = null;
  private nextId = 1;
  private pending = new Map<number, {resolve: (rows: CaptionRow[]) => void; reject: (err: Error) => void}>();
  private onProgress?: (progress: WhisperProgress) => void;

  constructor(onProgress?: (progress: WhisperProgress) => void) {
    this.onProgress = onProgress;
  }

  private ensureWorker(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;
    const runtime = (globalThis as {chrome?: {runtime?: {getURL?: (path: string) => string}}}).chrome?.runtime;
    if (!runtime?.getURL || typeof Worker !== 'function') {
      return Promise.reject(new Error('In-browser Whisper is unavailable in this environment.'));
    }
    const workerUrl = runtime.getURL('build/whisper-worker.js');
    const ortBaseUrl = runtime.getURL('build/ort/');
    const worker = new Worker(workerUrl, {type: 'module'});
    this.worker = worker;

    this.readyPromise = new Promise<void>((resolve, reject) => {
      worker.onmessage = (event: MessageEvent) => {
        const data = event.data as Record<string, unknown> | null;
        if (!data) return;
        if (data.type === 'ready') {
          resolve();
        } else if (data.type === 'init-error') {
          reject(new Error(typeof data.error === 'string' ? data.error : 'Could not load Whisper model.'));
        } else if (data.type === 'model-progress') {
          const info = (data.progress ?? {}) as Record<string, unknown>;
          const status = typeof info.status === 'string' ? info.status : undefined;
          const file = typeof info.file === 'string' ? info.file : undefined;
          const pct = typeof info.progress === 'number' && Number.isFinite(info.progress) ? info.progress : undefined;
          this.onProgress?.({stage: 'loading-model', status, file, progress: pct});
        } else if (data.type === 'chunk-result' && typeof data.id === 'number') {
          const job = this.pending.get(data.id);
          if (job) {
            this.pending.delete(data.id);
            job.resolve(Array.isArray(data.rows) ? (data.rows as CaptionRow[]) : []);
          }
        } else if (data.type === 'chunk-error' && typeof data.id === 'number') {
          const job = this.pending.get(data.id);
          if (job) {
            this.pending.delete(data.id);
            job.reject(new Error(typeof data.error === 'string' ? data.error : 'Whisper transcription failed.'));
          }
        }
      };
      worker.onerror = event => {
        const err = new Error(event.message || 'Whisper worker crashed.');
        reject(err);
        for (const job of this.pending.values()) job.reject(err);
        this.pending.clear();
      };
      worker.postMessage({type: 'init', ortBaseUrl});
    }).catch(error => {
      this.terminate();
      throw error;
    });

    return this.readyPromise;
  }

  async transcribeChunk(
    samples: Float32Array,
    offsetSeconds: number,
    durationSeconds: number,
    signal?: AbortSignal,
  ): Promise<CaptionRow[]> {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    await this.ensureWorker();
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    const worker = this.worker;
    if (!worker) throw new Error('Whisper worker is not initialized.');
    const id = this.nextId++;
    return new Promise<CaptionRow[]>((resolve, reject) => {
      const onAbort = () => {
        this.pending.delete(id);
        this.terminate();
        reject(new DOMException('Aborted', 'AbortError'));
      };
      signal?.addEventListener('abort', onAbort, {once: true});
      this.pending.set(id, {
        resolve: rows => {
          signal?.removeEventListener('abort', onAbort);
          resolve(rows);
        },
        reject: err => {
          signal?.removeEventListener('abort', onAbort);
          reject(err);
        },
      });
      // Transfer a copy so the caller's audio buffer remains intact if needed.
      const copy = new Float32Array(samples);
      worker.postMessage({type: 'transcribe', id, samples: copy, offsetSeconds, durationSeconds}, [copy.buffer]);
    });
  }

  terminate(): void {
    this.worker?.terminate();
    this.worker = null;
    this.readyPromise = null;
    for (const job of this.pending.values()) {
      job.reject(new DOMException('Aborted', 'AbortError'));
    }
    this.pending.clear();
  }
}
