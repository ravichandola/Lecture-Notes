import {captionPassages, timestamp, videoLink} from '../../../backend/domain/transcript.ts';
import type {Chapter, Lecture, NoteSection, NoteTopic} from '../../../backend/domain/lecture.ts';

export interface ExportFilters {
  includeUserNotes?: boolean;
  includeScreenshots?: boolean;
  excludeBad?: boolean;
}

export function chapterGroups(entries: readonly NoteSection[]) {
  const groups = new Map<number | undefined, {chapter?: Chapter; entries: NoteSection[]}>();
  for (const entry of entries) {
    const id = entry.chapter?.start;
    const group = groups.get(id);
    if (group) group.entries.push(entry);
    else groups.set(id, {chapter: entry.chapter, entries: [entry]});
  }
  return groups.values();
}

export function filterExportEntries(
  entries: readonly NoteSection[] | undefined,
  {includeUserNotes = true, includeScreenshots = true, excludeBad = false}: ExportFilters = {},
): NoteSection[] {
  return (entries ?? []).flatMap(entry => {
    const ratings = entry.edits?.ratings ?? {};
    const userLines = includeUserNotes ? (entry.edits?.userLines ?? []) : [];
    const frames = includeScreenshots ? (entry.frames ?? []) : [];
    const keptTopics: NoteTopic[] = [];
    const indexMap = new Map<number, number>();
    (entry.topics ?? []).forEach((topic, index) => {
      if (excludeBad && ratings[String(index)]?.rating === 'bad') return;
      indexMap.set(index, keptTopics.length);
      keptTopics.push(topic);
    });
    const mappedLines = userLines.map(line => {
      const target = line.afterTopic !== undefined && Number.isInteger(line.afterTopic) ? line.afterTopic : -1;
      if (excludeBad && target >= 0 && ratings[String(target)]?.rating === 'bad') {
        return {...line, afterTopic: Math.max(-1, keptTopics.length - 1)};
      }
      return {...line, afterTopic: indexMap.get(target) ?? target};
    });

    const hasContent =
      keptTopics.length > 0 || mappedLines.length > 0 || entry.state === 'captions' || frames.length > 0;
    if (!hasContent) return [];
    return [
      {
        ...entry,
        topics: keptTopics,
        frames,
        edits: {...(entry.edits ?? {}), userLines: mappedLines},
      },
    ];
  });
}

export function markdownNotes(
  lecture: Lecture,
  entries: readonly NoteSection[],
  options: {imagePaths?: ReadonlyMap<number, string>} = {},
) {
  const imagePaths = options.imagePaths;
  const escape = (text: string) => text.replace(/[[\]<>#]/g, '\\$&');
  const ref = (start: number) => '[' + timestamp(start) + '](' + videoLink(lecture.id, start) + ')';
  const lines = ['# ' + escape(lecture.title), '', videoLink(lecture.id, 0), ''];
  for (const group of chapterGroups(entries)) {
    const chapter = group.chapter;
    if (chapter) lines.push('## ' + escape(chapter.title) + ' ' + ref(chapter.start), '');
    const rangeHeading = chapter ? '### ' : '## ';
    const topicHeading = chapter ? '#### ' : '### ';
    for (const entry of group.entries) {
      const {start, end, topics, rows, frames, edits} = entry;
      const userLines = edits?.userLines ?? [];
      lines.push(rangeHeading + ref(start) + (Math.floor(start) === Math.floor(end) ? '' : ' – ' + timestamp(end)), '');
      for (const line of userLines.filter(item => (item.afterTopic ?? -1) < 0)) {
        lines.push('> **My note:** ' + escape(line.text), '');
      }
      for (const [topicIndex, topic] of (topics ?? []).entries()) {
        lines.push(
          topicHeading + escape(topic.heading),
          '',
          escape(topic.explanation) + ' ' + ref(topic.caption.start),
          '',
        );
        if (topic.takeaway) lines.push('> **Key takeaway:** ' + escape(topic.takeaway), '');
        for (const point of topic.points) lines.push('- ' + escape(point.text) + ' ' + ref(point.evidence.start));
        if (topic.code?.snippet) {
          lines.push('', '```', topic.code.snippet, '```');
        }
        for (const {term, meaning} of topic.terms ?? []) lines.push('- **' + escape(term) + '** — ' + escape(meaning));
        if (topic.example) lines.push('', '**Example:** ' + escape(topic.example));
        if (topic.diagram) {
          const flow = topic.diagram.kind === 'flow';
          lines.push('', flow ? '**Process diagram**' : '**Comparison diagram**');
          for (const [index, step] of topic.diagram.steps.entries()) {
            lines.push(
              (flow ? index + 1 + '. ' : '- ') +
                '**' +
                escape(step.label) +
                '** ' +
                escape(step.detail) +
                ' ' +
                ref(step.evidence.start),
            );
          }
        }
        lines.push('');
        for (const line of userLines.filter(item => item.afterTopic === topicIndex)) {
          lines.push('> **My note:** ' + escape(line.text), '');
        }
      }
      const maxTopic = (topics?.length ?? 0) - 1;
      for (const line of userLines.filter(item => (item.afterTopic ?? -1) > maxTopic)) {
        lines.push('> **My note:** ' + escape(line.text), '');
      }
      for (const frame of frames) {
        const rel = imagePaths?.get(frame.start);
        if (rel) {
          lines.push(
            '![Screenshot at ' + timestamp(frame.start) + '](' + rel + ')',
            '',
            '*Jump to ' + ref(frame.start) + '*',
            '',
          );
        } else {
          lines.push('Lecture screenshot reference ' + ref(frame.start), '');
        }
      }
      if (entry.state === 'captions') {
        for (const point of captionPassages(rows)) lines.push('- ' + ref(point.start) + ' ' + escape(point.text));
        lines.push('');
      }
    }
  }
  return lines.join('\n');
}
