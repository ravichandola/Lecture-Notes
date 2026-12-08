import type {CaptionRow} from './timeline.ts';

/**
 * Pure planning for the player's dubbed-audio track (Hindi audio beta): which spoken line belongs to which
 * stretch of the video, when to start it, and how fast to say it. No DOM, no speech or translation APIs.
 */

/** One line the dub speaks: a sentence-sized merge of caption rows. */
export interface DubCue {
  start: number;
  end: number;
  text: string;
}

export interface DubCueOptions {
  /** Merge rows until a line reaches about this many characters. */
  maxChars?: number;
  /** ...or spans this many seconds. */
  maxSeconds?: number;
  /** A silence longer than this always starts a new line. */
  maxGap?: number;
  /** How long the last line may run when the video duration is unknown. */
  tailSeconds?: number;
}

const SENTENCE_END = /[.!?।…]["')\]]?$/;

/**
 * Captions arrive as short fragments (often 2–4 words). Translating and speaking fragments sounds choppy and
 * loses grammar, so consecutive rows are merged into sentence-sized lines that keep the first row's start.
 */
export function buildDubCues(rows: readonly CaptionRow[], duration = 0, options: DubCueOptions = {}): DubCue[] {
  const {maxChars = 180, maxSeconds = 12, maxGap = 2.5, tailSeconds = 5} = options;
  const sorted = rows
    .map(row => ({start: row.start, text: row.text.replace(/\s+/g, ' ').trim()}))
    .filter(row => Number.isFinite(row.start) && row.start >= 0 && row.text)
    .sort((a, b) => a.start - b.start);

  const groups: {start: number; last: number; text: string}[] = [];
  for (const row of sorted) {
    const current = groups[groups.length - 1];
    const canMerge = current
      && !SENTENCE_END.test(current.text)
      && row.start - current.last <= maxGap
      && row.start - current.start < maxSeconds
      && current.text.length + row.text.length < maxChars;
    if (canMerge) {
      current.text += ' ' + row.text;
      current.last = row.start;
    } else {
      groups.push({start: row.start, last: row.start, text: row.text});
    }
  }

  return groups.map((group, index) => {
    const next = groups[index + 1]?.start;
    const fallbackEnd = duration > group.last ? Math.min(group.last + tailSeconds, duration) : group.last + tailSeconds;
    const end = next !== undefined && next > group.start ? next : fallbackEnd;
    return {start: group.start, end: Math.max(end, group.start + 0.5), text: group.text};
  });
}

/** Index of the cue playing at `time`, or -1 between/outside cues. Binary search: cues are sorted. */
export function dubCueIndexAt(cues: readonly DubCue[], time: number): number {
  let low = 0;
  let high = cues.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (cues[mid].start <= time) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return found >= 0 && time < cues[found].end ? found : -1;
}

/** Roughly how many characters of Hindi a TTS voice says per second at rate 1. */
export const HINDI_CHARS_PER_SECOND = 14;
export const MIN_SPEECH_RATE = 0.8;
export const MAX_SPEECH_RATE = 2;

/**
 * Speech rate that makes `text` fit the time its cue has on screen. Follows the video's playback speed, speeds
 * up (to a cap) when the line is long, and never slows below the video's pace. `remainingSeconds` is video time.
 */
export function fitSpeechRate(text: string, remainingSeconds: number, playbackRate = 1): number {
  const videoRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
  const realSeconds = Math.max(0.5, remainingSeconds) / videoRate;
  const neededSeconds = text.length / HINDI_CHARS_PER_SECOND;
  const rate = Math.max(videoRate, neededSeconds / realSeconds);
  return Math.round(Math.min(MAX_SPEECH_RATE, Math.max(MIN_SPEECH_RATE, rate)) * 100) / 100;
}

export type DubAction =
  | {type: 'none'}
  | {type: 'wait'}
  | {type: 'speak'; index: number; interrupt: boolean};

/** A cue that is still speaking may run into the next one by this much before being cut off. */
export const DUB_OVERRUN_GRACE_SECONDS = 1.5;

/**
 * What the dub should do on a playback tick. A line is started at most once per pass (`lastStarted`). A line that
 * overruns into the next cue gets a short grace period, then is interrupted so the dub never drifts behind.
 */
export function nextDubAction({
  cues,
  time,
  lastStarted,
  speakingIndex,
  isTranslated,
}: {
  cues: readonly DubCue[];
  time: number;
  lastStarted: number;
  /** Index of the line being spoken right now, or -1 when silent. */
  speakingIndex: number;
  isTranslated: (index: number) => boolean;
}): DubAction {
  const index = dubCueIndexAt(cues, time);
  if (index < 0 || index === lastStarted) return {type: 'none'};
  if (!isTranslated(index)) return {type: 'wait'};
  if (speakingIndex < 0) return {type: 'speak', index, interrupt: false};
  const late = time - cues[index].start;
  if (speakingIndex === index - 1 && late < DUB_OVERRUN_GRACE_SECONDS) return {type: 'wait'};
  return {type: 'speak', index, interrupt: true};
}

/**
 * Indexes (in play order) that should be translated next: the current cue and a few ahead, skipping ones done.
 * Returns at most `batchSize`.
 */
export function pendingTranslationIndexes(
  cues: readonly DubCue[],
  time: number,
  isTranslated: (index: number) => boolean,
  {lookahead = 8, batchSize = 4}: {lookahead?: number; batchSize?: number} = {},
): number[] {
  const active = dubCueIndexAt(cues, time);
  let from = active;
  if (from < 0) {
    from = cues.findIndex(cue => cue.start > time);
    if (from < 0) return [];
  }
  const picked: number[] = [];
  for (let index = from; index < Math.min(cues.length, from + lookahead) && picked.length < batchSize; index++) {
    if (!isTranslated(index)) picked.push(index);
  }
  return picked;
}

/**
 * Packs several lines into one numbered block so a single request translates them all, and unpacks the reply.
 * `unpackNumberedLines` returns null when the reply's lines cannot be matched one-to-one.
 */
export function packNumberedLines(lines: readonly string[]): string {
  return lines.map((line, index) => `[${index + 1}] ${line.replace(/\s+/g, ' ').trim()}`).join('\n');
}

export function unpackNumberedLines(reply: string, expected: number): string[] | null {
  const found = new Map<number, string>();
  for (const raw of reply.split(/\r?\n/)) {
    const match = raw.match(/^\s*[[(]?(\d{1,3})[\])]?[.:)]?\s+(.+?)\s*$/);
    if (!match) continue;
    const number = Number(match[1]);
    if (number >= 1 && number <= expected && !found.has(number)) found.set(number, match[2]);
  }
  if (found.size !== expected) return null;
  return Array.from({length: expected}, (_, index) => found.get(index + 1) ?? '');
}

/** Original-audio volume multiplier while the dub plays, so the dub stays understandable. */
export const DUB_DUCK_LEVEL = 0.15;
