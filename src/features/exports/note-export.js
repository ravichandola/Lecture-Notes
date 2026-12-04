import {preparePrint} from '../../platform/storage/history.js';
import {filterExportEntries, markdownNotes} from './notes-export.js';
import {buildNotionZipBlob} from './export-packages.js';
import {buildAnkiCards, exportAnkiTsv} from '../study/revision.js';
import {downloadFile} from '../../platform/download.ts';

export async function exportLectureNotes(request, chapterOnly, options = {}) {
  const {lecture, language, chapter, format, quizResult, interviewResult, revision} = request;
  const rawEntries = (chapterOnly ? request.current : request.all).map(entry => ({
    ...entry,
    state: entry.state === 'pending' ? (entry.topics?.length ? 'ready' : 'waiting') : entry.state,
    frames: entry.frames.map(({start, image}) => ({start, image})),
  }));
  const entries = filterExportEntries(rawEntries, options);
  if (!entries.length) {
    return 'No notes matched your export filter.';
  }
  const suffix = chapterOnly ? '-chapter-' + Math.floor(chapter.start) : '';
  const filename = 'lecture-notes-' + lecture.id.replace(/[^\w-]/g, '') + '-' + language + suffix;
  if (format === 'md') {
    downloadFile(markdownNotes(lecture, entries), 'text/markdown;charset=utf-8', 'md', filename);
  } else if (format === 'notion') {
    const zipBlob = buildNotionZipBlob(lecture, entries, filename);
    downloadFile(zipBlob, 'application/zip', 'zip', filename + '-notion');
  } else if (format === 'anki') {
    const inChapter = start => !chapterOnly || !chapter || (start >= chapter.start && start < (chapter.end ?? Infinity));
    let scopedQuiz = quizResult;
    if (quizResult?.questions && chapterOnly && chapter) {
      const paired = quizResult.questions.map((question, index) => ({question, answer: quizResult.answers?.[index]}))
        .filter(item => inChapter(item.question.start ?? 0));
      scopedQuiz = {
        ...quizResult,
        questions: paired.map(item => item.question),
        answers: paired.map(item => item.answer),
      };
    }
    const scopedInterview = interviewResult?.questions && chapterOnly && chapter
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
    downloadFile(exportAnkiTsv(cards, lecture.title), 'text/tab-separated-values;charset=utf-8', 'tsv', filename + '-anki');
  } else if (format === 'html') {
    const {readExportStyles, renderHtmlExport} = await import('./html-export.jsx');
    const css = await readExportStyles();
    downloadFile(renderHtmlExport(lecture, entries, css), 'text/html;charset=utf-8', 'html', filename);
  } else {
    const job = await preparePrint({lecture, entries, filename});
    await chrome.tabs.create({url: chrome.runtime.getURL('pdf-preview.html') + '?job=' + job});
  }
  return '';
}
