// One set of rules for every search box: how long a query may be, how it is cleaned,
// when it runs and how the number of results reads.

export const SEARCH_MAX = 120;

/** What is actually searched for: no stray spaces, and never longer than the limit. */
export function cleanQuery(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, SEARCH_MAX);
}

/** "3 lectures found", "No lectures found", or "81 lectures" when nothing is being searched. */
export function resultLabel(count, noun, searching) {
  const amount = count ? new Intl.NumberFormat('en').format(count) : 'No';
  return `${amount} ${count === 1 ? noun : `${noun}s`}${searching ? ' found' : ''}`;
}

/**
 * For searches that ask a server. `type` waits for a pause in typing and `now` (Enter) does not.
 * `run(query, isLatest)` must drop its answer when isLatest() is false, so a slow reply never wins.
 */
export function createSearch(run, delay = 250) {
  let timer;
  let latest = 0;
  const start = (value, wait) => {
    clearTimeout(timer);
    const request = ++latest;
    timer = setTimeout(() => run(cleanQuery(value), () => request === latest), wait);
  };
  return {type: value => start(value, delay), now: value => start(value, 0)};
}
