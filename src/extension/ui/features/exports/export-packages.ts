import {filterExportEntries, markdownNotes} from './notes-export.ts';
import {buildLectureNotes} from '../../../backend/study/library-data.ts';
import {buildAnkiCards, exportAnkiTsv} from '../../../backend/study/revision.ts';
import {ZipWriter, dataUrlToBytes, sanitizeSlug} from './zip.ts';
import type {ExportFilters} from './notes-export.ts';
import type {Language} from '../../../backend/domain/languages.ts';
import type {Lecture, NoteSection} from '../../../backend/domain/lecture.ts';
import type {HistoryRecord, LectureSummary} from '../../../backend/database/history.ts';
import type {AnkiCard} from '../../../backend/study/revision.ts';
import {readScreenshot} from '../../../backend/database/record-values.ts';

interface LibraryExport {
  lectures: readonly Pick<LectureSummary, 'videoId' | 'title'>[];
  languages: Iterable<Language>;
  options?: ExportFilters & {quizStyle?: 'basic' | 'cloze'; includeAnki?: boolean};
  version?: string;
  readLectureRecords: (id: string) => Promise<HistoryRecord[]>;
  onProgress?: (progress: {current: number; total: number; title: string}) => void;
  signal?: AbortSignal;
}

export function buildNotionZipBlob(lecture: Lecture, entries: readonly NoteSection[], markdownName = 'notes') {
  const zip = new ZipWriter();
  const imagePaths = new Map<number, string>();
  const seenFiles = new Set<string>();

  for (const entry of entries) {
    for (const frame of entry.frames ?? []) {
      const parsed = dataUrlToBytes(frame.image);
      if (!parsed) continue;
      const base = 'images/frame-' + Math.floor(frame.start);
      let path = base + '.' + parsed.ext;
      let suffix = 1;
      while (seenFiles.has(path) && !imagePaths.has(frame.start)) {
        path = base + '-' + suffix++ + '.' + parsed.ext;
      }
      if (!imagePaths.has(frame.start)) {
        seenFiles.add(path);
        imagePaths.set(frame.start, path);
        zip.addFile(path, parsed.bytes);
      }
    }
  }

  const md = markdownNotes(lecture, entries, {imagePaths});
  zip.addFile(markdownName + '.md', md);
  return zip.finish();
}

export async function buildLibraryZipBlob({
  lectures,
  languages,
  options = {},
  version = '2.0.2',
  readLectureRecords,
  onProgress,
  signal,
}: LibraryExport) {
  const {
    includeScreenshots = true,
    includeUserNotes = true,
    excludeBad = false,
    quizStyle = 'basic',
    includeAnki = true,
  } = options;

  const zip = new ZipWriter();
  const manifestLectures = [];
  const total = lectures.length;

  for (let i = 0; i < total; i++) {
    if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
    const summary = lectures[i];
    onProgress?.({current: i + 1, total, title: summary.title || summary.videoId});

    const records = await readLectureRecords(summary.videoId);
    if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');

    const folderName =
      summary.videoId.replace(/[^\w-]/g, '') + '-' + sanitizeSlug(summary.title || summary.videoId, 40);
    const folderPrefix = 'library/' + folderName + '/';
    const imagePaths = new Map<number, string>();
    let exportedAnyLanguage = false;
    const lectureLanguages: Language[] = [];
    const lectureCards: AnkiCard[] = [];

    // Extract screenshots once per lecture folder
    if (includeScreenshots) {
      const seenImages = new Set<string>();
      for (const {part, value} of records) {
        if (!part.startsWith('frame:')) continue;
        const frame = readScreenshot(value);
        if (!frame) continue;
        const parsed = dataUrlToBytes(frame.image);
        if (!parsed) continue;
        const base = 'images/frame-' + Math.floor(frame.start);
        let relPath = base + '.' + parsed.ext;
        let idx = 1;
        while (seenImages.has(relPath)) relPath = base + '-' + idx++ + '.' + parsed.ext;
        seenImages.add(relPath);
        imagePaths.set(frame.start, relPath);
        zip.addFile(folderPrefix + relPath, parsed.bytes);
      }
    }

    for (const lang of languages) {
      const built = buildLectureNotes(summary.videoId, records, lang);
      const hasContentForLang =
        built.counts[lang] > 0 ||
        built.entries.some(
          entry => entry.language === lang && (entry.edits?.userLines?.length || entry.state === 'captions'),
        ) ||
        built.quizResult?.questions?.length ||
        built.interviewResult?.questions?.length;

      if (!hasContentForLang) continue;

      const filtered = filterExportEntries(built.entries, {
        includeUserNotes,
        includeScreenshots,
        excludeBad,
      });

      if (filtered.length) {
        const md = markdownNotes(built.lecture, filtered, {imagePaths});
        zip.addFile(folderPrefix + 'notes-' + lang + '.md', md);
        exportedAnyLanguage = true;
        lectureLanguages.push(lang);
      }

      if (includeAnki) {
        const cards = buildAnkiCards({
          videoId: summary.videoId,
          lectureTitle: built.lecture.title,
          entries: filtered,
          quizResult: built.quizResult,
          interviewResult: built.interviewResult,
          revision: built.revision,
          language: lang,
          quizStyle,
        });
        lectureCards.push(...cards);
      }
    }

    if (includeAnki && lectureCards.length) {
      zip.addFile(folderPrefix + 'cards-anki.tsv', exportAnkiTsv(lectureCards, summary.title || summary.videoId));
    }

    if (exportedAnyLanguage || lectureCards.length || imagePaths.size) {
      manifestLectures.push({
        videoId: summary.videoId,
        title: summary.title || summary.videoId,
        folder: folderName,
        languages: lectureLanguages,
        screenshots: imagePaths.size,
        ankiCards: lectureCards.length,
      });
    }

    // Yield between lectures so UI remains responsive on 50+ lectures
    await new Promise(resolve => setTimeout(resolve, 0));
  }

  zip.addFile(
    'library/manifest.json',
    JSON.stringify(
      {
        version,
        exportedAt: new Date().toISOString(),
        lectureCount: manifestLectures.length,
        lectures: manifestLectures,
      },
      null,
      2,
    ),
  );

  return {blob: zip.finish(), count: manifestLectures.length};
}
