import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {useReadingComfort} from './theme.ts';
import {ACHIEVEMENT_IDS, todayStatus} from '../domain/gamification/index.ts';
import type {TodayStatus} from '../domain/gamification/index.ts';
import {DEFAULT_COPY, goalText, questText, repairText, streakText} from './fx/outcome-copy.ts';
import {ensureToday, resetProgress, useProgress} from './fx/xp-store.ts';

/** True for a moment after the value grows (not on first load), so the chip can glow on XP or mastery. */
function useGain(value: number) {
  const last = useRef<number | null>(null);
  const [gain, setGain] = useState(false);
  useEffect(() => {
    const before = last.current;
    last.current = value;
    if (before === null || value <= before) return;
    setGain(true);
    const timer = setTimeout(() => setGain(false), 900);
    return () => clearTimeout(timer);
  }, [value]);
  return gain;
}

function Meter({title, caption, label, value, max}: {title: string; caption: string; label: string; value: number; max: number}) {
  return <div>
    <strong className="tw:block tw:text-sm">{title}</strong>
    <div className="tw:mt-1.5 tw:h-2 tw:overflow-hidden tw:rounded-full tw:bg-canvas" role="progressbar" aria-label={label}
      aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <div className="tw:h-full tw:rounded-full tw:bg-accent" style={{width: Math.round(Math.min(1, value / max) * 100) + '%'}} />
    </div>
    <p className="tw:mt-1 tw:mb-0 tw:text-xs tw:text-muted">{caption}</p>
  </div>;
}

/** One quest with its progress bar. Shared by the badge card and the Studio Today strip. */
export function QuestProgress({quest}: {quest: TodayStatus['quests'][number]}) {
  const done = quest.doneAt !== null;
  return <span className="tw:flex tw:min-w-0 tw:flex-1 tw:flex-col tw:gap-1">
    <span className={'tw:text-xs ' + (done ? 'tw:text-muted tw:line-through' : 'tw:text-ink')}>{done ? '✓ ' : ''}{questText(quest)}</span>
    <span className="tw:block tw:h-1.5 tw:overflow-hidden tw:rounded-full tw:bg-canvas" role="progressbar" aria-label={questText(quest)}
      aria-valuemin={0} aria-valuemax={quest.target} aria-valuenow={quest.progress}>
      <span className="tw:block tw:h-full tw:rounded-full tw:bg-accent" style={{width: Math.round(quest.progress / quest.target * 100) + '%'}} />
    </span>
  </span>;
}

/** Today's goal, the three quests and the chest. */
function TodayPanel({today}: {today: TodayStatus}) {
  return <section className="xp-card-today tw:mt-3 tw:border-0 tw:border-t tw:border-solid tw:border-line tw:pt-3" aria-label="Today">
    <div className="tw:flex tw:items-baseline tw:justify-between tw:gap-2">
      <strong className="tw:text-sm">Today</strong>
      <span className={'tw:text-xs ' + (today.goal.met ? 'tw:text-accent tw:font-bold' : 'tw:text-muted')}>{goalText(today.goal)}</span>
    </div>
    {today.quests.length > 0 ? <ul className="tw:mt-2 tw:mb-0 tw:grid tw:list-none tw:gap-2 tw:p-0" aria-label="Daily quests">
      {today.quests.map(quest => <li key={quest.id} data-quest={quest.id} data-done={quest.doneAt !== null} className="tw:flex">
        <QuestProgress quest={quest} /></li>)}
      <li className="xp-card-chest tw:text-xs tw:text-muted" data-open={today.chestClaimed}>
        <span aria-hidden="true">{today.chestClaimed ? '✨ ' : '🎁 '}</span>
        {today.chestClaimed ? 'Chest opened. See you tomorrow!' : `${today.questsDone} of ${today.quests.length} quests done: finish all to open the chest`}
      </li>
    </ul> : <p className="tw:mt-2 tw:mb-0 tw:text-xs tw:text-muted">Today’s quests appear once you open a lecture.</p>}
  </section>;
}

/**
 * Compact level chip for the page header, with a mini XP bar; opens a small card with streak and
 * achievements. Renders nothing when the motivational extras are off, so hiding it is one switch.
 */
