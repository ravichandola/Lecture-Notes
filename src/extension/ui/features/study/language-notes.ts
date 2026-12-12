import {LANGUAGE_IDS, isSupportedLanguage} from '../../../backend/domain/languages.ts';
import type {Language} from '../../../backend/domain/languages.ts';
import type {NoteTopic} from '../../../backend/domain/lecture.ts';
import {makeSections} from '../../../backend/domain/timeline.ts';
import type {CaptionRow} from '../../../backend/domain/timeline.ts';
import {cleanRows} from '../../../backend/domain/transcript.ts';
import {asList, asRecord} from '../../../backend/domain/validation.ts';
import type {HistoryRecord} from '../../../backend/database/history.ts';
import {readCaption, readChapters, readStoredSummary} from '../../../backend/database/record-values.ts';

export interface MissingSection {
  id: number;
  rows: CaptionRow[];
  chapterTitle?: string;
}
export interface LanguagePlan {
  /** Sections studied in another language that have no notes yet in the target language, in lecture order. */
  missing: MissingSection[];
  /** Sections studied elsewhere whose captions were not saved, so they cannot be regenerated. */
  withoutCaptions: number;
  /** Which language the existing notes come from (for the "showing … meanwhile" message). */
  sourceLanguage?: Language;
}

/**
 * Works out which sections need notes in `language`. A section qualifies when it has notes (with topics) in
 * some other language — i.e. the learner actually studied it — and no saved record at all in `language`
 * (an empty saved record means the section was deliberately skipped).
 */
export function planLanguageNotes(records: readonly HistoryRecord[], language: Language): LanguagePlan {
  const studied = new Map<number, Language>();
  const present = new Set<number>();
  const captions: CaptionRow[] = [];
  let chapters: ReturnType<typeof readChapters> = [];
  for (const {part, value} of records) {
    const [kind, lang, id] = part.split(':');
    if (kind === 'rows')
      captions.push(
        ...asList(value)
          .map(readCaption)
          .filter(row => row !== undefined),
      );
    else if (kind === 'progress') chapters = readChapters(asRecord(value)?.chapters);
    else if (kind === 'notes' && isSupportedLanguage(lang)) {
      const sectionId = Number(id);
      const summary = readStoredSummary(value, sectionId);
      if (!summary) continue;
      if (lang === language) present.add(sectionId);
      else if (summary.topics.length && !studied.has(sectionId)) studied.set(sectionId, lang);
    }
  }
  const sections = new Map(
    makeSections(cleanRows(captions), Infinity, chapters).map(section => [section.start, section]),
  );
  const missing: MissingSection[] = [];
  let withoutCaptions = 0;
  for (const id of [...studied.keys()].sort((a, b) => a - b)) {
    if (present.has(id)) continue;
    const section = sections.get(id);
    if (!section?.rows.length) {
      withoutCaptions++;
      continue;
    }
    missing.push({id, rows: section.rows, chapterTitle: section.chapter?.title});
  }
  const counts = new Map<Language, number>();
  for (const lang of studied.values()) counts.set(lang, (counts.get(lang) ?? 0) + 1);
  const sourceLanguage = LANGUAGE_IDS.filter(lang => lang !== language).sort(
    (a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0),
  )[0];
  return {missing, withoutCaptions, sourceLanguage: counts.size ? sourceLanguage : undefined};
}

/** The record the side panel writes for a generated section, so Study Studio output is interchangeable. */
export function noteRecord(language: Language, section: MissingSection, topics: NoteTopic[]): [string, unknown] {
  return [
    'notes:' + language + ':' + section.id,
    {
      topics,
      signature: JSON.stringify(section.rows),
      first: section.rows[0].start,
      last: section.rows.at(-1)?.start ?? section.rows[0].start,
    },
  ];
}

export interface GenerateOptions {
  language: Language;
  plan: LanguagePlan;
  signal: AbortSignal;
  /** Generates one section (the shared AI client). */
  generate: (section: MissingSection, previousHeadings: string[]) => Promise<NoteTopic[]>;
  /** Persists one finished section. */
  save: (record: [string, unknown]) => Promise<void>;
  onProgress: (done: number, total: number) => void;
  concurrency?: number;
}

/**
 * Generates the missing sections in order with bounded concurrency, saving each as soon as it is ready so
 * notes appear progressively. Stops at the first failure (auth, quota, network) and rethrows it.
 */
export async function generateLanguageNotes({
  language,
  plan,
  signal,
  generate,
  save,
  onProgress,
  concurrency = 2,
}: GenerateOptions) {
  const queue = [...plan.missing];
  const total = queue.length;
  const headings: string[] = [];
  let done = 0;
  let failure: unknown;
  onProgress(0, total);
  async function worker() {
    while (queue.length && !signal.aborted && failure === undefined) {
      const section = queue.shift()!;
      try {
        const topics = await generate(section, headings.slice(-5));
        if (signal.aborted) return;
        await save(noteRecord(language, section, topics));
        headings.push(...topics.map(topic => topic.heading));
        onProgress(++done, total);
      } catch (error) {
        if (!signal.aborted) failure ??= error;
        return;
      }
    }
  }
  await Promise.all(Array.from({length: Math.max(1, Math.min(concurrency, total))}, worker));
  if (failure !== undefined) throw failure;
  return done;
}
