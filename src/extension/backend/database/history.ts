import {DEFAULT_LANGUAGE, createLanguageMap, isSupportedLanguage} from '../domain/languages.ts';
import type {Language} from '../domain/languages.ts';
import type {Chapter, PrintDocument, Revision, Screenshot, Term, WeakTopic} from '../domain/lecture.ts';
import type {CardSchedule} from '../domain/review-schedule.ts';
import {asList, asRecord} from '../domain/validation.ts';
import {summarizeReviewSources} from '../domain/global-review.ts';
import type {ReviewSource, ScanEntry} from '../domain/global-review.ts';
import {readChapters, readScreenshot} from './record-values.ts';
import {extensionApi} from '../platform/extension-api.ts';
import {REVIEW_CHANGED_MESSAGE} from '../domain/reminders.ts';
import {summarizeRevisions} from '../domain/gamification/review-load.ts';
import type {ReviewLoad, RevisionSource} from '../domain/gamification/types.ts';

export interface HistoryRecord {
  videoId: string;
  part: string;
  value: unknown;
}

type HistoryPart = readonly [part: string, value: unknown];
type HistoryChange = 'notes-updated' | 'revision-updated' | 'study-updated' | 'frames-cleared' | 'deleted';

interface LectureSearchItem {
  language: Language;
  start: number;
  heading: string;
  explanation: string;
  text: string;
  terms: Term[];
}

export interface LectureSummary {
  videoId: string;
  title: string;
  duration: number;
  watchedThrough: number;
  chapters: Chapter[];
  fullTranscript: boolean;
  preferredLanguage: Language;
  bytes: number;
  frameBytes: number;
  frameCount: number;
  captionCount: number;
  languages: Record<Language, ReturnType<typeof emptyLanguageStats>>;
  searchItems: LectureSearchItem[];
}

function numberOr(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function textOr(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value ? value : fallback;
}

function isHistoryRecord(value: unknown): value is HistoryRecord {
  const record = asRecord(value);
  return typeof record?.videoId === 'string' && typeof record.part === 'string';
}

export const HISTORY_CHANNEL = 'lecture-notes-library';

/** Identifies this page, so a page can tell its own change messages from those of other open pages. */
const PAGE_ID = Math.random().toString(36).slice(2);

export function isOwnHistoryChange(data: unknown) {
  return (data as {origin?: unknown} | null)?.origin === PAGE_ID;
}

export function notifyHistoryChange(type: HistoryChange, videoId: string) {
  let channel: BroadcastChannel | undefined;
  try {
    channel = new BroadcastChannel(HISTORY_CHANNEL);
    channel.postMessage({type, videoId, origin: PAGE_ID});
  } catch {
    // The data is already saved. A view can still refresh it from IndexedDB.
  } finally {
    channel?.close();
  }
  // Wakes the service worker so the toolbar badge follows. Removing screenshots cannot change the due count.
  if (type !== 'frames-cleared') {
    try {
      extensionApi()
        ?.runtime?.sendMessage?.({type: REVIEW_CHANGED_MESSAGE})
        ?.catch?.(() => {});
    } catch {
      // No worker to tell, e.g. while the extension reloads; the hourly refresh catches up.
    }
  }
}

let connection: Promise<IDBDatabase> | undefined;

function database() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('lecture-notes', 1);
    request.onupgradeneeded = () => {
      const lectures = request.result.createObjectStore('lectures', {keyPath: ['videoId', 'part']});
      lectures.createIndex('video', 'videoId');
      const prints = request.result.createObjectStore('prints', {keyPath: 'id'});
      prints.createIndex('expiry', 'expiry');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => {
    connection = undefined;
    throw error;
  });
  return connection;
}

function transact<T>(
  name: 'lectures' | 'prints',
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T>;
function transact(
  name: 'lectures' | 'prints',
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => void,
): Promise<void>;
async function transact(
  name: 'lectures' | 'prints',
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<unknown> | void,
) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    tx.onabort = () => reject(tx.error ?? new Error('Local storage transaction was interrupted.'));
    const request = action(tx.objectStore(name));
    tx.oncomplete = () => resolve(request?.result);
  });
}

