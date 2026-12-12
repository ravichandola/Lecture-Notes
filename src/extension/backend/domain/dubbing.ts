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
    const canMerge =
      current &&
      !SENTENCE_END.test(current.text) &&
      row.start - current.last <= maxGap &&
      row.start - current.start < maxSeconds &&
      current.text.length + row.text.length < maxChars;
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

/**
 * The dub speaks at a calm, natural pace instead of squeezing each line into its time slot (squeezed Hindi is
 * hard to follow). It follows the video's speed only within this narrow band.
 */
export const MIN_SPEECH_RATE = 0.9;
export const MAX_SPEECH_RATE = 1.2;

/** Natural speech rate for the dub at the video's playback speed. */
export function dubSpeechRate(playbackRate = 1): number {
  const videoRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
  return Math.round(Math.min(MAX_SPEECH_RATE, Math.max(MIN_SPEECH_RATE, videoRate)) * 100) / 100;
}

/** Why the video is held: the voice is still finishing a line, or the next line is not translated yet. */
export type DubHoldReason = 'voice' | 'translation';

export type DubAction = {type: 'none'} | {type: 'hold'; reason: DubHoldReason} | {type: 'speak'; index: number};

/**
 * Longest the video may be held for one line. A safety net for a voice that never reports finishing; a
 * 180-character line at natural pace takes about 13 s.
 */
export const DUB_MAX_HOLD_SECONDS = 20;

/**
 * What the dub should do on a playback tick, like a dubbed video: every line is spoken in full at a natural
 * pace, and when a line is longer than its moment the video waits for it instead of the voice rushing or being
 * cut off. A line is started at most once per pass (`lastStarted`).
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
  if (speakingIndex >= 0) return {type: 'hold', reason: 'voice'};
  if (!isTranslated(index)) return {type: 'hold', reason: 'translation'};
  return {type: 'speak', index};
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

/** Original-audio volume multipliers the learner can pick while the dub plays. */
export const DUB_DUCK_LEVELS = [0, 0.15, 0.3, 0.5] as const;
export type DubDuckLevel = (typeof DUB_DUCK_LEVELS)[number];
export const DUB_DUCK_LEVEL: DubDuckLevel = 0.15;

export function normalizeDuckLevel(value: unknown): DubDuckLevel {
  return DUB_DUCK_LEVELS.find(level => level === value) ?? DUB_DUCK_LEVEL;
}

/** How many lines to translate before the dub reports ready, so the first lines never wait. */
export const DUB_PRELOAD_LINES = 4;
