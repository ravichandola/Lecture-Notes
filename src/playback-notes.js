import {sectionAt} from '../transcript.js';

export function findPlaybackNote(entries, chapters, time) {
  const bucket = sectionAt(chapters, time).start;
  const current = entries.find(entry => entry.id === bucket);
  const playable = current?.topics?.length || current?.state === 'captions'
    ? current
    : entries.findLast(entry => entry.id <= bucket && entry.topics?.length) ??
      current ?? entries.findLast(entry => entry.id <= bucket);
  if (!playable) return null;

  let topicIndex;
  let latest = -Infinity;
  for (const [index, topic] of (playable.topics ?? []).entries()) {
    const start = topic.caption?.start ?? playable.start;
    if (start <= time && start >= latest) {
      latest = start;
      topicIndex = index;
    }
  }
  return {entry: playable, topicIndex};
}

export function playbackScrollDelta({top, bottom}, {visibleTop, visibleBottom}) {
  if (top >= visibleTop && bottom <= visibleBottom) return 0;
  return top - visibleTop;
}

const SCROLL_KEYS = new Set(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' ']);

export function isManualNoteScroll(event) {
  if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey ||
      event.target?.closest?.('input, textarea, select, [contenteditable], dialog, .popover-body')) return false;
  if (event.type === 'wheel') return event.deltaY !== 0;
  if (event.type === 'touchmove') return true;
  return SCROLL_KEYS.has(event.key) && !(event.key === ' ' && event.target?.closest?.('button, a, summary'));
}
