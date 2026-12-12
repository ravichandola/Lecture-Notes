export interface ChapterTiming {
  start: number;
  end?: number;
  title?: string;
}

export interface CaptionRow {
  start: number;
  text: string;
}

interface CaptionSection<C extends ChapterTiming> {
  start: number;
  limit: number;
  chapter: C | undefined;
  rows: CaptionRow[];
}

export const SECTION_SECONDS = 30;
const CHAPTER_SECTION_SECONDS = 60;

export function chapterAt<C extends ChapterTiming>(chapters: readonly C[], time: number) {
  return chapters.findLast(chapter => chapter.start <= time);
}

export function sectionAt<C extends ChapterTiming>(chapters: readonly C[], time: number) {
  const chapter = chapterAt(chapters, time);
  if (!chapter || time < chapter.start + SECTION_SECONDS) {
    const start = chapter?.start ?? Math.floor(time / SECTION_SECONDS) * SECTION_SECONDS;
    return {start, limit: Math.min(start + SECTION_SECONDS, chapter?.end ?? Infinity), chapter};
  }
  const next = chapter.start + SECTION_SECONDS;
  const start = next + Math.floor((time - next) / CHAPTER_SECTION_SECONDS) * CHAPTER_SECTION_SECONDS;
  return {start, limit: Math.min(start + CHAPTER_SECTION_SECONDS, chapter.end ?? Infinity), chapter};
}

export function makeSections<C extends ChapterTiming>(
  rows: readonly CaptionRow[],
  until = Infinity,
  chapters: readonly C[] = [],
) {
  const sections = new Map<number, CaptionSection<C>>();
  for (const row of rows) {
    if (row.start > until) break;
    const range = sectionAt(chapters, row.start);
    const section = sections.get(range.start);
    if (section) section.rows.push(row);
    else sections.set(range.start, {...range, rows: [row]});
  }
  return [...sections.values()];
}
