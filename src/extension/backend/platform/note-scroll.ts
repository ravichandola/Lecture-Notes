export function playbackScrollDelta(
  {top, bottom}: Pick<DOMRect, 'top' | 'bottom'>,
  {visibleTop, visibleBottom}: {visibleTop: number; visibleBottom: number},
): number {
  if (top >= visibleTop && bottom <= visibleBottom) return 0;
  return top - visibleTop;
}

const SCROLL_KEYS = new Set(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' ']);

interface ScrollIntent {
  defaultPrevented?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  target?: EventTarget | null;
  type: string;
  deltaY?: number;
  key?: string;
}

export function isManualNoteScroll(event: ScrollIntent): boolean {
  const element = event.target as Element | null | undefined;
  if (
    event.defaultPrevented ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    element?.closest?.('input, textarea, select, [contenteditable], dialog, .popover-body')
  )
    return false;
  if (event.type === 'wheel') return Boolean(event.deltaY);
  if (event.type === 'touchmove') return true;
  return (
    Boolean(event.key && SCROLL_KEYS.has(event.key)) && !(event.key === ' ' && element?.closest?.('button, a, summary'))
  );
}
