export const SEARCH_MAX: number;
export function cleanQuery(value: unknown): string;
export function resultLabel(count: number, noun: string, searching?: unknown): string;
export function createSearch(
  run: (query: string, isLatest: () => boolean) => unknown,
  delay?: number,
): {
  type(value: string): void;
  now(value: string): void;
};
