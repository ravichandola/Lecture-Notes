import {captionHighlights, timestamp, videoLink} from './transcript.js';

export function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function reference(row, link) {
  const anchor = link(row.start);
  anchor.title = row.text;
  return anchor;
}

function captionList(rows, link) {
  const list = element('ul', '', 'captions');
  for (const row of rows) {
    const li = element('li');
    li.append(reference(row, link), ' ' + row.text);
    list.append(li);
  }
  return list;
}

function topicCard(topic, link) {
  const article = element('article', '', 'topic');
  article.append(element('h3', topic.heading));
  const explanation = element('p', topic.explanation, 'explanation');
  explanation.append(' ', reference(topic.caption, link));
  article.append(explanation);
  if (topic.points.length) {
    const list = element('ul', '', 'points');
    for (const point of topic.points) {
      const li = element('li', point.text);
      li.append(' ', reference(point.evidence, link));
      list.append(li);
    }
    article.append(list);
  }
  if (topic.example) {
    const example = element('div', '', 'example');
    example.append(element('strong', 'Samajhne ke liye example'), element('p', topic.example));
    article.append(example);
  }
  if (topic.diagram) {
    const figure = element('figure', '', 'diagram ' + topic.diagram.kind);
    const labels = element('ol', '', 'diagram-labels');
    for (const [index, label] of topic.diagram.labels.entries()) {
      const item = element('li');
      if (index && topic.diagram.kind === 'flow') {
        const arrow = element('span', '↓', 'diagram-arrow');
        arrow.setAttribute('aria-hidden', 'true');
        item.append(arrow);
      }
      item.append(element('span', label, 'diagram-node'));
      labels.append(item);
    }
    const caption = element('figcaption', topic.diagram.kind === 'flow' ? 'Process ' : 'Comparison ');
    caption.append(reference(topic.diagram.evidence, link));
    figure.append(caption, labels);
    article.append(figure);
  }
  return article;
}

export function sectionCard(entry, link) {
  const {start, end, rows, state, topics, frame} = entry;
  const section = element('section', '', 'note-section');
  const header = element('div', '', 'section-time');
  header.append(link(start), ' – ' + timestamp(end));
  section.append(header);

  if (topics?.length) {
    for (const topic of topics) section.append(topicCard(topic, link));
  } else if (rows.length && state === 'captions') {
    section.append(element('h3', 'Caption highlights'), captionList(captionHighlights(rows), link));
  } else if (rows.length && state !== 'skipped') {
    const message = state === 'failed' ? 'AI notes paused. Captions available below.' :
      state === 'pending' ? 'Hinglish notes ban rahe hain…' : 'Is hissa ke notes playback ke saath aayenge.';
    section.append(element('p', message, 'pending'));
  }
  if (frame) {
    const figure = element('figure', '', 'frame');
    const image = element('img');
    image.alt = 'Lecture video frame at ' + timestamp(frame.start);
    image.src = frame.image;
    image.loading = 'lazy';
    const caption = element('figcaption', 'Lecture screenshot ');
    caption.append(link(frame.start));
    figure.append(image, caption);
    section.append(figure);
  }
  if (rows.length && state !== 'captions') {
    const details = element('details', '', 'evidence');
    const cited = topics?.flatMap(topic => [topic.caption, ...topic.points.map(point => point.evidence), topic.diagram?.evidence]).filter(Boolean);
    const passages = cited?.length ? [...new Set(cited)].sort((a, b) => a.start - b.start) : captionHighlights(rows);
    details.append(element('summary', 'Caption references'), captionList(passages, link));
    section.append(details);
  }
  return section;
}

export function markdownNotes(lecture, entries) {
  const escape = text => text.replace(/[\\`*_{}\[\]<>#!~]/g, '\\$&');
  const ref = start => '[' + timestamp(start) + '](' + videoLink(lecture.id, start) + ')';
  const lines = ['# ' + escape(lecture.title), '', videoLink(lecture.id, 0), ''];
  for (const entry of entries) {
    const {start, end, topics, rows, frame} = entry;
    if (!topics?.length && entry.state === 'skipped' && !frame) continue;
    lines.push('## ' + ref(start) + ' – ' + timestamp(end), '');
    for (const topic of topics ?? []) {
      lines.push('### ' + escape(topic.heading), '', escape(topic.explanation) + ' ' + ref(topic.caption.start), '');
      for (const point of topic.points) lines.push('- ' + escape(point.text) + ' ' + ref(point.evidence.start));
      if (topic.example) lines.push('', '**Example** ' + escape(topic.example));
      if (topic.diagram) {
        const divider = topic.diagram.kind === 'flow' ? ' → ' : ' | ';
        lines.push('', '**Diagram** ' + topic.diagram.labels.map(escape).join(divider) + ' ' + ref(topic.diagram.evidence.start));
      }
      lines.push('');
    }
    if (frame) lines.push('Lecture screenshot reference ' + ref(frame.start), '');
    if (!topics?.length && entry.state !== 'skipped') {
      for (const point of captionHighlights(rows)) lines.push('- ' + ref(point.start) + ' ' + escape(point.text));
      lines.push('');
    }
  }
  return lines.join('\n');
}
