import {FFmpeg} from '@ffmpeg/ffmpeg';
import type {FFFSType} from '@ffmpeg/ffmpeg';
import {extensionApi} from '../extension-api.ts';

// Chrome's <video> cannot decode MPEG-1/MPEG-2 program streams, so these files
// are converted to H.264/AAC MP4 inside the extension before playback.
const MPEG_NAME = /\.(mpeg|mpg|mpe)$/i;
const CACHE_DIR = 'converted-videos';
const CACHE_LIMIT = 5;
const PROBE_TIMEOUT_MS = 8000;
// Lecture slides read fine at this width, and encoding time grows with the number of pixels.
export const MAX_WIDTH = 854;

export interface ConversionProgress {
  /** 0..1, or null while the length of the video is still unknown. */
  ratio: number | null;
}

export function isMpegFile(file: {name: string; type?: string}) {
  return MPEG_NAME.test(file.name) || file.type === 'video/mpeg';
}

export function convertedFileName(name: string) {
  return (name.replace(/\.[^.]+$/, '') || 'video') + '.mp4';
}

/** Parses `Duration: 00:01:02.50` from an ffmpeg log line into seconds. */
export function parseLogDuration(line: string): number | null {
  const match = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(line);
  if (!match) return null;
  const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  return seconds > 0 ? seconds : null;
}

/**
 * Decides from ffmpeg's stream listing whether the video needs deinterlacing. ffmpeg marks interlaced video in the
 * pixel-format text (`yuv420p(tff, ...)`, `bottom first`) and progressive video as `progressive`. When the listing
 * says nothing, deinterlace anyway: a wrong guess costs a little time, while skipping it would leave combing lines.
 */
