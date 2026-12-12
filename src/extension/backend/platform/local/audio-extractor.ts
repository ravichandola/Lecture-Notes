export interface AudioChunk {
  startOffset: number;
  duration: number;
  samples: Float32Array;
}

export const TARGET_SAMPLE_RATE = 16000;
const MAX_DECODE_BYTES = 500 * 1024 * 1024;

/**
 * Decodes a local video or audio file into mono 16kHz Float32 PCM samples.
 */
export async function decodeAudioToMono16k(file: File): Promise<Float32Array> {
  if (file.size > MAX_DECODE_BYTES) {
    throw new Error(
      'This video file is larger than 500 MB for in-browser audio decoding. Upload a .vtt or .srt transcript instead.',
    );
  }
  const AudioCtx =
    globalThis.AudioContext || (globalThis as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
  const OfflineCtx =
    globalThis.OfflineAudioContext ||
    (globalThis as {webkitOfflineAudioContext?: typeof OfflineAudioContext}).webkitOfflineAudioContext;
  if (!AudioCtx || !OfflineCtx) {
    throw new Error('Web Audio decoding is unavailable in this browser.');
  }

  const buffer = await file.arrayBuffer();
  const audioCtx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await audioCtx.decodeAudioData(buffer);
  } catch {
    throw new Error('Could not extract audio from this video format. Try MP4/WebM or upload a .vtt/.srt transcript.');
  } finally {
    await audioCtx.close().catch(() => {});
  }

  if (!decoded.length || !decoded.numberOfChannels || decoded.duration <= 0) {
    throw new Error('This video does not contain an audio track.');
  }

  const targetLength = Math.max(1, Math.ceil(decoded.duration * TARGET_SAMPLE_RATE));
  const offline = new OfflineCtx(1, targetLength, TARGET_SAMPLE_RATE);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start(0);
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}

/**
 * Splits mono 16kHz PCM into sequential chunks for incremental transcription.
 */
export function sliceAudioChunks(samples: Float32Array, chunkSeconds = 45): AudioChunk[] {
  const step = Math.max(TARGET_SAMPLE_RATE, Math.floor(chunkSeconds * TARGET_SAMPLE_RATE));
  const chunks: AudioChunk[] = [];
  for (let start = 0; start < samples.length; start += step) {
    const end = Math.min(samples.length, start + step);
    const slice = samples.subarray(start, end);
    chunks.push({
      startOffset: start / TARGET_SAMPLE_RATE,
      duration: slice.length / TARGET_SAMPLE_RATE,
      samples: slice,
    });
  }
  return chunks;
}

/**
 * Encodes mono 16kHz Float32 PCM samples into a compact 16-bit PCM WAV Blob.
 */
export function encodeWav16k(samples: Float32Array): Blob {
  const bytesPerSample = 2;
  const dataBytes = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, TARGET_SAMPLE_RATE, true);
  view.setUint32(28, TARGET_SAMPLE_RATE * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], {type: 'audio/wav'});
}
