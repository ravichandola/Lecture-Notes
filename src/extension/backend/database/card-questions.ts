/**
 * Cache of AI-written review questions, so each card's question is written once. Keyed by lecture, language and
 * card id; each entry carries the signature of the notes it was written from, so edited notes get a new question.
 */
import {extensionApi} from '../platform/extension-api.ts';

export const CARD_QUESTIONS_KEY = 'aiCardQuestions';
/** Oldest entries go first past this many. */
const MAX_ENTRIES = 3000;

export interface CachedQuestion {
  sig: string;
  question: string;
  at: number;
}

type Store = Record<string, CachedQuestion>;
type Local = {
  get: (keys: string) => Promise<Record<string, unknown>>;
  set: (items: Record<string, unknown>) => Promise<void>;
};

function local(): Local | undefined {
  const area = extensionApi()?.storage?.local as Partial<Local> | undefined;
  return area?.get && area.set ? (area as Local) : undefined;
}

export const cardQuestionKey = (videoId: string, language: string, cardId: string) =>
  videoId + '|' + language + '|' + cardId;

export async function loadCardQuestions(): Promise<Store> {
  try {
    const stored = (await local()?.get(CARD_QUESTIONS_KEY))?.[CARD_QUESTIONS_KEY];
    return stored && typeof stored === 'object' ? (stored as Store) : {};
  } catch {
    return {};
  }
}

export async function saveCardQuestions(entries: Store): Promise<void> {
  const area = local();
  if (!area || !Object.keys(entries).length) return;
  const write = async () => {
    const merged = {...(await loadCardQuestions()), ...entries};
    const keys = Object.keys(merged);
    if (keys.length > MAX_ENTRIES) {
      keys
        .sort((a, b) => merged[a].at - merged[b].at)
        .slice(0, keys.length - MAX_ENTRIES)
        .forEach(key => delete merged[key]);
    }
    await area.set({[CARD_QUESTIONS_KEY]: merged});
  };
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  try {
    await (locks ? locks.request('notestream-card-questions', write) : write());
  } catch {
    // A failed cache write only means the question is written again next time.
  }
}
