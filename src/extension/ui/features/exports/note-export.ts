import {hasProductAccess} from '../../../backend/platform/cloud/workspace.ts';
import {preparePrint} from '../../../backend/database/history.ts';
import {filterExportEntries, markdownNotes} from './notes-export.ts';
import {buildNotionZipBlob} from './export-packages.ts';
import {buildAnkiCards, exportAnkiTsv} from '../../../backend/study/revision.ts';
import {extensionApi} from '../../../backend/platform/extension-api.ts';
import {downloadFile} from '../../../backend/platform/download.ts';
import type {ExportFilters} from './notes-export.ts';
import type {
  Chapter,
  InterviewQuestion,
  Lecture,
  NoteSection,
  QuizResult,
  Revision,
} from '../../../backend/domain/lecture.ts';

export interface ExportRequest {
  lecture: Lecture;
  language: string;
  chapter?: Chapter;
  format: 'md' | 'notion' | 'anki' | 'html' | 'pdf';
  quizResult?: QuizResult;
  interviewResult?: {questions: InterviewQuestion[]};
  revision?: Revision;
  current: readonly NoteSection[];
  all: readonly NoteSection[];
}

export interface ExportOptions extends ExportFilters {
  quizStyle?: 'basic' | 'cloze';
}

export async function exportLectureNotes(request: ExportRequest, chapterOnly: boolean, options: ExportOptions = {}) {
  if (!hasProductAccess('exports') || (request.format === 'notion' && !hasProductAccess('export-packages'))) return;
  if (!hasProductAccess('screenshots')) options = {...options, includeScreenshots: false};
  const {lecture, language, chapter, format, quizResult, interviewResult, revision} = request;
  if (chapterOnly && !chapter) return 'No chapter selected for export.';
  const rawEntries: NoteSection[] = (chapterOnly ? request.current : request.all).map(entry => ({
    ...entry,
    state: entry.state === 'pending' ? (entry.topics?.length ? 'ready' : 'waiting') : entry.state,
    frames: entry.frames.map(({start, image}) => ({start, image})),
  }));
  const entries = filterExportEntries(rawEntries, options);
  if (!entries.length) {
    return 'No notes matched your export filter.';
  }
  const suffix = chapterOnly && chapter ? '-chapter-' + Math.floor(chapter.start) : '';
  const filename = 'notestream-' + lecture.id.replace(/[^\w-]/g, '') + '-' + language + suffix;
  if (format === 'md') {
    downloadFile(markdownNotes(lecture, entries), 'text/markdown;charset=utf-8', 'md', filename);
  } else if (format === 'notion') {
    const zipBlob = buildNotionZipBlob(lecture, entries, filename);
    downloadFile(zipBlob, 'application/zip', 'zip', filename + '-notion');
  } else if (format === 'anki') {
    const inChapter = (start: number) =>
      !chapterOnly || !chapter || (start >= chapter.start && start < (chapter.end ?? Infinity));
    let scopedQuiz = quizResult;
    if (quizResult?.questions && chapterOnly && chapter) {
      const paired = quizResult.questions
        .map((question, index) => ({question, answer: quizResult.answers?.[index]}))
        .filter(item => inChapter(item.question.start ?? 0));
      scopedQuiz = {
        ...quizResult,
        questions: paired.map(item => item.question),
        answers: paired.map(item => item.answer),
      };
    }
    const scopedInterview =
      interviewResult?.questions && chapterOnly && chapter
        ? {...interviewResult, questions: interviewResult.questions.filter(item => inChapter(item.start ?? 0))}
        : interviewResult;
    const cards = buildAnkiCards({
      videoId: lecture.id,
      lectureTitle: lecture.title,
      entries,
      quizResult: scopedQuiz,
      interviewResult: scopedInterview,
      revision,
      language,
      quizStyle: options.quizStyle || 'basic',
    });
    if (!cards.length) {
      return 'No terms or practice cards available to export for this selection.';
    }
    downloadFile(
      exportAnkiTsv(cards, lecture.title),
      'text/tab-separated-values;charset=utf-8',
      'tsv',
      filename + '-anki',
    );
  } else if (format === 'html') {
    const {readExportStyles, renderHtmlExport} = await import('./html-export.tsx');
    const css = await readExportStyles();
    downloadFile(renderHtmlExport(lecture, entries, css), 'text/html;charset=utf-8', 'html', filename);
  } else {
    const job = await preparePrint({lecture, entries, filename});
    const api = extensionApi();
    if (!api?.tabs?.create || !api.runtime?.getURL) throw new Error('Open the PDF preview in the Chrome extension.');
    await api.tabs.create({url: api.runtime.getURL('extension/pages/pdf-preview.html') + '?job=' + job});
  }
  return '';
}
