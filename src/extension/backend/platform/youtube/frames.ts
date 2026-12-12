import {isTransientScriptError} from '../../domain/transcript.ts';
import {localLectureId, udemyLecturePath, webLectureUrl} from '../../domain/lecture-source.ts';
import {captureLocalFrame} from '../local/player.ts';
import type {Screenshot} from '../../domain/lecture.ts';

interface PlayerRegion {
  left: number;
  top: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  start: number;
}

interface PlayerFrame {
  start: number;
  region: PlayerRegion | null;
  image?: string;
}

export interface CapturedFrame extends Screenshot {
  visual: ReturnType<typeof inspectVisual>;
}

// Injected into the lecture tab: keep this function independent of module closures.
function inspectPlayer(
  expectedId: string,
  readPixels: boolean,
  udemyPath: string | null,
  webUrl: string | null,
): PlayerFrame | null {
  let video: HTMLVideoElement | null | undefined;
  if (udemyPath || webUrl) {
    if (
      webUrl
        ? location.href.split('#')[0] !== webUrl
        : location.origin !== 'https://www.udemy.com' || location.pathname.replace(/\/$/, '') !== udemyPath
    )
      return null;
    video = [...document.querySelectorAll('video')]
      .filter(item => item.getClientRects().length && item.videoWidth > 0 && item.readyState >= 2)
      .sort((a, b) => b.videoWidth * b.videoHeight - a.videoWidth * a.videoHeight)[0];
  } else {
    if (
      location.origin !== 'https://www.youtube.com' ||
      location.pathname !== '/watch' ||
      new URL(location.href).searchParams.get('v') !== expectedId
    )
      return null;
    const player = document.querySelector('#movie_player');
    if (!player || player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting')) return null;
    video = player.querySelector<HTMLVideoElement>('video.html5-main-video, video');
  }
  if (!video?.videoWidth || video.readyState < 2 || video.seeking || !Number.isFinite(video.currentTime)) return null;
  const start = video.currentTime;
  const box = video.getBoundingClientRect();
  const left = Math.max(0, box.left);
  const top = Math.max(0, box.top);
  const width = Math.min(innerWidth, box.right) - left;
  const height = Math.min(innerHeight, box.bottom) - top;
  const visible = document.visibilityState === 'visible' && width >= 160 && height >= 90;
  const region = visible
    ? {left, top, width, height, viewportWidth: innerWidth, viewportHeight: innerHeight, start}
    : null;
  if (readPixels) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(720, video.videoWidth);
      canvas.height = Math.max(1, Math.round((canvas.width * video.videoHeight) / video.videoWidth));
      const drawing = canvas.getContext('2d');
      if (drawing) {
        drawing.drawImage(video, 0, 0, canvas.width, canvas.height);
        return {start, region, image: canvas.toDataURL('image/jpeg', 0.79)};
      }
    } catch {
      // Some media sources prevent canvas readback. Use the visible player when available.
    }
  }
  return {start, region};
}

async function readPlayer(tabId: number, videoId: string, readPixels: boolean) {
  try {
    const [{result}] = await chrome.scripting.executeScript({
      target: {tabId},
      func: inspectPlayer,
      args: [videoId, readPixels, udemyLecturePath(videoId), webLectureUrl(videoId)],
    });
    return result;
  } catch (error) {
    if (isTransientScriptError(error)) {
      console.warn(error);
      return null;
    }
    throw error;
  }
}

export function sameRegion(before: PlayerRegion, after?: PlayerRegion | null) {
  return (
    after &&
    Math.abs(before.start - after.start) < 3 &&
    (['left', 'top', 'width', 'height', 'viewportWidth', 'viewportHeight'] as const).every(
      key => Math.abs(before[key] - after[key]) < 2,
    )
  );
}