export function isInterlacedLog(lines: readonly string[]): boolean {
  const video = lines.find(line => /Stream #\d+:\d+.*Video:/.test(line));
  if (!video) return true;
  if (/progressive/i.test(video)) return false;
  return true;
}

/** Resolves true when Chrome can show this file's video frames without conversion. */
export function canPlayNatively(file: File, timeoutMs = PROBE_TIMEOUT_MS): Promise<boolean> {
  return new Promise(resolve => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    let settled = false;
    const finish = (playable: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      resolve(playable);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    video.muted = true;
    video.preload = 'metadata';
    video.addEventListener('loadedmetadata', () => finish(video.videoWidth > 0), {once: true});
    video.addEventListener('error', () => finish(false), {once: true});
    video.src = url;
  });
}

function assetUrl(path: string) {
  return extensionApi()?.runtime?.getURL?.(path) ?? new URL('/' + path, location.href).href;
}

function cacheKey(lectureId: string) {
  return lectureId.replace(/[^\w.-]+/g, '_').slice(0, 180) + '.mp4';
}

async function cacheDirectory() {
  const root = await navigator.storage?.getDirectory?.();
  return root ? root.getDirectoryHandle(CACHE_DIR, {create: true}) : null;
}

async function readCached(lectureId: string, name: string) {
  try {
    const dir = await cacheDirectory();
    if (!dir) return null;
    const cached = await (await dir.getFileHandle(cacheKey(lectureId))).getFile();
    if (!cached.size) return null;
    return new File([cached], name, {type: 'video/mp4', lastModified: cached.lastModified});
  } catch {
    return null;
  }
}

async function writeCached(lectureId: string, data: Blob) {
  try {
    const dir = await cacheDirectory();
    if (!dir) return;
    const writable = await (await dir.getFileHandle(cacheKey(lectureId), {create: true})).createWritable();
    await writable.write(data);
    await writable.close();
    const entries: {name: string; lastModified: number}[] = [];
    for await (const handle of (dir as unknown as {values(): AsyncIterable<FileSystemHandle>}).values()) {
      if (handle.kind === 'file')
        entries.push({
          name: handle.name,
          lastModified: (await (handle as FileSystemFileHandle).getFile()).lastModified,
        });
    }
    entries.sort((a, b) => b.lastModified - a.lastModified);
    for (const old of entries.slice(CACHE_LIMIT)) await dir.removeEntry(old.name).catch(() => {});
  } catch {
    // The cache only saves time on the next open; playback works without it.
  }
}

async function transcode(file: File, onProgress: (progress: ConversionProgress) => void, signal?: AbortSignal) {
  const ffmpeg = new FFmpeg();
  const abort = () => ffmpeg.terminate();
  signal?.addEventListener('abort', abort, {once: true});
  let duration: number | null = null;
  const log: string[] = [];
  let probing = true;
  const probe: string[] = [];
  ffmpeg.on('log', ({message}) => {
    if (probing) probe.push(message);
    duration ??= parseLogDuration(message);
    log.push(message);
    if (log.length > 40) log.shift();
  });
  ffmpeg.on('progress', ({time}) => {
    // `time` is the output position in microseconds.
    if (duration) onProgress({ratio: Math.min(1, Math.max(0, time / 1e6 / duration))});
  });
  try {
    await ffmpeg.load({
      classWorkerURL: assetUrl('build/ffmpeg/worker.js'),
      coreURL: assetUrl('build/ffmpeg/ffmpeg-core.js'),
      wasmURL: assetUrl('build/ffmpeg/ffmpeg-core.wasm'),
    });
    await ffmpeg.createDir('/in');
    // WORKERFS reads the file lazily, so large lectures are not copied into memory.
    await ffmpeg.mount('WORKERFS' as FFFSType, {files: [file]}, '/in');
    // Listing the streams fails on purpose (no output is given), and costs almost nothing.
    await ffmpeg.exec(['-i', '/in/' + file.name]);
    probing = false;
    const filters = [isInterlacedLog(probe) ? 'yadif=deint=interlaced' : null, `scale='min(${MAX_WIDTH},iw)':-2`]
      .filter(Boolean)
      .join(',');
    const code = await ffmpeg.exec([
      '-i',
      '/in/' + file.name,
      '-map',
      '0:v:0',
      '-map',
      '0:a:0?',
      '-vf',
      filters,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-crf',
      '26',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-ac',
      '2',
      '-movflags',
      '+faststart',
      '/out.mp4',
    ]);
    if (signal?.aborted) throw new DOMException('Conversion cancelled', 'AbortError');
    if (code !== 0) {
      console.warn('ffmpeg failed', code, log.join('\n'));
      throw new Error(
        'This MPEG file could not be converted. It may be damaged or use an unusual codec. Convert it to MP4 and try again.',
      );
    }
    const data = await ffmpeg.readFile('/out.mp4');
    if (typeof data === 'string' || !data.byteLength) throw new Error('The converted video was empty.');
    return new Blob([data as Uint8Array<ArrayBuffer>], {type: 'video/mp4'});
  } catch (error) {
    if (signal?.aborted) throw new DOMException('Conversion cancelled', 'AbortError');
    throw error;
  } finally {
    signal?.removeEventListener('abort', abort);
    ffmpeg.terminate();
  }
}

/**
 * Returns a file Chrome can play: the original when it already plays, otherwise
 * an MP4 converted on this device (cached per lecture so reopening is instant).
 */
export async function ensurePlayableVideo(
  file: File,
  lectureId: string,
  {onProgress = () => {}, signal}: {onProgress?: (progress: ConversionProgress) => void; signal?: AbortSignal} = {},
): Promise<{file: File; converted: boolean}> {
  if (!isMpegFile(file)) return {file, converted: false};
  const name = convertedFileName(file.name);
  const cached = await readCached(lectureId, name);
  if (cached) return {file: cached, converted: true};
  if (await canPlayNatively(file)) return {file, converted: false};
  onProgress({ratio: null});
  const output = await transcode(file, onProgress, signal);
  await writeCached(lectureId, output);
  return {file: new File([output], name, {type: 'video/mp4', lastModified: file.lastModified}), converted: true};
}
