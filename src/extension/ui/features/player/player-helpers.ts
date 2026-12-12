import type {Chapter} from '../../../backend/domain/lecture.ts';
import type {CaptionRow} from '../../../backend/domain/timeline.ts';

export const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5];

export interface ChapterSegment {
  title: string;
  start: number;
  end: number;
  leftPct: number;
  widthPct: number;
}

export function chapterSegments(chapters: readonly Chapter[], duration: number): ChapterSegment[] {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  if (chapters.length < 2) {
    return [{title: '', start: 0, end: duration, leftPct: 0, widthPct: 100}];
  }
  const sorted = [...chapters].sort((a, b) => a.start - b.start);
  return sorted
    .map((chapter, index) => {
      const start = Math.max(0, Math.min(duration, chapter.start));
      const nextStart = sorted[index + 1]?.start;
      const rawEnd = Number.isFinite(chapter.end) ? chapter.end! : (nextStart ?? duration);
      const end = Math.max(start, Math.min(duration, rawEnd));
      return {
        title: chapter.title,
        start,
        end,
        leftPct: (start / duration) * 100,
        widthPct: ((end - start) / duration) * 100,
      };
    })
    .filter(seg => seg.widthPct > 0);
}

/**
 * Finds the index of the active caption row for `currentTime` (within a 6s display window).
 */
export function activeCueIndex(rows: readonly CaptionRow[], currentTime: number): number {
  if (!rows.length || !Number.isFinite(currentTime) || currentTime < 0) return -1;
  let low = 0;
  let high = rows.length - 1;
  let candidate = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (rows[mid].start <= currentTime + 0.05) {
      candidate = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  if (candidate === -1) return -1;
  const nextStart = rows[candidate + 1]?.start ?? Infinity;
  const maxEnd = Math.min(nextStart, rows[candidate].start + 8);
  return currentTime <= maxEnd ? candidate : -1;
}

export function filterCaptionRows(rows: readonly CaptionRow[], query: string): CaptionRow[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...rows];
  return rows.filter(row => row.text.toLowerCase().includes(needle));
}

export interface LoopRange {
  enabled: boolean;
  start: number | null;
  end: number | null;
}

export function shouldLoopAb(currentTime: number, loop: LoopRange): number | null {
  if (!loop.enabled || loop.start === null || loop.end === null) return null;
  if (loop.end <= loop.start + 0.5) return null;
  if (currentTime >= loop.end || currentTime < loop.start - 0.5) return loop.start;
  return null;
}

export function sortFilesNaturally<T extends {name: string}>(files: readonly T[]): T[] {
  return [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric: true, sensitivity: 'base'}));
}

export function clampTime(value: number, duration: number): number {
  if (!Number.isFinite(value)) return 0;
  if (!Number.isFinite(duration) || duration <= 0) return Math.max(0, value);
  return Math.max(0, Math.min(duration, value));
}

export function stepPlaybackSpeed(current: number, direction: -1 | 1): number {
  const idx = PLAYBACK_SPEEDS.findIndex(rate => Math.abs(rate - current) < 0.01);
  if (idx === -1) return 1;
  return PLAYBACK_SPEEDS[Math.max(0, Math.min(PLAYBACK_SPEEDS.length - 1, idx + direction))];
}

export const KEYBOARD_SHORTCUTS = [
  {keys: 'Space / K', action: 'Play or pause'},
  {keys: 'J / L', action: 'Rewind / Forward 10 seconds'},
  {keys: '← / →', action: 'Rewind / Forward 5 seconds'},
  {keys: '↑ / ↓', action: 'Volume up / down'},
  {keys: 'M', action: 'Mute or unmute'},
  {keys: 'C', action: 'Toggle captions'},
  {keys: 'T', action: 'Theater mode'},
  {keys: 'F', action: 'Fullscreen'},
  {keys: 'P', action: 'Picture-in-Picture'},
  {keys: '< / >', action: 'Decrease / Increase speed'},
  {keys: '0 – 9', action: 'Jump to 0% – 90%'},
  {keys: 'S', action: 'Capture slide screenshot'},
  {keys: '?', action: 'Toggle shortcuts guide'},
] as const;