/** Every lecture id that has any saved record. Used by backup and restore. */
export async function listVideoIds(): Promise<string[]> {
  const keys: unknown = await transact('lectures', 'readonly', store => store.getAllKeys());
  return [
    ...new Set(
      asList(keys)
        .map(key => asList(key)[0])
        .filter((id): id is string => typeof id === 'string'),
    ),
  ];
}

/** Writes records exactly as given, in one transaction. Restoring a backup only; app code uses writeHistory. */
export function putRecords(records: readonly HistoryRecord[]) {
  return transact('lectures', 'readwrite', store => {
    for (const {videoId, part, value} of records) store.put({videoId, part, value});
  });
}

export async function readHistory(videoId: string): Promise<HistoryRecord[]> {
  const values: unknown = await transact('lectures', 'readonly', store => store.index('video').getAll(videoId));
  return asList(values).filter(isHistoryRecord);
}

function putHistoryPart(store: IDBObjectStore, videoId: string, part: string, value: unknown) {
  if (part.startsWith('miss:') && asRecord(value)?.missedAt === 0) {
    const lookup = store.get([videoId, part]);
    lookup.onsuccess = () => {
      if (!lookup.result) store.put({videoId, part, value});
    };
    return;
  }
  store.put({videoId, part, value});
}

export function writeHistory(videoId: string, parts: readonly HistoryPart[]) {
  return transact('lectures', 'readwrite', store => {
    for (const [part, value] of parts) {
      const record = {videoId, part, value};
      if (part === 'progress') {
        const lookup = store.get([videoId, part]);
        lookup.onsuccess = () => {
          const previous = asRecord(asRecord(lookup.result)?.value);
          const progress = asRecord(value);
          if (previous && progress) {
            record.value = {
              ...progress,
              watchedThrough: Math.max(numberOr(previous.watchedThrough), numberOr(progress.watchedThrough)),
              fullTranscript: Boolean(previous.fullTranscript || progress.fullTranscript),
              chapters: asList(progress.chapters).length ? progress.chapters : previous.chapters,
            };
          }
          store.put(record);
        };
      } else {
        putHistoryPart(store, videoId, part, value);
      }
    }
  });
}

// Serialize review, quiz and mastery updates across extension views in IndexedDB.
export function readRevision(value: unknown): Revision {
  const record = asRecord(value);
  // Preserve legacy fields and card IDs. The scheduler supplies defaults when a card is reviewed.
  return {
    cards: (asRecord(record?.cards) ?? {}) as Record<string, CardSchedule>,
    weakTopics: (asRecord(record?.weakTopics) ?? {}) as Record<string, WeakTopic>,
  };
}

export async function changeRevision(
  videoId: string,
  language: Language,
  update: (current: Revision) => Revision,
  parts: readonly HistoryPart[] = [],
): Promise<Revision> {
  const part = 'revision:' + language;
  let value: Revision | undefined;
  await transact('lectures', 'readwrite', store => {
    const lookup = store.get([videoId, part]);
    lookup.onsuccess = () => {
      value = update(readRevision(asRecord(lookup.result)?.value));
      store.put({videoId, part, value});
      for (const [part, value] of parts) putHistoryPart(store, videoId, part, value);
    };
  });
  if (!value) throw new Error('Revision was not written.');
  notifyHistoryChange('revision-updated', videoId);
  return value;
}

/**
 * The learner's review load across all lectures, for daily quests and the mastery backfill. Walks keys only and
 * reads just the `revision:*` values, so captions, notes and frames are never loaded.
 */
