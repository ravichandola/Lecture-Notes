import {captionPassages, timestamp, videoLink} from '../../domain/transcript.js';

export function chapterGroups(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const id = entry.chapter?.start;
    if (!groups.has(id)) groups.set(id, {chapter: entry.chapter, entries: []});
    groups.get(id).entries.push(entry);
  }
  return groups.values();
}

export function filterExportEntries(entries, {includeUserNotes = true, includeScreenshots = true, excludeBad = false} = {}) {
  return (entries ?? []).flatMap(entry => {
    const ratings = entry.edits?.ratings ?? {};
    const userLines = includeUserNotes ? (entry.edits?.userLines ?? []) : [];
    const frames = includeScreenshots ? (entry.frames ?? []) : [];
    const keptTopics = [];
    const indexMap = new Map();
    (entry.topics ?? []).forEach((topic, index) => {
      if (excludeBad && ratings[String(index)]?.rating === 'bad') return;
      indexMap.set(index, keptTopics.length);
      keptTopics.push(topic);
    });
    const mappedLines = userLines.map(line => {
      const target = Number.isInteger(line.afterTopic) ? line.afterTopic : -1;
      if (excludeBad && target >= 0 && ratings[String(target)]?.rating === 'bad') {
        return includeUserNotes ? {...line, afterTopic: Math.max(-1, keptTopics.length - 1)} : null;
      }
      return {...line, afterTopic: indexMap.has(target) ? indexMap.get(target) : target};
    }).filter(Boolean);

    const hasContent = keptTopics.length > 0 || mappedLines.length > 0 || entry.state === 'captions' || frames.length > 0;
    if (!hasContent) return [];
    return [{
      ...entry,
      topics: keptTopics,
      frames,
      edits: {...(entry.edits ?? {}), userLines: mappedLines},
    }];
  });
}

export function markdownNotes(lecture, entries, options = {}) {
  const imagePaths = options.imagePaths;
  const escape = text => text.replace(/[\[\]<>#]/g, '\\$&');
  const ref = start => '[' + timestamp(start) + '](' + videoLink(lecture.id, start) + ')';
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
        lines.push(topicHeading + escape(topic.heading), '', escape(topic.explanation) + ' ' + ref(topic.caption.start), '');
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
            lines.push((flow ? (index + 1) + '. ' : '- ') + '**' + escape(step.label) + '** ' +
              escape(step.detail) + ' ' + ref(step.evidence.start));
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
          lines.push('![Screenshot at ' + timestamp(frame.start) + '](' + rel + ')', '',
            '*Jump to ' + ref(frame.start) + '*', '');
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
