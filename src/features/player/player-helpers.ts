export const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5];

export function clampTime(value: number, duration: number): number {
  if (!Number.isFinite(value)) return 0;
  if (!Number.isFinite(duration) || duration <= 0) return Math.max(0, value);
  return Math.max(0, Math.min(duration, value));
}

export function stepPlaybackSpeed(current: number, direction: -1 | 1): number {
  const idx = PLAYBACK_SPEEDS.findIndex(rate => Math.abs(rate - current) < 0.01);
  if (idx === -1) return 1;
  return PLAYBACK_SPEEDS[Math.max(0, Math.min(PLAYBACK_SPEEDS.length - 1, idx + direction))];
}

export const KEYBOARD_SHORTCUTS = [
  {keys: 'Space / K', action: 'Play or pause'},
  {keys: 'J / L', action: 'Rewind / Forward 10 seconds'},
  {keys: '← / →', action: 'Rewind / Forward 5 seconds'},
  {keys: '↑ / ↓', action: 'Volume up / down'},
  {keys: 'M', action: 'Mute or unmute'},
  {keys: 'C', action: 'Toggle captions'},
  {keys: 'T', action: 'Theater mode'},
  {keys: 'F', action: 'Fullscreen'},
  {keys: 'P', action: 'Picture-in-Picture'},
  {keys: '< / >', action: 'Decrease / Increase speed'},
  {keys: '0 – 9', action: 'Jump to 0% – 90%'},
  {keys: '?', action: 'Toggle shortcuts guide'},
] as const;
