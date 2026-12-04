import {DEFAULT_LANGUAGE, createLanguageMap} from '../../domain/languages.js';

export const HISTORY_CHANNEL = 'lecture-notes-library';

export function notifyHistoryChange(type, videoId) {
  let channel;
  try {
    channel = new BroadcastChannel(HISTORY_CHANNEL);
    channel.postMessage({type, videoId});
  } catch {
    // The data is already saved. A view can still refresh it from IndexedDB.
  } finally {
    channel?.close();
  }
}

let connection;

function database() {
  connection ??= new Promise((resolve, reject) => {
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

async function transact(name, mode, action) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    tx.onabort = () => reject(tx.error ?? new Error('Local storage transaction was interrupted.'));
    const request = action(tx.objectStore(name));
    tx.oncomplete = () => resolve(request?.result);
  });
}

export function readHistory(videoId) {
  return transact('lectures', 'readonly', store => store.index('video').getAll(videoId));
}

function putHistoryPart(store, videoId, part, value) {
  if (part.startsWith('miss:') && value.missedAt === 0) {
    const lookup = store.get([videoId, part]);
    lookup.onsuccess = () => {
      if (!lookup.result) store.put({videoId, part, value});
    };
    return;
  }
  store.put({videoId, part, value});
}

export function writeHistory(videoId, parts) {
  return transact('lectures', 'readwrite', store => {
    for (const [part, value] of parts) {
      const record = {videoId, part, value};
      if (part === 'progress') {
        const lookup = store.get([videoId, part]);
        lookup.onsuccess = () => {
          const previous = lookup.result?.value;
          if (previous) {
            record.value = {...value,
              watchedThrough: Math.max(previous.watchedThrough, value.watchedThrough),
              fullTranscript: previous.fullTranscript || value.fullTranscript,
              chapters: value.chapters.length ? value.chapters : previous.chapters};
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
export async function changeRevision(videoId, language, update, parts = []) {
  const part = 'revision:' + language;
  let value;
  await transact('lectures', 'readwrite', store => {
    const lookup = store.get([videoId, part]);
    lookup.onsuccess = () => {
      value = update(lookup.result?.value ?? {cards: {}, weakTopics: {}});
      store.put({videoId, part, value});
      for (const [part, value] of parts) putHistoryPart(store, videoId, part, value);
    };
  });
  notifyHistoryChange('revision-updated', videoId);
  return value;
}

export async function preparePrint(document) {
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

export async function readPrint(id) {
  const record = await transact('prints', 'readonly', store => store.get(id));
  return record?.expiry > Date.now() ? record.document : undefined;
}

const encoder = new TextEncoder();

function recordBytes(record) {
  return encoder.encode(JSON.stringify(record)).length;
}

function emptyLanguageStats() {
  return {sections: 0, topics: 0, terms: 0, quiz: false, interview: false, quizMisses: 0, weakCount: 0};
}

function ensureLectureEntry(map, videoId) {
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
  return new Promise((resolve, reject) => {
    const lectures = new Map();
    const tx = db.transaction('lectures', 'readonly');
    tx.onabort = () => reject(tx.error ?? new Error('Could not read saved lectures.'));
    const cursorRequest = tx.objectStore('lectures').openCursor();
    cursorRequest.onerror = () => reject(cursorRequest.error);
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) return;
      const record = cursor.value;
      const {videoId, part, value} = record;
      const entry = ensureLectureEntry(lectures, videoId);
      const size = recordBytes(record);
      entry.bytes += size;

      const [kind, language] = part.split(':');
      if (kind === 'progress' && value) {
        entry.title = value.title || entry.title;
        entry.duration = value.duration || 0;
        entry.watchedThrough = value.watchedThrough || 0;
        entry.chapters = Array.isArray(value.chapters) ? value.chapters : [];
        entry.fullTranscript = Boolean(value.fullTranscript);
      } else if (kind === 'view' && value?.language) {
        entry.preferredLanguage = value.language;
      } else if (kind === 'rows' && Array.isArray(value)) {
        entry.captionCount += value.length;
      } else if (kind === 'frame') {
        entry.frameCount += 1;
        entry.frameBytes += size;
      } else if (kind === 'notes' && value && entry.languages[language]) {
        const stats = entry.languages[language];
        const topics = Array.isArray(value.topics) ? value.topics : [];
        if (topics.length) stats.sections += 1;
        stats.topics += topics.length;
        for (const topic of topics) {
          const terms = Array.isArray(topic.terms) ? topic.terms : [];
          stats.terms += terms.length;
          const pointsText = (Array.isArray(topic.points) ? topic.points : []).map(point => point.text).join(' ');
          const diagramText = (Array.isArray(topic.diagram?.steps) ? topic.diagram.steps : [])
            .map(step => step.label + ' ' + step.detail).join(' ');
          entry.searchItems.push({
            language,
            start: topic.caption?.start ?? value.first ?? 0,
            heading: topic.heading || '',
            explanation: topic.explanation || '',
            text: [topic.heading, topic.takeaway, topic.explanation, pointsText, topic.code?.snippet, topic.example, diagramText]
              .filter(Boolean).join(' '),
            terms,
          });
        }
      } else if (kind === 'practice' && value?.questions?.length && entry.languages[language]) {
        const activity = part.split(':')[2];
        if (activity === 'quiz') {
          entry.languages[language].quiz = true;
          if (value.graded && Array.isArray(value.answers)) {
            entry.languages[language].quizMisses = value.questions
              .filter((question, index) => value.answers[index] !== question.correctIndex).length;
          }
        }
        if (activity === 'interview') entry.languages[language].interview = true;
      } else if (kind === 'revision' && value && entry.languages[language]) {
        const weak = Object.values(value.weakTopics ?? {})
          .filter(item => item && !item.resolved && ((item.quizMisses ?? 0) + (item.reviewMisses ?? 0)) > 0);
        entry.languages[language].weakCount = weak.length;
      }
      cursor.continue();
    };
    tx.oncomplete = () => resolve([...lectures.values()]);
  });
}

function deleteMatchingRecords(videoId, predicate) {
  return transact('lectures', 'readwrite', store => {
    const cursor = store.index('video').openKeyCursor(IDBKeyRange.only(videoId));
    cursor.onsuccess = () => {
      if (!cursor.result) return;
      const key = cursor.result.primaryKey;
      if (!predicate || predicate(key[1])) store.delete(key);
      cursor.result.continue();
    };
  });
}

export function deleteLecture(videoId) {
  return deleteMatchingRecords(videoId);
}

export function deleteLectureFrames(videoId) {
  return deleteMatchingRecords(videoId, part => typeof part === 'string' && part.startsWith('frame:'));
}

export function deleteLectureNotes(videoId, language = null) {
  return deleteMatchingRecords(videoId, part => {
    if (typeof part !== 'string') return false;
    if (language) {
      return part.startsWith('notes:' + language + ':') || part.startsWith('edits:' + language + ':');
    }
    return part.startsWith('notes:') || part.startsWith('edits:') || part.startsWith('frame:') || part.startsWith('cleared:');
  });
}

export function deleteSectionRecords(videoId, language, sectionId, frameIds = []) {
  const editKey = 'edits:' + language + ':' + sectionId;
  const frameSet = new Set(frameIds.map(id => 'frame:' + id));
  return deleteMatchingRecords(videoId, part => part === editKey || frameSet.has(part));
}

export async function storageEstimate() {
  try {
    return await navigator.storage?.estimate?.() ?? {};
  } catch {
    return {};
  }
}