export async function reviewLoad(now = Date.now()): Promise<ReviewLoad> {
  const db = await database();
  return new Promise<ReviewLoad>((resolve, reject) => {
    const tx = db.transaction('lectures', 'readonly');
    const store = tx.objectStore('lectures');
    const videos = new Set<string>();
    const revisions: RevisionSource[] = [];
    tx.onabort = () => reject(tx.error ?? new Error('Could not read the review load.'));
    tx.oncomplete = () => resolve(summarizeRevisions(revisions, videos.size, now));
    const cursor = store.openKeyCursor();
    cursor.onerror = () => reject(cursor.error);
    cursor.onsuccess = () => {
      const current = cursor.result;
      if (!current) return;
      const [videoId, part] = Array.isArray(current.primaryKey) ? current.primaryKey : [];
      if (typeof videoId === 'string') videos.add(videoId);
      if (typeof part === 'string' && part.startsWith('revision:')) {
        const lookup = store.get(current.primaryKey);
        const language = part.slice('revision:'.length);
        lookup.onsuccess = () =>
          revisions.push({videoId: String(videoId), language, revision: readRevision(asRecord(lookup.result)?.value)});
      }
      current.continue();
    };
  });
}

/** All parts of one lecture whose name starts with `prefix`, as a primary-key range. */
function partRange(videoId: string, prefix: string) {
  return IDBKeyRange.bound([videoId, prefix], [videoId, prefix + '￿']);
}

/**
 * Which lectures and languages have flashcard work, for the global review queue. Walks keys only, reads the small
 * `revision:*`, `miss:*` and `view` values, and counts `notes:*` keys without loading them.
 */
export async function scanReviewSources(now = Date.now()): Promise<ReviewSource[]> {
  const db = await database();
  return new Promise<ReviewSource[]>((resolve, reject) => {
    const tx = db.transaction('lectures', 'readonly');
    const store = tx.objectStore('lectures');
    const entries: ScanEntry[] = [];
    tx.onabort = () => reject(tx.error ?? new Error('Could not read the review queue.'));
    tx.oncomplete = () => resolve(summarizeReviewSources(entries, now));
    const cursor = store.openKeyCursor();
    cursor.onerror = () => reject(cursor.error);
    cursor.onsuccess = () => {
      const current = cursor.result;
      if (!current) return;
      const [videoId, part] = Array.isArray(current.primaryKey) ? current.primaryKey : [];
      if (typeof videoId === 'string' && typeof part === 'string') {
        if (part === 'view' || part.startsWith('revision:') || part.startsWith('miss:')) {
          const lookup = store.get(current.primaryKey);
          lookup.onsuccess = () => entries.push({videoId, part, value: asRecord(lookup.result)?.value});
        } else if (part.startsWith('notes:')) {
          entries.push({videoId, part});
        }
      }
      current.continue();
    };
  });
}

/**
 * The records a flashcard deck needs for one lecture and language: notes, edits, quiz misses, the graded quiz,
 * review state, title and view. Captions (`rows`) and screenshots (`frame:*`) are left out; they are the heavy
 * parts, and stored topics keep their own caption start, so card IDs match the per-lecture deck without them.
 */
export async function readLectureParts(videoId: string, language: Language): Promise<HistoryRecord[]> {
  const db = await database();
  return new Promise<HistoryRecord[]>((resolve, reject) => {
    const tx = db.transaction('lectures', 'readonly');
    const store = tx.objectStore('lectures');
    const found: HistoryRecord[] = [];
    tx.onabort = () => reject(tx.error ?? new Error('Could not read the lecture.'));
    tx.oncomplete = () => resolve(found);
    for (const prefix of ['notes:' + language + ':', 'edits:' + language + ':', 'miss:' + language + ':']) {
      const request = store.getAll(partRange(videoId, prefix));
      request.onsuccess = () => found.push(...asList(request.result).filter(isHistoryRecord));
    }
    for (const part of ['progress', 'view', 'revision:' + language, 'practice:' + language + ':quiz']) {
      const request = store.get([videoId, part]);
      request.onsuccess = () => {
        if (isHistoryRecord(request.result)) found.push(request.result);
      };
    }
  });
}

