/**
 * Exam packs: a ready syllabus for one exam, imported from a JSON file. Importing creates a playlist (the
 * syllabus, in order) and an exam from it. Pure: no chrome.*, no DOM, no IndexedDB.
 * See docs/plans/exam-mode-and-revision-planner.md §7.
 *
 * ```json
 * {"format": "notestream-exam-pack", "version": 1, "title": "GATE CSE · Operating Systems",
 *  "lectures": [{"videoId": "…", "title": "…", "duration": 2710, "weight": 3}],
 *  "suggestedDailyMinutes": 120}
 * ```
 *
 * Packs only reference public YouTube videos by id (or watch URL). `weight` and `notes` are accepted and
 * ignored for now: weight is reserved for extra revision rounds, notes need the backend.
 */
import {MAX_SYLLABUS} from './exam-plan.ts';
import {isYouTubeVideoId, youtubeThumbnail} from './playlist.ts';
import type {Playlist, PlaylistEntry} from './playlist.ts';
import {asList, asRecord} from './validation.ts';

export const EXAM_PACK_FORMAT = 'notestream-exam-pack';
export const EXAM_PACK_VERSION = 1;
/** Larger files are refused before parsing; 500 lectures fit in well under 1 MB. */
export const MAX_PACK_BYTES = 1024 * 1024;

export interface ExamPackLecture {
  videoId: string;
  title: string;
  /** Seconds, 0 when unknown. */
  duration: number;
  channel?: string;
}

export interface ExamPack {
  title: string;
  lectures: ExamPackLecture[];
  /** Study minutes per day the pack's author suggests, when given and sensible (15 min – 16 h). */
  suggestedDailyMinutes?: number;
}

export type ExamPackResult =
  | {ok: true; pack: ExamPack; /** Lectures dropped: not a YouTube video, or listed twice. */ skipped: number}
  | {ok: false; error: string};

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** A YouTube video id, or the id from a watch / youtu.be / shorts / embed URL. */
export function packVideoId(value: unknown): string | undefined {
  const raw = text(value);
  if (isYouTubeVideoId(raw)) return raw;
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : 'https://' + raw);
    const host = url.hostname.replace(/^(www|m|music)\./, '');
    const id =
      host === 'youtu.be'
        ? url.pathname.slice(1)
        : host === 'youtube.com'
          ? (url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1] ?? '')
          : '';
    return isYouTubeVideoId(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

/** Reads a pack from a file's text, or from already-parsed JSON. Every problem comes back as a sentence to show. */
export function parseExamPack(input: unknown): ExamPackResult {
  let value = input;
  if (typeof input === 'string') {
    if (input.length > MAX_PACK_BYTES) return {ok: false, error: 'This file is too large to be an exam pack.'};
    try {
      value = JSON.parse(input.replace(/^\uFEFF/, ''));
    } catch {
      return {ok: false, error: 'This file is not valid JSON.'};
    }
  }
  const raw = asRecord(value);
  if (!raw || raw.format !== EXAM_PACK_FORMAT) return {ok: false, error: 'This file is not a NoteStream exam pack.'};
  const version = raw.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1)
    return {ok: false, error: 'This exam pack has no valid version.'};
  if (version > EXAM_PACK_VERSION)
    return {
      ok: false,
      error: 'This exam pack needs a newer version of NoteStream. Update the extension and try again.',
    };

  const list = asList(raw.lectures);
  if (list.length > MAX_SYLLABUS)
    return {ok: false, error: `An exam pack can have at most ${MAX_SYLLABUS} lectures; this one has ${list.length}.`};
  const seen = new Set<string>();
  const lectures: ExamPackLecture[] = [];
  for (const item of list) {
    const record = asRecord(item);
    const videoId = packVideoId(record?.videoId ?? record?.url);
    if (!record || !videoId || seen.has(videoId)) continue;
    seen.add(videoId);
    const duration =
      typeof record.duration === 'number' && Number.isFinite(record.duration)
        ? Math.max(0, Math.round(record.duration))
        : 0;
    const channel = text(record.channel).slice(0, 200);
    lectures.push({
      videoId,
      title: text(record.title).slice(0, 300) || videoId,
      duration,
      ...(channel ? {channel} : {}),
    });
  }
  if (!lectures.length) return {ok: false, error: 'This exam pack has no YouTube lectures.'};

  const minutes = raw.suggestedDailyMinutes;
  const suggested =
    typeof minutes === 'number' && Number.isFinite(minutes) && minutes >= 15 && minutes <= 16 * 60
      ? Math.round(minutes)
      : undefined;
  return {
    ok: true,
    pack: {
      title: text(raw.title).slice(0, 120) || 'Exam pack',
      lectures,
      ...(suggested ? {suggestedDailyMinutes: suggested} : {}),
    },
    skipped: list.length - lectures.length,
  };
}

/** Playlist entries for the pack's syllabus, in pack order. */
export function packEntries(pack: ExamPack): Omit<PlaylistEntry, 'addedAt'>[] {
  return pack.lectures.map(lecture => ({
    videoId: lecture.videoId,
    title: lecture.title,
    duration: lecture.duration,
    thumbnail: youtubeThumbnail(lecture.videoId),
    ...(lecture.channel ? {channel: lecture.channel} : {}),
  }));
}

/** A playlist this pack was already imported as: same title and the same lectures in the same order. */
export function findPackPlaylist(pack: ExamPack, playlists: readonly Playlist[]): Playlist | undefined {
  const ids = pack.lectures.map(lecture => lecture.videoId).join('\n');
  return playlists.find(
    playlist => playlist.title === pack.title && playlist.items.map(item => item.videoId).join('\n') === ids,
  );
}
