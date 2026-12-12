import {useEffect, useState} from 'react';
import {todayStatus} from '../../../backend/domain/gamification/index.ts';
import type {LecturePointer} from '../../../backend/domain/gamification/index.ts';
import type {QuestKind} from '../../../backend/domain/gamification/types.ts';
import {reviewLoad} from '../../../backend/database/history.ts';
import {goalText, questText} from '../../common/fx/outcome-copy.ts';
import {useProgress} from '../../common/fx/xp-store.ts';
import {questTarget} from './quest-target.ts';
import type {QuestTarget} from './quest-target.ts';

const QUEST_ICONS: Record<QuestKind, string> = {
  'review-due': '🧠',
  'review-any': '🔁',
  watch: '🎬',
  'resolve-weak': '⚔️',
  quiz: '🎯',
  'new-cards': '🃏',
  notes: '📝',
};

/**
 * "Today" strip above the Studio tabs: the daily goal, the three quests as cards (each a shortcut to where it
 * is done, with an icon, its count and a progress bar) and the chest. Hidden with the motivational extras or
 * before today's quests are planned.
 */
export function TodayStrip({enabled, onOpen}: {enabled: boolean; onOpen: (target: QuestTarget) => void}) {
  const progress = useProgress();
  const [pointers, setPointers] = useState<{mostDue: LecturePointer | null; mostWeak: LecturePointer | null}>({
    mostDue: null,
    mostWeak: null,
  });
  // Re-read where the work is whenever progress moves (a review or a fix changes the most-due lecture).
  const stamp = progress.today.reviews + ':' + progress.today.weakResolved + ':' + progress.quests.day;
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void reviewLoad()
      .then(load => {
        if (live) setPointers({mostDue: load.mostDue, mostWeak: load.mostWeak});
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [enabled, stamp]);
  if (!enabled) return null;
  const today = todayStatus(progress);
  if (!today.quests.length) return null;
  const total = today.quests.length;
  const almost = !today.chestClaimed && today.questsDone >= total - 1;
  return (
    <section
      className="today-strip tw:mb-4 tw:flex tw:flex-wrap tw:items-stretch tw:gap-3 tw:rounded-3xl tw:border tw:border-line tw:bg-surface tw:p-3 tw:shadow-sm tw:sm:flex-nowrap tw:anim:animate-rise-in"
      aria-label="Today"
    >
      <div className="today-goal tw:flex tw:flex-none tw:items-center tw:gap-3 tw:pl-1 tw:pr-2">
        <span
          aria-hidden="true"
          className={
            'tw:grid tw:size-11 tw:place-items-center tw:rounded-2xl tw:text-xl tw:shadow-sm ' +
            (today.goal.met ? 'tw:bg-linear-to-br tw:from-good tw:to-accent tw:anim:animate-bob' : 'tw:bg-lavender')
          }
        >
          {today.goal.met ? '🔥' : '⚡'}
        </span>
        <span className="tw:grid tw:gap-0.5 tw:max-w-[190px]">
          <strong className="tw:text-base tw:font-extrabold tw:text-ink">Today</strong>
          <span
            data-met={today.goal.met || undefined}
            className={
              'tw:text-xs tw:leading-snug ' + (today.goal.met ? 'tw:font-bold tw:text-accent' : 'tw:text-muted')
            }
          >
            {today.goal.met ? '✓ ' : ''}
            {goalText(today.goal)}
          </span>
        </span>
      </div>

      <div className="today-quests tw:order-last tw:flex tw:w-full tw:min-w-0 tw:gap-2 tw:overflow-x-auto tw:pb-0.5 tw:[scrollbar-width:none] tw:sm:order-none tw:sm:w-auto tw:sm:flex-1">
        {today.quests.map((quest, index) => {
          const done = quest.doneAt !== null;
          const text = questText(quest);
          const value = Math.min(quest.progress, quest.target);
          const pct = Math.round((value / quest.target) * 100);
          return (
            <button
              key={quest.id}
              type="button"
              data-quest={quest.id}
              data-done={done}
              disabled={done}
              onClick={() => onOpen(questTarget(quest, pointers))}
              title={done ? 'Done' : 'Go to it'}
              style={{animationDelay: index * 70 + 'ms'}}
              className={
                'today-quest tw:group tw:relative tw:flex tw:min-w-[200px] tw:flex-1 tw:cursor-pointer tw:items-center tw:gap-2.5 tw:overflow-hidden tw:rounded-2xl tw:border-2 tw:px-3 tw:pb-3 tw:pt-2 tw:text-left tw:transition tw:duration-200 tw:anim:animate-pop-in ' +
                (done
                  ? 'tw:cursor-default tw:border-good-line tw:bg-good-bg tw:opacity-100'
                  : 'tw:border-line tw:bg-canvas tw:hover:-translate-y-0.5 tw:hover:border-accent tw:hover:shadow-md tw:active:translate-y-0 tw:active:scale-[.98]')
              }
            >
              <span
                aria-hidden="true"
                className={
                  'tw:grid tw:size-9 tw:flex-none tw:place-items-center tw:rounded-xl tw:text-lg tw:transition-transform tw:duration-300 ' +
                  (done
                    ? 'tw:bg-good tw:text-on-accent'
                    : 'tw:bg-surface tw:shadow-sm tw:group-hover:rotate-[-8deg] tw:group-hover:scale-110')
                }
              >
                {done ? (
                  <span className="tw:text-base tw:font-black tw:anim:animate-tick">✓</span>
                ) : (
                  QUEST_ICONS[quest.kind]
                )}
              </span>
              <span className="tw:grid tw:min-w-0 tw:flex-1 tw:gap-0.5">
                <span
                  className={
                    'today-quest-text tw:truncate tw:text-sm tw:font-bold ' +
                    (done ? 'tw:text-good-ink tw:line-through tw:decoration-2' : 'tw:text-ink')
                  }
                >
                  {text}
                </span>
                <span
                  className={'tw:text-xs tw:font-bold tw:tabular-nums ' + (done ? 'tw:text-good-ink' : 'tw:text-muted')}
                  aria-hidden="true"
                >
                  {done ? 'Quest complete!' : `${value}/${quest.target}`}
                </span>
              </span>
              <span
                className="tw:absolute tw:inset-x-3 tw:bottom-1.5 tw:h-1.5 tw:overflow-hidden tw:rounded-full tw:bg-line"
                role="progressbar"
                aria-label={text}
                aria-valuemin={0}
                aria-valuemax={quest.target}
                aria-valuenow={quest.progress}
              >
                <i
                  className={
                    'tw:block tw:h-full tw:rounded-full tw:transition-[width] tw:duration-700 tw:ease-out ' +
                    (done ? 'tw:bg-good' : 'tw:bg-linear-to-r tw:from-accent tw:to-good')
                  }
                  style={{width: pct + '%'}}
                />
              </span>
            </button>
          );
        })}
      </div>

      <span
        role="img"
        data-open={today.chestClaimed}
        aria-label={today.chestClaimed ? 'Chest opened' : `Chest: ${today.questsDone} of ${total} quests done`}
        title={today.chestClaimed ? 'Chest opened' : 'Finish all three quests to open the chest'}
        className={
          'today-chest tw:ml-auto tw:flex tw:flex-none tw:flex-col tw:items-center tw:justify-center tw:gap-1 tw:rounded-2xl tw:px-3 tw:py-1 ' +
          (today.chestClaimed ? 'tw:bg-warn-bg' : almost ? 'tw:bg-lavender' : '')
        }
      >
        <span
          aria-hidden="true"
          className={
            'tw:inline-block tw:text-3xl tw:leading-none ' +
            (today.chestClaimed ? 'tw:anim:animate-bob' : almost ? 'tw:anim:animate-wiggle' : '')
          }
        >
          {today.chestClaimed ? '✨' : '🎁'}
        </span>
        {!today.chestClaimed && (
          <span aria-hidden="true" className="tw:flex tw:gap-1">
            {today.quests.map((q, i) => (
              <i
                key={q.id}
                className={
                  'tw:size-2 tw:rounded-full tw:transition-colors tw:duration-500 ' +
                  (i < today.questsDone ? 'tw:bg-accent' : 'tw:bg-line-strong')
                }
              />
            ))}
          </span>
        )}
      </span>
    </section>
  );
}