export function XpBadge({comfort}: {comfort: ReturnType<typeof useReadingComfort>}) {
  const xp = useProgress();
  const [open, setOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<{top: number; right: number} | null>(null);
  const gain = useGain(xp.xp + xp.mastery);
  // Every page shows the badge, so this is where today's quests get planned (a no-op once planned).
  useEffect(() => { if (comfort.prefs.motivation) void ensureToday(); }, [comfort.prefs.motivation]);
  useEffect(() => {
    if (!open) return;
    // The card is portalled to <body> so headers with their own stacking context cannot clip it.
    const place = () => {
      const rect = wrap.current?.getBoundingClientRect();
      if (rect) setAnchor({top: rect.bottom + 8, right: Math.max(8, innerWidth - rect.right)});
    };
    place();
    addEventListener('resize', place);
    addEventListener('scroll', place, true);
    const close = (event: Event) => {
      const target = event.target as Node;
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !wrap.current?.contains(target) && !card.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      removeEventListener('resize', place);
      removeEventListener('scroll', place, true);
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  if (!comfort.prefs.motivation) return null;
  const today = todayStatus(xp);
  const {level, into, span, ratio} = today.level;
  const {streak} = today;
  const rank = DEFAULT_COPY.ranks[today.rank.rank];
  // A brand-new learner has nothing to show yet; an empty "Lv 1" bar just looks broken.
  if (xp.xp === 0 && xp.mastery === 0 && !streak.current) return null;
  const label = `Level ${level}, ${into} of ${span} XP to the next level, rank ${rank}`
    + (streak.current ? `, ${streak.current}-day streak` + (streak.atRisk ? ' at risk' : '') : '')
    + (streak.freezes ? `, ${streak.freezes} ${streak.freezes === 1 ? 'freeze' : 'freezes'}` : '');
  return <div ref={wrap} className="xp-badge tw:relative" data-gain={gain || undefined}>
    <button type="button" id="xp-badge" aria-expanded={open} aria-controls="xp-card" aria-label={label} title={label}
      onClick={() => { setOpen(value => !value); setConfirmReset(false); }}
      className="tw:flex tw:items-center tw:gap-2 tw:rounded-xl tw:border tw:border-solid tw:border-line tw:bg-surface tw:px-2.5 tw:py-1.5 tw:text-xs tw:font-bold tw:text-ink tw:cursor-pointer tw:hover:border-accent">
      <span><span className="xp-badge-lv">Lv </span>{level}</span>
      <span aria-hidden="true" className="xp-badge-bar tw:block tw:h-1.5 tw:w-10 tw:overflow-hidden tw:rounded-full tw:bg-canvas">
        <span className="tw:block tw:h-full tw:rounded-full tw:bg-accent" style={{width: Math.round(ratio * 100) + '%'}} />
      </span>
      <span className="xp-badge-rank tw:font-semibold tw:text-muted">{rank}</span>
      {streak.current > 0 && <span className="xp-badge-streak tw:text-accent" data-at-risk={streak.atRisk || undefined}>
        <span aria-hidden="true">🔥</span>{streak.current}</span>}
      {streak.freezes > 0 && <span className="xp-badge-freeze tw:text-muted"><span aria-hidden="true">❄</span>{streak.freezes}</span>}
    </button>
    {open && anchor && createPortal(<div ref={card} id="xp-card" role="dialog" aria-label="Study progress"
      style={{top: anchor.top, right: anchor.right}}
      className="xp-card tw:fixed tw:z-[2147482000] tw:w-80 tw:max-w-[calc(100vw-16px)] tw:max-h-[calc(100vh-80px)] tw:overflow-y-auto tw:rounded-2xl tw:border tw:border-solid tw:border-line tw:bg-surface tw:p-4 tw:text-left tw:text-sm tw:text-ink tw:shadow-2xl">
      <div className="tw:grid tw:grid-cols-2 tw:gap-3">
        <Meter title={`Level ${level}`} caption={`${span - into} XP to level ${level + 1}`} label="Progress to next level"
          value={into} max={span} />
        <Meter title={rank} caption={today.rank.span ? `${today.rank.span - today.rank.into} mastery to next rank` : 'Top rank'}
          label="Progress to next rank" value={today.rank.span ? today.rank.into : 1} max={today.rank.span || 1} />
      </div>
      <TodayPanel today={today} />
      <section className="tw:mt-3" aria-label="Streak">
        <p className="xp-card-streak tw:my-0 tw:text-sm" data-at-risk={streak.atRisk || undefined}>{streakText(today)}
          {streak.best > 1 && <span className="tw:text-muted"> · best {streak.best}</span>}</p>
        <p className="tw:mt-1 tw:mb-0 tw:text-xs tw:text-muted">
          {streak.freezes ? `❄ ${streak.freezes} ${streak.freezes === 1 ? 'freeze' : 'freezes'} held: each covers one missed day.`
            : 'Earn a freeze every 7 days of streak (hold up to 2).'}</p>
        {today.repair && <p className="xp-card-repair tw:mt-2 tw:mb-0 tw:rounded-lg tw:border tw:border-solid tw:border-accent tw:px-2.5 tw:py-1.5 tw:text-xs">
          {repairText(today.repair)}</p>}
      </section>
      <ul className="tw:mt-3 tw:mb-0 tw:grid tw:list-none tw:gap-1.5 tw:p-0" aria-label="Achievements">
        {ACHIEVEMENT_IDS.map(id => {
          const done = Boolean(xp.achievements[id]);
          return <li key={id} data-achievement={id} data-unlocked={done}
            className={'tw:flex tw:flex-col tw:rounded-lg tw:border tw:border-solid tw:px-2.5 tw:py-1.5 ' + (done ? 'tw:border-accent' : 'tw:border-line tw:border-dashed')}>
            <span className={'tw:text-xs tw:font-bold ' + (done ? 'tw:text-ink' : 'tw:text-muted')}>{done ? '★ ' : ''}{DEFAULT_COPY.achievements[id].title}</span>
            <span className="tw:text-xs tw:text-muted">{DEFAULT_COPY.achievements[id].detail}</span>
          </li>;
        })}
      </ul>
      <div className="tw:mt-3 tw:flex tw:flex-wrap tw:gap-2">
        <button type="button" className="tw:rounded-lg tw:border tw:border-solid tw:border-line tw:bg-transparent tw:px-2 tw:py-1 tw:text-xs tw:text-muted tw:cursor-pointer"
          onClick={() => comfort.updatePrefs({motivation: false}, {message: 'Celebrations and XP hidden. Turn them back on in Themes.'})}>Hide XP</button>
        <button type="button" className="tw:rounded-lg tw:border tw:border-solid tw:border-line tw:bg-transparent tw:px-2 tw:py-1 tw:text-xs tw:text-muted tw:cursor-pointer"
          onClick={() => { if (confirmReset) { void resetProgress(); setConfirmReset(false); } else setConfirmReset(true); }}>
          {confirmReset ? 'Confirm reset' : 'Reset progress'}</button>
      </div>
      <p className="tw:mt-2 tw:mb-0 tw:text-xs tw:text-muted">Stored only on this device.</p>
    </div>, document.body)}
  </div>;
}
