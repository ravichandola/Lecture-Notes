/** Bracketed site tags that downloaders stamp into file names: [TutFlix.ORG], (www.example.com). */
const SITE_TAG = /[[(][^\])]*\.[a-z]{2,}[^\])]*[\])]/gi;

/** Turns a file-name style title ("0008_Intermediate_Part_1--[TutFlix.ORG]--") into "8 Intermediate Part 1". */
export function tidyLectureTitle(raw: string): string {
  const tidy = raw
    .replace(SITE_TAG, ' ')
    .replace(/_+/g, ' ')
    .replace(/\s*-{2,}\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—.·]+|[\s\-–—.·]+$/g, '')
    .replace(/^0+(?=\d)/, '');
  return tidy || raw.trim();
}

/** Splits a leading lesson number ("8 Intermediate Part 1", "01. Arrays") from the title text. Years and resolutions are left alone. */
export function splitLessonNumber(title: string): {lesson: number | null; text: string} {
  const match = /^0*(\d{1,3})(?:\s*[.)\-–:]\s*|\s+)(\S.*)$/.exec(title);
  return match ? {lesson: Number(match[1]), text: match[2]} : {lesson: null, text: title};
}