/** The saved screenshot closest to `start` within `window` seconds, read only when a card's answer is shown. */
export async function readFrameNear(videoId: string, start: number, window = 12): Promise<Screenshot | undefined> {
  const values: unknown = await transact('lectures', 'readonly', store => store.getAll(partRange(videoId, 'frame:')));
  let best: Screenshot | undefined;
  for (const item of asList(values)) {
    const frame = readScreenshot(asRecord(item)?.value);
    if (
      frame &&
      Math.abs(frame.start - start) <= window &&
      (!best || Math.abs(frame.start - start) < Math.abs(best.start - start))
    )
      best = frame;
  }
  return best;
}

export async function preparePrint(document: PrintDocument) {
  const id = crypto.randomUUID();
  await transact('prints', 'readwrite', store => {
    const cutoff = Date.now();
    const cursor = store.index('expiry').openCursor(IDBKeyRange.upperBound(cutoff));
    cursor.onsuccess = () => {
      if (!cursor.result) return;
      cursor.result.delete();
      cursor.result.continue();
    };
    store.put({id, expiry: cutoff + 3600000, document});
  });
  return id;
}

export async function readPrint(id: string): Promise<PrintDocument | undefined> {
  const record = asRecord(await transact('prints', 'readonly', store => store.get(id)));
  const document = asRecord(record?.document);
  const lecture = asRecord(document?.lecture);
  if (
    numberOr(record?.expiry) <= Date.now() ||
    typeof lecture?.id !== 'string' ||
    typeof lecture.title !== 'string' ||
    !Array.isArray(document?.entries)
  )
    return undefined;
  return document as unknown as PrintDocument;
}

const encoder = new TextEncoder();

function recordBytes(record: HistoryRecord) {
  return encoder.encode(JSON.stringify(record)).length;
}

function emptyLanguageStats() {
  return {sections: 0, topics: 0, terms: 0, quiz: false, interview: false, quizMisses: 0, weakCount: 0};
}

function ensureLectureEntry(map: Map<string, LectureSummary>, videoId: string) {
  let entry = map.get(videoId);
  if (!entry) {
    entry = {
      videoId,
      title: '',
      duration: 0,
      watchedThrough: 0,
      chapters: [],
      fullTranscript: false,
      preferredLanguage: DEFAULT_LANGUAGE,
      bytes: 0,
      frameBytes: 0,
      frameCount: 0,
      captionCount: 0,
      languages: createLanguageMap(emptyLanguageStats),
      searchItems: [],
    };
    map.set(videoId, entry);
  }
  return entry;
}

