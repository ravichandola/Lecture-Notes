export const MILESTONES = [25, 50, 75, 100] as const;
export type Milestone = (typeof MILESTONES)[number];

/**
 * Tracks progress milestones for one lecture. Celebrates only progress made by watching: a seek, a resume
 * from the middle, or the first sample silently marks what it skipped, so jumping ahead never pops a
 * celebration and each milestone fires at most once per lecture (no spam on replays or scrubbing back).
 */
export class MilestoneTracker {
  private fired = new Set<number>();
  private last: number | null = null;

  readonly lectureId: string;

  constructor(lectureId = '') {
    this.lectureId = lectureId;
  }

  /** Feed the current position; returns the milestone to celebrate, if any. */
  update(time: number, duration: number, {playing = true, rate = 1, ended = false} = {}): Milestone | null {
    if (!(duration > 0) || !Number.isFinite(time)) return null;
    // While paused nothing is watched: positions set then (resume, scrubbing, a player probing the duration
    // by seeking to the end) neither celebrate nor use up milestones. The next playing sample is a fresh start.
    // `ended` only counts straight after playing: a paused seek to the very end also reports ended.
    if (!playing && !(ended && this.last !== null)) {
      this.last = null;
      return null;
    }
    const previous = this.last;
    this.last = time;
    const pct = ended ? 100 : (time / duration) * 100;
    // 100% counts from the last half-percent, since `ended` is not always observed.
    const crossed = MILESTONES.filter(m => !this.fired.has(m) && pct >= (m === 100 ? 99.5 : m));
    if (!crossed.length) return null;
    for (const m of crossed) this.fired.add(m);
    const watched =
      (previous !== null && time >= previous && time - previous <= 4 * Math.max(1, rate)) ||
      (ended && previous !== null && 100 - (previous / duration) * 100 < 5);
    return watched ? crossed[crossed.length - 1] : null;
  }

  reached(m: number) {
    return this.fired.has(m);
  }
}
