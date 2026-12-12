import type {StudyEvent} from './types.ts';

/**
 * Every award carries a dedupe key (e.g. one note section in one language), so replaying, regenerating or
 * re-grading never farms XP. A card earns once per day; v1 `flashcard` keys have the same shape.
 */
export function eventKey(event: StudyEvent, today: string) {
  switch (event.type) {
    case 'milestone':
      return `m:${event.videoId}:${event.milestone}`;
    case 'notes':
      return `n:${event.videoId}:${event.language}:${event.sectionId}`;
    case 'quiz':
      return `q:${event.videoId}:${event.language}:${event.key}`;
    case 'card':
    case 'flashcard':
      return `c:${event.cardId}:${today}`;
    // A topic missed again later has a new missedAt, so resolving it again earns again.
    case 'weak-resolved':
      return `w:${event.videoId}:${event.language}:${event.topicKey}:${event.missedAt}`;
  }
}

/** Short stable key for a quiz (its question texts), so re-grading the same quiz earns nothing twice. */
export function quizKey(questions: readonly {question: string}[]) {
  let h = 5381;
  for (const ch of questions.map(q => q.question).join('|')) h = ((h << 5) + h + ch.charCodeAt(0)) | 0;
  return (h >>> 0).toString(36) + ':' + questions.length;
}
