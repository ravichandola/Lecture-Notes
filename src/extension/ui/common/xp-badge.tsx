import {useEffect, useRef, useState} from 'react';
import type {CSSProperties} from 'react';
import {createPortal} from 'react-dom';
import {useReadingComfort} from './theme.ts';
import {ACHIEVEMENT_IDS, todayStatus} from '../../backend/domain/gamification/index.ts';
import type {TodayStatus} from '../../backend/domain/gamification/index.ts';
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

const ACHIEVEMENT_ICONS: Record<string, string> = {
  'first-finish': '🎬',
  'streak-3': '🔥',
  'streak-7': '📅',
  'notes-50': '📝',
  'quiz-ace': '🎯',
  'cards-100': '🃏',
  'lectures-5': '📚',
  'deep-memory': '🧠',
  'weak-slayer': '⚔️',
  'streak-30': '🏔️',
  'saved-by-freeze': '❄️',
  comeback: '💪',
  'perfect-day': '🌟',
  'rank-scholar': '🎓',
};

/** Today's goal, the three quests and the chest. */
function TodayPanel({today}: {today: TodayStatus}) {
  const total = today.quests.length;
  return (
    <section className="xp-card-today xpc-panel" aria-label="Today">
      <header className="xpc-head">
        <h3 className="xpc-title">Today’s quests</h3>
        <span className="xpc-goal" data-met={today.goal.met || undefined}>
          {today.goal.met ? '✓ ' : ''}
          {goalText(today.goal)}
        </span>
      </header>
      {total > 0 ? (
        <ul className="xpc-quests" aria-label="Daily quests">
          {today.quests.map(quest => {
            const done = quest.doneAt !== null;
            const pct = Math.round(Math.min(1, quest.progress / quest.target) * 100);
            return (
              <li key={quest.id} data-quest={quest.id} data-done={done} className="xpc-quest">
                <span className="xpc-quest-check" aria-hidden="true">
                  {done ? '✓' : ''}
                </span>
                <span className="xpc-quest-body">
                  <span className="xpc-quest-row">
                    <span className="xpc-quest-text">{questText(quest)}</span>
                    <span className="xpc-quest-count">
                      {Math.min(quest.progress, quest.target)}/{quest.target}
                    </span>
                  </span>
                  <span
                    className="xpc-bar xpc-bar-sm"
                    role="progressbar"
                    aria-label={questText(quest)}
                    aria-valuemin={0}
                    aria-valuemax={quest.target}
                    aria-valuenow={quest.progress}
                  >
                    <span style={{width: pct + '%'}} />
                  </span>
                </span>
              </li>
            );
          })}
          <li className="xp-card-chest xpc-chest" data-open={today.chestClaimed}>
            <span className="xpc-chest-icon" aria-hidden="true">
              {today.chestClaimed ? '✨' : '🎁'}
            </span>
            <span className="xpc-chest-text">
              {today.chestClaimed
                ? 'Chest opened. See you tomorrow!'
                : `${today.questsDone} of ${total} quests done: finish all to open the chest`}
            </span>
            <span className="xpc-pips" aria-hidden="true">
              {today.quests.map((q, i) => (
                <i key={q.id} data-on={i < today.questsDone || undefined} />
              ))}
            </span>
          </li>
        </ul>
      ) : (
        <p className="xpc-empty">Today’s quests appear once you open a lecture.</p>
      )}
    </section>
  );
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
  const [anchor, setAnchor] = useState<{top: number; left: number; width: number} | null>(null);
  const gain = useGain(xp.xp + xp.mastery);
  // Every page shows the badge, so this is where today's quests get planned (a no-op once planned).
  useEffect(() => {
    if (comfort.prefs.motivation) void ensureToday();
  }, [comfort.prefs.motivation]);
  useEffect(() => {
    if (!open) return;
    // The card is portalled to <body> so headers with their own stacking context cannot clip it.
    const place = () => {
      const rect = wrap.current?.getBoundingClientRect();
      // Keep the whole card inside the viewport: start from the badge's right edge, then clamp on both sides.
      // On a narrow window a fixed 22rem card anchored only by `right` ran off the left edge.
      if (!rect) return;
      const width = Math.min(352, innerWidth - 16);
      const left = Math.max(8, Math.min(rect.right - width, innerWidth - width - 8));
      setAnchor({top: rect.bottom + 8, left, width});
    };
    place();
    addEventListener('resize', place);
    addEventListener('scroll', place, true);
    const close = (event: Event) => {
      const target = event.target as Node;
      if (
        event instanceof KeyboardEvent
          ? event.key === 'Escape'
          : !wrap.current?.contains(target) && !card.current?.contains(target)
      )
        setOpen(false);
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
  // Hidden XP leaves a quiet chip in the header, so turning it back on is one click away (not only in Themes).
  if (!comfort.prefs.motivation)
    return (
      <button
        type="button"
        id="xp-show"
        title="Show XP, streaks and celebrations"
        onClick={() => comfort.updatePrefs({motivation: true}, {message: 'Celebrations and XP on'})}
        className="xp-show tw:flex tw:items-center tw:gap-1.5 tw:rounded-xl tw:border tw:border-dashed tw:border-line tw:bg-transparent tw:px-2.5 tw:py-1.5 tw:text-xs tw:font-semibold tw:text-muted tw:cursor-pointer tw:hover:border-accent tw:hover:text-accent"
      >
        <span aria-hidden="true">✦</span>
        <span className="xp-show-label">Show XP</span>
      </button>
    );
  const today = todayStatus(xp);
  const {level, into, span, ratio} = today.level;
  const {streak} = today;
  const rank = DEFAULT_COPY.ranks[today.rank.rank];
  // A brand-new learner has nothing to show yet; an empty "Lv 1" bar just looks broken.
  if (xp.xp === 0 && xp.mastery === 0 && !streak.current) return null;
  const label =
    `Level ${level}, ${into} of ${span} XP to the next level, rank ${rank}` +
    (streak.current ? `, ${streak.current}-day streak` + (streak.atRisk ? ' at risk' : '') : '') +
    (streak.freezes ? `, ${streak.freezes} ${streak.freezes === 1 ? 'freeze' : 'freezes'}` : '');
  return (
    <div ref={wrap} className="xp-badge tw:relative" data-gain={gain || undefined}>
      <button
        type="button"
        id="xp-badge"
        aria-expanded={open}
        aria-controls="xp-card"
        aria-label={label}
        title={label}
        onClick={() => {
          setOpen(value => !value);
          setConfirmReset(false);
        }}
        className="tw:flex tw:items-center tw:gap-2 tw:rounded-xl tw:border tw:border-solid tw:border-line tw:bg-surface tw:px-2.5 tw:py-1.5 tw:text-xs tw:font-bold tw:text-ink tw:cursor-pointer tw:hover:border-accent"
      >
        <span>
          <span className="xp-badge-lv">Lv </span>
          {level}
        </span>
        <span
          aria-hidden="true"
          className="xp-badge-bar tw:block tw:h-1.5 tw:w-10 tw:overflow-hidden tw:rounded-full tw:bg-canvas"
        >
          <span
            className="tw:block tw:h-full tw:rounded-full tw:bg-accent"
            style={{width: Math.round(ratio * 100) + '%'}}
          />
        </span>
        <span className="xp-badge-rank tw:font-semibold tw:text-muted">{rank}</span>
        {streak.current > 0 && (
          <span className="xp-badge-streak tw:text-accent" data-at-risk={streak.atRisk || undefined}>
            <span aria-hidden="true">🔥</span>
            {streak.current}
          </span>
        )}
        {streak.freezes > 0 && (
          <span className="xp-badge-freeze tw:text-muted">
            <span aria-hidden="true">❄</span>
            {streak.freezes}
          </span>
        )}
      </button>
      {open &&
        anchor &&
        createPortal(
          <div
            ref={card}
            id="xp-card"
            role="dialog"
            aria-label="Study progress"
            style={{top: anchor.top, left: anchor.left, width: anchor.width}}
            className="xp-card tw:fixed tw:z-[2147482000] tw:max-w-[calc(100vw-16px)] tw:max-h-[calc(100vh-80px)] tw:overflow-y-auto tw:text-left tw:text-ink"
          >
            <section className="xpc-hero" aria-label="Level and rank">
              <div
                className="xpc-ring"
                style={{'--p': Math.round(ratio * 100)} as CSSProperties}
                role="progressbar"
                aria-label="Progress to next level"
                aria-valuemin={0}
                aria-valuemax={span}
                aria-valuenow={into}
              >
                <span className="xpc-ring-inner">
                  <small>Level</small>
                  <b>{level}</b>
                </span>
              </div>
              <div className="xpc-hero-info">
                <span className="xpc-rank-chip">{rank}</span>
                <p className="xpc-hero-line">
                  <b>{span - into} XP</b> to level {level + 1}
                </p>
                <span
                  className="xpc-bar"
                  role="progressbar"
                  aria-label="Progress to next rank"
                  aria-valuemin={0}
                  aria-valuemax={today.rank.span || 1}
                  aria-valuenow={today.rank.span ? today.rank.into : 1}
                >
                  <span
                    style={{
                      width:
                        Math.round((today.rank.span ? Math.min(1, today.rank.into / today.rank.span) : 1) * 100) + '%',
                    }}
                  />
                </span>
                <p className="xpc-sub">
                  {today.rank.span ? `${today.rank.span - today.rank.into} mastery to next rank` : 'Top rank reached'}
                </p>
              </div>
            </section>

            <section
              className="xpc-streak"
              aria-label="Streak"
              data-at-risk={streak.atRisk || undefined}
              data-active={streak.current > 0 || undefined}
            >
              <span className="xpc-streak-flame" aria-hidden="true">
                🔥
              </span>
              <div className="xpc-streak-body">
                <p className="xp-card-streak xpc-streak-title" data-at-risk={streak.atRisk || undefined}>
                  {streakText(today)}
                  {streak.best > 1 && <span className="xpc-muted"> · best {streak.best}</span>}
                </p>
                <p className="xpc-sub">
                  {streak.freezes
                    ? `${streak.freezes} ${streak.freezes === 1 ? 'freeze' : 'freezes'} held: each covers one missed day.`
                    : 'Earn a freeze every 7 days of streak (hold up to 2).'}
                </p>
              </div>
              <span className="xpc-freezes" aria-hidden="true" title="Streak freezes">
                {[0, 1].map(i => (
                  <i key={i} data-on={i < streak.freezes || undefined}>
                    ❄
                  </i>
                ))}
              </span>
            </section>
            {today.repair && <p className="xp-card-repair xpc-repair">{repairText(today.repair)}</p>}

            <TodayPanel today={today} />

            <section className="xpc-panel" aria-label="Achievements">
              <header className="xpc-head">
                <h3 className="xpc-title">Achievements</h3>
                <span className="xpc-count">
                  {ACHIEVEMENT_IDS.filter(id => xp.achievements[id]).length}/{ACHIEVEMENT_IDS.length}
                </span>
              </header>
              <ul className="xpc-badges" aria-label="Achievements">
                {[...ACHIEVEMENT_IDS]
                  .sort((a, b) => Number(Boolean(xp.achievements[b])) - Number(Boolean(xp.achievements[a])))
                  .map(id => {
                    const done = Boolean(xp.achievements[id]);
                    const copy = DEFAULT_COPY.achievements[id];
                    return (
                      <li key={id} data-achievement={id} data-unlocked={done} className="xpc-badge" title={copy.detail}>
                        <span className="xpc-badge-icon" aria-hidden="true">
                          {done ? (ACHIEVEMENT_ICONS[id] ?? '★') : '🔒'}
                        </span>
                        <span className="xpc-badge-text">
                          <span className="xpc-badge-title">{copy.title}</span>
                          <span className="xpc-badge-detail">{copy.detail}</span>
                        </span>
                      </li>
                    );
                  })}
              </ul>
            </section>

            <footer className="xpc-foot">
              <span className="xpc-muted">🔒 Stored only on this device.</span>
              <span className="xpc-foot-actions">
                <button
                  type="button"
                  className="xpc-link"
                  onClick={() =>
                    comfort.updatePrefs(
                      {motivation: false},
                      {message: 'Celebrations and XP hidden. Turn them back on in Themes.'},
                    )
                  }
                >
                  Hide XP
                </button>
                <button
                  type="button"
                  className="xpc-link"
                  data-danger={confirmReset || undefined}
                  onClick={() => {
                    if (confirmReset) {
                      void resetProgress();
                      setConfirmReset(false);
                    } else setConfirmReset(true);
                  }}
                >
                  {confirmReset ? 'Confirm reset' : 'Reset progress'}
                </button>
              </span>
            </footer>
          </div>,
          document.body,
        )}
    </div>
  );
}
