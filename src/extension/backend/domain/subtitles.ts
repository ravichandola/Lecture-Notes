import {cleanRows} from './transcript.ts';
import type {Chapter} from './lecture.ts';
import type {CaptionRow} from './timeline.ts';

/**
 * Parses a WebVTT, SRT, or plain timestamped text value into seconds.
 */
export function parseSubtitleTimestamp(raw: string): number {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return NaN;
  const parts = cleaned.split(':');
  if (parts.length < 2 || parts.length > 3) return NaN;
  let total = 0;
  for (let index = 0; index < parts.length; index++) {
    const segment = parts[index];
    const value = index === parts.length - 1 ? Number(segment) : /^\d+$/.test(segment) ? Number(segment) : NaN;
    if (!Number.isFinite(value) || value < 0) return NaN;
    if (index > 0 && value >= 60) return NaN;
    total = total * 60 + value;
  }
  return total;
}

function stripCueTags(text: string): string {
  return text
    .replace(/<\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?>/g, ' ')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseTimedBlocks(normalized: string): CaptionRow[] {
  const blocks = normalized.split(/\n{2,}/);
  const rows: CaptionRow[] = [];
  const cueLine = /^(\d{1,3}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?\s*-->\s*(\d{1,3}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?/;

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean);
    if (!lines.length) continue;
    const head = lines[0];
    if (/^(?:WEBVTT(?:\s|$)|NOTE(?:\s|$)|STYLE(?:\s|$)|REGION(?:\s|$))/i.test(head)) continue;

    const arrowIndex = lines.findIndex(line => cueLine.test(line));
    if (arrowIndex === -1) continue;

    const timeLine = lines[arrowIndex];
    const startToken = timeLine.split('-->')[0]?.trim() ?? '';
    const start = parseSubtitleTimestamp(startToken);
    if (!Number.isFinite(start)) continue;

    const text = stripCueTags(lines.slice(arrowIndex + 1).join(' '));
    if (text) rows.push({start: Math.floor(start * 10) / 10, text});
  }
  return cleanRows(rows);
}

function parseTimestampedLines(normalized: string): CaptionRow[] {
  const rows: CaptionRow[] = [];
  const pattern = /^\s*[[(]?((?:\d{1,3}:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)[\])]?(?:\s*[-–—:]\s*|\s+)(.+?)\s*$/;
  for (const line of normalized.split('\n')) {
    const match = line.match(pattern);
    if (!match) continue;
    const start = parseSubtitleTimestamp(match[1]);
    const text = stripCueTags(match[2]);
    if (Number.isFinite(start) && text) rows.push({start: Math.floor(start * 10) / 10, text});
  }
  return cleanRows(rows);
}

/**
 * Parses .vtt, .srt, or timestamped .txt subtitle content into sorted CaptionRow entries.
 */
export function parseSubtitles(content: string): CaptionRow[] {
  const normalized = content
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trim();
  if (!normalized) return [];
  const timed = parseTimedBlocks(normalized);
  if (timed.length) return timed;
  return parseTimestampedLines(normalized);
}

/**
 * Converts CaptionRow entries into a WebVTT track string for the HTML5 video player.
 */
export function toWebVtt(rows: readonly CaptionRow[], duration = 0): string {
  const format = (seconds: number) => {
    const clamped = Math.max(0, seconds);
    const hours = Math.floor(clamped / 3600);
    const mins = Math.floor((clamped % 3600) / 60);
    const secs = Math.floor(clamped % 60);
    const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
    return [hours, mins, secs].map(n => String(n).padStart(2, '0')).join(':') + '.' + String(ms).padStart(3, '0');
  };
  const lines = ['WEBVTT', ''];
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    const nextStart = rows[index + 1]?.start;
    const end =
      nextStart !== undefined && nextStart > row.start
        ? Math.min(row.start + 6, nextStart)
        : duration > row.start
          ? Math.min(row.start + 5, duration)
          : row.start + 4;
    lines.push(format(row.start) + ' --> ' + format(end), row.text, '');
  }
  return lines.join('\n');
}

/**
 * Parses chapter markers from WebVTT or timestamped plain-text chapter lists.
 */
export function parseChaptersText(content: string): Chapter[] {
  const rows = parseSubtitles(content);
  if (rows.length < 2) return [];
  const list = rows.map(row => ({start: Math.floor(row.start), title: row.text.slice(0, 100)}));
  const deduped = new Map<number, Chapter>();
  for (const item of list) {
    if (!deduped.has(item.start) && item.title) deduped.set(item.start, item);
  }
  const sorted = [...deduped.values()].sort((a, b) => a.start - b.start);
  if (sorted.length < 2) return [];
  if (sorted[0].start > 0) sorted.unshift({start: 0, title: 'Intro'});
  return sorted.map((item, index) => ({
    ...item,
    end: sorted[index + 1]?.start ?? Infinity,
  }));
}
