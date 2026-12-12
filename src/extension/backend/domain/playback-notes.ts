import {sectionAt} from './timeline.ts';
import type {ChapterTiming} from './timeline.ts';

interface PlaybackNote {
  id: number;
  start: number;
  state?: string;
  topics?: readonly {caption?: {start: number}}[];
}

export function findPlaybackNote<Entry extends PlaybackNote>(
  entries: readonly Entry[],
  chapters: readonly ChapterTiming[],
  time: number,
) {
  const bucket = sectionAt(chapters, time).start;
  const current = entries.find(entry => entry.id === bucket);
  const playable =
    current?.topics?.length || current?.state === 'captions'
      ? current
      : (entries.findLast(entry => entry.id <= bucket && entry.topics?.length) ??
        current ??
        entries.findLast(entry => entry.id <= bucket));
  if (!playable) return null;

  let topicIndex: number | undefined;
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
