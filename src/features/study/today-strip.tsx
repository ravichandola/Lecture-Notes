import {useEffect, useState} from 'react';
import {todayStatus} from '../../domain/gamification/index.ts';
import type {LecturePointer} from '../../domain/gamification/index.ts';
import {reviewLoad} from '../../platform/storage/history.ts';
import {goalText, questText} from '../../ui/fx/outcome-copy.ts';
import {useProgress} from '../../ui/fx/xp-store.ts';
import {questTarget} from './quest-target.ts';
import type {QuestTarget} from './quest-target.ts';

/**
 * Slim "Today" strip above the Studio tabs: the daily goal, the three quests as chips (each a shortcut to
 * where it is done, with its count and a thin progress line) and the chest. Hidden with the motivational
 * extras or before today's quests are planned. Styled in study.css.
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
  return <section className="today-strip" aria-label="Today">
    <div className="today-goal">
      <strong>Today</strong>
      <span data-met={today.goal.met || undefined}>{today.goal.met ? '✓ ' : ''}{goalText(today.goal)}</span>
    </div>
    <div className="today-quests">
      {today.quests.map(quest => {
        const done = quest.doneAt !== null;
        const text = questText(quest);
        const value = Math.min(quest.progress, quest.target);
        return <button key={quest.id} type="button" className="today-quest" data-quest={quest.id} data-done={done} disabled={done}
          onClick={() => onOpen(questTarget(quest, pointers))} title={done ? 'Done' : 'Go to it'}>
          <span className="today-quest-check" aria-hidden="true">{done ? '✓' : ''}</span>
          <span className="today-quest-text">{text}</span>
          <span className="today-quest-count" aria-hidden="true">{value}/{quest.target}</span>
          <span className="today-quest-bar" role="progressbar" aria-label={text}
            aria-valuemin={0} aria-valuemax={quest.target} aria-valuenow={quest.progress}>
            <i style={{width: Math.round(value / quest.target * 100) + '%'}} />
          </span>
        </button>;
      })}
    </div>
    <span className="today-chest" role="img" data-open={today.chestClaimed}
      aria-label={today.chestClaimed ? 'Chest opened' : `Chest: ${today.questsDone} of ${today.quests.length} quests done`}
      title={today.chestClaimed ? 'Chest opened' : 'Finish all three quests to open the chest'}>
      <span aria-hidden="true">{today.chestClaimed ? '✨' : '🎁'}</span>
      {!today.chestClaimed && <small aria-hidden="true">{today.questsDone}/{today.quests.length}</small>}
    </span>
  </section>;
}
