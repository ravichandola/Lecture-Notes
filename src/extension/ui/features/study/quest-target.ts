import type {LecturePointer, Quest} from '../../../backend/domain/gamification/index.ts';

export type QuestTab = 'notes' | 'quiz' | 'flashcards';
export interface QuestTarget {
  tab: QuestTab;
  /** Another lecture to open first, when the quest is best done there. */
  videoId?: string;
  language?: string;
  /** Open the global review session (every lecture's due cards) instead of one lecture. */
  review?: true;
}

/**
 * Where each quest is done: card reviews in the global review session, weak topics in the lecture with the most
 * of them, the rest in the current lecture.
 */
export function questTarget(
  quest: Quest,
  pointers: {mostDue: LecturePointer | null; mostWeak: LecturePointer | null},
): QuestTarget {
  switch (quest.kind) {
    case 'review-due':
    case 'review-any':
    case 'new-cards':
      return {tab: 'flashcards', review: true};
    case 'resolve-weak':
      return pointers.mostWeak
        ? {tab: 'flashcards', videoId: pointers.mostWeak.videoId, language: pointers.mostWeak.language}
        : {tab: 'flashcards'};
    case 'quiz':
      return {tab: 'quiz'};
    case 'watch':
    case 'notes':
      return {tab: 'notes'};
  }
}
