/**
 * A complete copy of what this install has saved, as one file, and the way back in. Chrome ties saved data to an
 * extension's ID, so this is how lectures move to a new install. See docs/extension/backend/storage.md §6.6.
 *
 * The file is one JSON object per line, so a large library (screenshots are data URLs) is never one huge string.
 * Never included: the Gemini key, account sign-in tokens, local video file handles (re-open the file instead)
 * and unfinished print jobs.
 */
import {listVideoIds, notifyHistoryChange, putRecords, readHistory} from './history.ts';
import type {HistoryRecord} from './history.ts';
import {addPlaylistStores, readPlaylistStores} from './playlists.ts';
import {CARD_QUESTIONS_KEY} from './card-questions.ts';
import {AI_MODE_STORAGE_KEY} from '../platform/ai/capabilities.ts';
import {EXAMS_KEY, EXAM_DAY_KEY} from '../domain/exam-plan.ts';
import {REVIEW_DAY_KEY, REVIEW_SETTINGS_KEY} from '../domain/global-review.ts';
import {REMINDER_LOG_KEY, REMINDER_SETTINGS_KEY} from '../domain/reminders.ts';
import {asRecord} from '../domain/validation.ts';

const FORMAT = 'notestream-backup';
const VERSION = 1;

/** `chrome.storage.local` keys that hold the learner's settings and progress. */
export const SETTING_KEYS: readonly string[] = [
  'lectureNotesComfort',
  'notestreamProgress2',
  'notestreamProgress',
  REMINDER_SETTINGS_KEY,
  REMINDER_LOG_KEY,
  REVIEW_SETTINGS_KEY,
  REVIEW_DAY_KEY,
  EXAMS_KEY,
  EXAM_DAY_KEY,
  CARD_QUESTIONS_KEY,
  AI_MODE_STORAGE_KEY,
];
/** `localStorage` keys of the extension pages. */
export const LOCAL_KEYS: readonly string[] = [
  'lecture-notes-comfort',
  'notestream-study-workspace',
  'notestream-player-prefs',
  'lecture-notes-ask-privacy-seen',
];

export interface RestoreSummary {
  lectures: number;
  skipped: number;
  playlists: number;
}

const line = (entry: object) => JSON.stringify(entry) + '\n';

export async function createBackup(): Promise<{file: Blob; lectures: number}> {
  const ids = await listVideoIds();
  const parts: Blob[] = [
    new Blob([line({type: 'header', format: FORMAT, version: VERSION, createdAt: new Date().toISOString()})]),
  ];
  let count = 1;
  const add = (entries: object[]) => {
    if (!entries.length) return;
    // A Blob per lecture keeps the records out of one growing string.
    parts.push(new Blob([entries.map(line).join('')]));
    count += entries.length;
  };
  for (const id of ids) add((await readHistory(id)).map(record => ({type: 'record', record})));
  const {playlists, videos} = await readPlaylistStores();
  add(playlists.map(value => ({type: 'playlist', value})));
  add(videos.map(value => ({type: 'video', value})));
  const settings = (await globalThis.chrome?.storage?.local?.get?.([...SETTING_KEYS])) ?? {};
  add(Object.entries(settings).map(([key, value]) => ({type: 'setting', key, value})));
  add(
    LOCAL_KEYS.flatMap(key => {
      const value = globalThis.localStorage?.getItem(key);
      return typeof value === 'string' ? [{type: 'local', key, value}] : [];
    }),
  );
  parts.push(new Blob([line({type: 'end', entries: count})]));
  return {file: new Blob(parts, {type: 'application/x-ndjson'}), lectures: ids.length};
}

async function* entries(file: Blob) {
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
  let pieces: string[] = [];
  const parse = (text: string) => {
    let entry: Record<string, unknown> | null | undefined;
    try {
      entry = asRecord(JSON.parse(text));
    } catch {
      entry = undefined;
    }
    if (!entry) throw new Error('This file is not a NoteStream backup, or it is damaged.');
    return entry;
  };
  for (;;) {
    const {value, done} = await reader.read();
    if (done) break;
    let from = 0;
    for (let at = value.indexOf('\n'); at >= 0; at = value.indexOf('\n', from)) {
      pieces.push(value.slice(from, at));
      const text = pieces.join('');
      pieces = [];
      from = at + 1;
      if (text) yield parse(text);
    }
    pieces.push(value.slice(from));
  }
  const rest = pieces.join('');
  if (rest) yield parse(rest);
}

function record(entry: Record<string, unknown>): HistoryRecord {
  const value = asRecord(entry.record);
  if (
    typeof value?.videoId !== 'string' ||
    !value.videoId ||
    typeof value.part !== 'string' ||
    value.value === undefined
  ) {
    throw new Error('This backup has a damaged lecture record.');
  }
  return {videoId: value.videoId, part: value.part, value: value.value};
}

/** Reads the whole file before anything is written, so a damaged or cut-off file changes nothing. */
async function check(file: Blob) {
  let seen = 0;
  let complete = false;
  for await (const entry of entries(file)) {
    if (complete) throw new Error('This backup is damaged.');
    if (!seen && (entry.type !== 'header' || entry.format !== FORMAT))
      throw new Error('This file is not a NoteStream backup.');
    if (!seen && entry.version !== VERSION) throw new Error('This backup was made by a different NoteStream version.');
    if (entry.type === 'record') record(entry);
    if (entry.type === 'end') complete = entry.entries === seen;
    else seen += 1;
  }
  if (!complete) throw new Error('This backup is incomplete. Download it again from the old install.');
}

/**
 * Adds what the backup holds. Lectures and playlists already saved here are left untouched; settings and
 * progress are taken from the backup.
 */
export async function restoreBackup(file: Blob): Promise<RestoreSummary> {
  await check(file);
  const existing = new Set(await listVideoIds());
  const restored = new Set<string>();
  const skipped = new Set<string>();
  const playlists: unknown[] = [];
  const videos: unknown[] = [];
  const settings: Record<string, unknown> = {};
  let batch: HistoryRecord[] = [];
  // One transaction for each lecture, so a failure never leaves half of one behind.
  const flush = async () => {
    if (!batch.length) return;
    await putRecords(batch);
    restored.add(batch[0].videoId);
    batch = [];
  };
  for await (const entry of entries(file)) {
    if (entry.type === 'record') {
      const next = record(entry);
      if (batch.length && batch[0].videoId !== next.videoId) await flush();
      if (existing.has(next.videoId)) skipped.add(next.videoId);
      else batch.push(next);
    } else if (entry.type === 'playlist') playlists.push(entry.value);
    else if (entry.type === 'video') videos.push(entry.value);
    else if (entry.type === 'setting' && SETTING_KEYS.includes(String(entry.key)))
      settings[String(entry.key)] = entry.value;
    else if (entry.type === 'local' && LOCAL_KEYS.includes(String(entry.key)) && typeof entry.value === 'string') {
      globalThis.localStorage?.setItem(String(entry.key), entry.value);
    }
  }
  await flush();
  const added = await addPlaylistStores(playlists, videos);
  if (Object.keys(settings).length) await globalThis.chrome?.storage?.local?.set?.(settings);
  for (const id of restored) notifyHistoryChange('notes-updated', id);
  return {lectures: restored.size, skipped: skipped.size, playlists: added};
}