export async function listLectures() {
  const db = await database();
  return new Promise<LectureSummary[]>((resolve, reject) => {
    const lectures = new Map<string, LectureSummary>();
    const tx = db.transaction('lectures', 'readonly');
    tx.onabort = () => reject(tx.error ?? new Error('Could not read saved lectures.'));
    const cursorRequest = tx.objectStore('lectures').openCursor();
    cursorRequest.onerror = () => reject(cursorRequest.error);
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) return;
      const record: unknown = cursor.value;
      if (!isHistoryRecord(record)) {
        cursor.continue();
        return;
      }
      const {videoId, part, value} = record;
      const data = asRecord(value);
      const entry = ensureLectureEntry(lectures, videoId);
      const size = recordBytes(record);
      entry.bytes += size;

      const [kind, language] = part.split(':');
      if (kind === 'progress' && data) {
        entry.title = textOr(data.title, entry.title);
        entry.duration = numberOr(data.duration);
        entry.watchedThrough = numberOr(data.watchedThrough);
        entry.chapters = readChapters(data.chapters);
        entry.fullTranscript = Boolean(data.fullTranscript);
      } else if (kind === 'view' && isSupportedLanguage(data?.language)) {
        entry.preferredLanguage = data.language;
      } else if (kind === 'rows' && Array.isArray(value)) {
        entry.captionCount += value.length;
      } else if (kind === 'frame') {
        entry.frameCount += 1;
        entry.frameBytes += size;
      } else if (kind === 'notes' && data && isSupportedLanguage(language)) {
        const stats = entry.languages[language];
        const topics = asList(data.topics)
          .map(asRecord)
          .filter(topic => topic !== undefined);
        if (topics.length) stats.sections += 1;
        stats.topics += topics.length;
        for (const topic of topics) {
          const terms = asList(topic.terms).flatMap(item => {
            const term = asRecord(item);
            return typeof term?.term === 'string' && typeof term.meaning === 'string'
              ? [{term: term.term, meaning: term.meaning}]
              : [];
          });
          stats.terms += terms.length;
          const pointsText = asList(topic.points)
            .map(point => asRecord(point)?.text)
            .join(' ');
          const diagramText = asList(asRecord(topic.diagram)?.steps)
            .map(asRecord)
            .filter(step => step !== undefined)
            .map(step => textOr(step.label) + ' ' + textOr(step.detail))
            .join(' ');
          entry.searchItems.push({
            language,
            start: numberOr(asRecord(topic.caption)?.start, numberOr(data.first)),
            heading: textOr(topic.heading),
            explanation: textOr(topic.explanation),
            text: [
              topic.heading,
              topic.takeaway,
              topic.explanation,
              pointsText,
              asRecord(topic.code)?.snippet,
              topic.example,
              diagramText,
            ]
              .filter(Boolean)
              .join(' '),
            terms,
          });
        }
      } else if (kind === 'practice' && asList(data?.questions).length && isSupportedLanguage(language)) {
        const activity = part.split(':')[2];
        if (activity === 'quiz') {
          entry.languages[language].quiz = true;
          const answers = data?.answers;
          if (data?.graded && Array.isArray(answers)) {
            entry.languages[language].quizMisses = asList(data.questions).filter(
              (question, index) => answers[index] !== asRecord(question)?.correctIndex,
            ).length;
          }
        }
        if (activity === 'interview') entry.languages[language].interview = true;
      } else if (kind === 'revision' && data && isSupportedLanguage(language)) {
        const weak = Object.values(readRevision(data).weakTopics).filter(
          item => item && !item.resolved && (item.quizMisses ?? 0) + (item.reviewMisses ?? 0) > 0,
        );
        entry.languages[language].weakCount = weak.length;
      }
      cursor.continue();
    };
    tx.oncomplete = () => resolve([...lectures.values()]);
  });
}

function deleteMatchingRecords(videoId: string, predicate?: (part: string) => boolean) {
  return transact('lectures', 'readwrite', store => {
    const cursor = store.index('video').openKeyCursor(IDBKeyRange.only(videoId));
    cursor.onsuccess = () => {
      if (!cursor.result) return;
      const key = cursor.result.primaryKey;
      if (!predicate || (Array.isArray(key) && typeof key[1] === 'string' && predicate(key[1]))) store.delete(key);
      cursor.result.continue();
    };
  });
}

export function deleteLecture(videoId: string) {
  return deleteMatchingRecords(videoId);
}

export function deleteLectureFrames(videoId: string) {
  return deleteMatchingRecords(videoId, part => typeof part === 'string' && part.startsWith('frame:'));
}

export function deleteLectureNotes(videoId: string, language: Language | null = null) {
  return deleteMatchingRecords(videoId, part => {
    if (typeof part !== 'string') return false;
    if (language) {
      return part.startsWith('notes:' + language + ':') || part.startsWith('edits:' + language + ':');
    }
    return (
      part.startsWith('notes:') || part.startsWith('edits:') || part.startsWith('frame:') || part.startsWith('cleared:')
    );
  });
}

export function deleteSectionRecords(
  videoId: string,
  language: Language,
  sectionId: number,
  frameIds: readonly number[] = [],
) {
  const editKey = 'edits:' + language + ':' + sectionId;
  const frameSet = new Set(frameIds.map(id => 'frame:' + id));
  return deleteMatchingRecords(videoId, part => part === editKey || frameSet.has(part));
}

export async function storageEstimate() {
  try {
    return (await navigator.storage?.estimate?.()) ?? {};
  } catch {
    return {};
  }
}
