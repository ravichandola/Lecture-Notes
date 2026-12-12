import type {Chapter, NoteEdits, NoteTopic, Screenshot, Term} from '../domain/lecture.ts';
import type {CaptionRow} from '../domain/timeline.ts';
import {asList, asRecord} from '../domain/validation.ts';

export function readCaption(value: unknown): CaptionRow | undefined {
  const row = asRecord(value);
  if (typeof row?.start !== 'number' || !Number.isFinite(row.start)) return undefined;
  return {start: row.start, text: typeof row.text === 'string' ? row.text : ''};
}

export function readChapters(value: unknown): Chapter[] {
  return asList(value).filter((item): item is Chapter => {
    const chapter = asRecord(item);
    return (
      typeof chapter?.start === 'number' &&
      Number.isFinite(chapter.start) &&
      typeof chapter.title === 'string' &&
      (chapter.end === undefined || typeof chapter.end === 'number')
    );
  });
}

export function readScreenshot(value: unknown): Screenshot | undefined {
  const frame = asRecord(value);
  if (typeof frame?.start !== 'number' || !Number.isFinite(frame.start) || typeof frame.image !== 'string')
    return undefined;
  return typeof frame.explanation === 'string' && frame.explanation.trim()
    ? {start: frame.start, image: frame.image, explanation: frame.explanation}
    : {start: frame.start, image: frame.image};
}

function isTerm(value: unknown): value is Term {
  const item = asRecord(value);
  return typeof item?.term === 'string' && typeof item.meaning === 'string';
}

function optionalText(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function readStoredTopic(value: unknown, fallbackStart: number): NoteTopic | undefined {
  const topic = asRecord(value);
  if (typeof topic?.heading !== 'string') return undefined;
  const caption = readCaption(topic.caption) ?? {start: fallbackStart, text: ''};
  const points = asList(topic.points).flatMap(raw => {
    const point = asRecord(raw);
    return typeof point?.text === 'string'
      ? [{text: point.text, evidence: readCaption(point.evidence) ?? caption}]
      : [];
  });
  const code = asRecord(topic.code);
  const diagram = asRecord(topic.diagram);
  const steps = asList(diagram?.steps).flatMap(raw => {
    const step = asRecord(raw);
    if (typeof step?.label !== 'string' || typeof step.detail !== 'string') return [];
    return [{label: step.label, detail: step.detail, evidence: readCaption(step.evidence) ?? caption}];
  });
  const kind = diagram?.kind;
  return {
    heading: topic.heading,
    explanation: optionalText(topic.explanation) ?? '',
    caption,
    points,
    terms: asList(topic.terms).filter(isTerm),
    takeaway: optionalText(topic.takeaway),
    code:
      typeof code?.snippet === 'string'
        ? {snippet: code.snippet, label: optionalText(code.label) ?? 'Snippet'}
        : undefined,
    example: optionalText(topic.example),
    diagram: steps.length && (kind === 'flow' || kind === 'comparison') ? {kind, steps} : undefined,
  };
}

export function readStoredEdits(value: unknown): NoteEdits {
  const edits = asRecord(value);
  const userLines = asList(edits?.userLines).flatMap(item => {
    const line = asRecord(item);
    if (typeof line?.id !== 'string' || typeof line.text !== 'string') return [];
    return [
      {
        id: line.id,
        text: line.text,
        afterTopic: typeof line.afterTopic === 'number' ? line.afterTopic : undefined,
        createdAt: typeof line.createdAt === 'number' ? line.createdAt : undefined,
      },
    ];
  });
  const ratings: NonNullable<NoteEdits['ratings']> = {};
  for (const [index, value] of Object.entries(asRecord(edits?.ratings) ?? {})) {
    const rating = asRecord(value);
    if (rating?.rating === 'good' || rating?.rating === 'bad') {
      ratings[index] = {rating: rating.rating, reason: optionalText(rating.reason)};
    }
  }
  return {userLines, ratings, locked: Boolean(edits?.locked)};
}

export function readStoredSummary(value: unknown, sectionStart: number) {
  const summary = asRecord(value);
  if (!Array.isArray(summary?.topics) || !Number.isFinite(sectionStart)) return undefined;
  const first = typeof summary.first === 'number' && Number.isFinite(summary.first) ? summary.first : sectionStart;
  const last = typeof summary.last === 'number' && Number.isFinite(summary.last) ? summary.last : first;
  const topics = asList(summary.topics)
    .map(topic => readStoredTopic(topic, first))
    .filter(topic => topic !== undefined);
  return {first, last, topics, signature: optionalText(summary.signature)};
}
