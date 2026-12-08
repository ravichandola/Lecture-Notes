import {useEffect, useState} from 'react';
import {todayStatus} from '../../domain/gamification/index.ts';
import type {LecturePointer} from '../../domain/gamification/index.ts';
import {reviewLoad} from '../../platform/storage/history.ts';
import {goalText} from '../../ui/fx/outcome-copy.ts';
import {useProgress} from '../../ui/fx/xp-store.ts';
import {QuestProgress} from '../../ui/xp-badge.tsx';
import {questTarget} from './quest-target.ts';
import type {QuestTarget} from './quest-target.ts';

/**
 * Slim "Today" strip above the Studio tabs: the daily goal and the three quests, each a shortcut to where
 * it is done. Hidden with the motivational extras or before today's quests are planned.
 */
export function TodayStrip({enabled, onOpen}: {enabled: boolean; onOpen: (target: QuestTarget) => void}) {
  const progress = useProgress();
  const [pointers, setPointers] = useState<{mostDue: LecturePointer | null; mostWeak: LecturePointer | null}>({mostDue: null, mostWeak: null});
  // Re-read where the work is whenever progress moves (a review or a fix changes the most-due lecture).
  const stamp = progress.today.reviews + ':' + progress.today.weakResolved + ':' + progress.quests.day;
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void reviewLoad().then(load => { if (live) setPointers({mostDue: load.mostDue, mostWeak: load.mostWeak}); }).catch(() => {});
    return () => { live = false; };
  }, [enabled, stamp]);
  if (!enabled) return null;
  const today = todayStatus(progress);
  if (!today.quests.length) return null;
  return <section className="today-strip tw:mb-3 tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:rounded-2xl tw:border tw:border-solid tw:border-line tw:bg-surface tw:px-3 tw:py-2"
    aria-label="Today">
    <span className="tw:flex tw:min-w-28 tw:flex-col">
      <strong className="tw:text-sm">Today</strong>
      <span className={'tw:text-xs ' + (today.goal.met ? 'tw:text-accent tw:font-bold' : 'tw:text-muted')}>{goalText(today.goal)}</span>
    </span>
    {today.quests.map(quest => {
      const done = quest.doneAt !== null;
      return <button key={quest.id} type="button" data-quest={quest.id} data-done={done} disabled={done}
        onClick={() => onOpen(questTarget(quest, pointers))}
        className="today-quest tw:flex tw:min-w-40 tw:flex-1 tw:rounded-xl tw:border tw:border-solid tw:border-line tw:bg-transparent tw:px-2.5 tw:py-1.5 tw:text-left tw:cursor-pointer tw:hover:border-accent tw:disabled:cursor-default tw:disabled:hover:border-line">
        <QuestProgress quest={quest} />
      </button>;
    })}
    <span className="tw:text-lg" role="img" data-open={today.chestClaimed}
      aria-label={today.chestClaimed ? 'Chest opened' : `Chest: ${today.questsDone} of ${today.quests.length} quests done`}
      title={today.chestClaimed ? 'Chest opened' : 'Finish all three quests to open the chest'}>{today.chestClaimed ? '✨' : '🎁'}</span>
  </section>;
}
