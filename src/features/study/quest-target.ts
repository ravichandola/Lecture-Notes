import type {LecturePointer, Quest} from '../../domain/gamification/index.ts';

export type QuestTab = 'notes' | 'quiz' | 'flashcards';
export interface QuestTarget {
  tab: QuestTab;
  /** Another lecture to open first, when the quest is best done there. */
  videoId?: string;
  language?: string;
}

/** Where each quest is done: due reviews and weak topics in the lecture with the most of them. */
export function questTarget(quest: Quest, pointers: {mostDue: LecturePointer | null; mostWeak: LecturePointer | null}): QuestTarget {
  const at = (pointer: LecturePointer | null, tab: QuestTab): QuestTarget =>
    pointer ? {tab, videoId: pointer.videoId, language: pointer.language} : {tab};
  switch (quest.kind) {
    case 'review-due': return at(pointers.mostDue, 'flashcards');
    case 'resolve-weak': return at(pointers.mostWeak, 'flashcards');
    case 'review-any':
    case 'new-cards': return {tab: 'flashcards'};
    case 'quiz': return {tab: 'quiz'};
    case 'watch':
    case 'notes': return {tab: 'notes'};
  }
}
