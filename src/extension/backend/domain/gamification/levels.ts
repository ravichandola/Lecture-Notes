/** Level n starts at 50·(n−1)² XP: 0, 50, 200, 450, 800… — quick early levels, slower later. */
export function levelFor(xp: number) {
  return Math.floor(Math.sqrt(Math.max(0, xp) / 50)) + 1;
}
export function levelStart(level: number) {
  return 50 * (level - 1) ** 2;
}
export function levelProgress(xp: number) {
  const level = levelFor(xp);
  const start = levelStart(level),
    next = levelStart(level + 1);
  return {level, into: xp - start, span: next - start, ratio: (xp - start) / (next - start)};
}
