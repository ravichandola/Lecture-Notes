/**
 * Ranks come from mastery (memory), levels from XP (effort). The engine only knows rank ids; labels belong to
 * the UI so a theme can rename them.
 */
export const RANKS = [
  {id: 'r0', from: 0},
  {id: 'r1', from: 50},
  {id: 'r2', from: 200},
  {id: 'r3', from: 600},
  {id: 'r4', from: 1500},
  {id: 'r5', from: 4000},
  {id: 'r6', from: 10000},
] as const;
export type RankId = (typeof RANKS)[number]['id'];

export function rankIndex(mastery: number) {
  let index = 0;
  for (let i = 0; i < RANKS.length; i++) if (mastery >= RANKS[i].from) index = i;
  return index;
}

export function rankFor(mastery: number): RankId {
  return RANKS[rankIndex(mastery)].id;
}

/** Progress inside the current rank; `ratio` is 1 at the top rank. */
export function rankProgress(mastery: number) {
  const index = rankIndex(mastery);
  const start = RANKS[index].from;
  const next = RANKS[index + 1]?.from;
  if (next === undefined) return {rank: RANKS[index].id, into: mastery - start, span: 0, ratio: 1};
  return {rank: RANKS[index].id, into: mastery - start, span: next - start, ratio: (mastery - start) / (next - start)};
}
