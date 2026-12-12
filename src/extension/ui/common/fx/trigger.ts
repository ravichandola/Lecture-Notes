/** Kept free of React, so non-UI modules can fire scene effects without loading the hook. */
export const TRIGGER_EVENT = 'themefx:trigger';

/** Fire a one-shot scene effect (e.g. 'lecture-start') on every mounted surface in this page. */
export function triggerThemeFx(name: string) {
  globalThis.dispatchEvent?.(new CustomEvent(TRIGGER_EVENT, {detail: name}));
}