function inspectVisual(canvas: HTMLCanvasElement) {
  const sample = document.createElement('canvas');
  sample.width = 80;
  sample.height = 45;
  const context = sample.getContext('2d', {willReadFrequently: true});
  if (!context) throw new Error('Could not analyze the captured frame.');
  context.drawImage(canvas, 0, 0, sample.width, sample.height);
  const {data} = context.getImageData(0, 0, sample.width, sample.height);
  const pixels = new Uint8Array(sample.width * sample.height);
  for (let index = 0; index < pixels.length; index++) {
    const offset = index * 4;
    pixels[index] = Math.round(data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114);
  }
  let edges = 0;
  let flat = 0;
  for (let row = 1; row < sample.height; row++) {
    for (let column = 1; column < sample.width; column++) {
      const index = row * sample.width + column;
      const contrast = Math.max(
        Math.abs(pixels[index] - pixels[index - 1]),
        Math.abs(pixels[index] - pixels[index - sample.width]),
      );
      if (contrast >= 26) edges++;
      else if (contrast < 8) flat++;
    }
  }
  const area = (sample.width - 1) * (sample.height - 1);
  return {pixels, edgeRatio: edges / area, flatRatio: flat / area};
}

function sameVisual(left: Uint8Array, right: Uint8Array) {
  if (left.length !== right.length) return false;
  let changed = 0;
  for (let index = 0; index < left.length; index++) {
    if (Math.abs(left[index] - right[index]) >= 22) changed++;
  }
  return changed < left.length * 0.065;
}

export function usefulFrame(
  frame: CapturedFrame,
  saved: readonly (Screenshot & {visual?: CapturedFrame['visual']})[],
  visualCue: boolean,
  overview: boolean,
) {
  const {pixels, edgeRatio, flatRatio} = frame.visual;
  const structured = edgeRatio >= 0.016 && flatRatio >= 0.42;
  const meaningful = edgeRatio >= 0.008 && (visualCue || overview);
  if (!structured && !meaningful) return false;
  return !saved.some(previous => previous.visual && sameVisual(pixels, previous.visual.pixels));
}

async function decodeFrame(start: number, image: string, region?: PlayerRegion): Promise<CapturedFrame> {
  const bitmap = await createImageBitmap(await (await fetch(image)).blob());
  try {
    const canvas = document.createElement('canvas');
    const drawing = canvas.getContext('2d');
    if (!drawing) throw new Error('Could not render the captured frame.');
    if (!region) {
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      drawing.drawImage(bitmap, 0, 0);
      return {start, image, visual: inspectVisual(canvas)};
    }
    const scaleX = bitmap.width / region.viewportWidth;
    const scaleY = bitmap.height / region.viewportHeight;
    canvas.width = Math.min(720, Math.round(region.width * scaleX));
    canvas.height = Math.round((canvas.width * region.height) / region.width);
    drawing.drawImage(
      bitmap,
      region.left * scaleX,
      region.top * scaleY,
      region.width * scaleX,
      region.height * scaleY,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    return {start, image: canvas.toDataURL('image/jpeg', 0.79), visual: inspectVisual(canvas)};
  } finally {
    bitmap.close();
  }
}

async function isActive(tabId: number, windowId: number) {
  const [active] = await chrome.tabs.query({active: true, windowId});
  return active?.id === tabId;
}

export async function captureFrame(tabId: number, windowId: number, videoId: string) {
  if (!(await isActive(tabId, windowId))) return null;
  const localId = localLectureId(videoId);
  if (localId) {
    const captured = await captureLocalFrame(tabId, localId);
    if (!captured || !(await isActive(tabId, windowId))) return null;
    const frame = await decodeFrame(captured.start, captured.image);
    return frame.visual.pixels.some(pixel => pixel > 10) ? frame : null;
  }
  const player = await readPlayer(tabId, videoId, true);
  if (!player || !(await isActive(tabId, windowId))) return null;
  const {start, region, image} = player;
  if (image) {
    const frame = await decodeFrame(start, image);
    const after = await readPlayer(tabId, videoId, false);
    if (!after || Math.abs(start - after.start) >= 3 || !(await isActive(tabId, windowId))) return null;
    if (frame.visual.pixels.some(pixel => pixel > 10)) return frame;
  }
  if (!region) return null;
  const screenshot = await chrome.tabs.captureVisibleTab(windowId, {format: 'jpeg', quality: 85});
  const after = await readPlayer(tabId, videoId, false);
  if (!sameRegion(region, after?.region) || !(await isActive(tabId, windowId))) return null;
  const frame = await decodeFrame(start, screenshot, region);
  if (!frame.visual.pixels.some(pixel => pixel > 10)) {
    throw new Error(
      'The video capture is blank. Pause on a visible slide and try again. This player may restrict screenshots.',
    );
  }
  return frame;
}
