import {useEffect, useRef, useState} from 'react';
import type {CSSProperties} from 'react';
import {createPortal} from 'react-dom';
import {OFFERED_SKINS, THEME_CATEGORIES, getThemeSkin, skinTokens} from './theme-skins.ts';
import type {SkinId} from './theme-skins.ts';
import {manualSkin, monthKey, resolveActiveSkin, seasonalTheme, usableSkin} from './seasonal-calendar.ts';
import {accountOrigin} from '../../backend/platform/cloud/workspace.ts';
import {useReadingComfort} from './theme.ts';
import {EFFECTS_MODES} from './reading-prefs.ts';
import {SoundSettingsPanel} from '../audio/sound-settings.tsx';
import {ThemeArtwork, THEME_IDENTITIES} from './fx/theme-artwork.tsx';
import {themeSoundPack} from './fx/moments.ts';

const buttonShape =
  'tw:rounded-xl tw:border tw:border-solid tw:px-3 tw:py-2 tw:text-sm tw:font-semibold tw:cursor-pointer tw:focus-visible:outline-2 tw:focus-visible:outline-accent tw:disabled:opacity-50';
export const themeButton = buttonShape + ' tw:border-line tw:bg-surface tw:text-ink tw:hover:border-accent';
/** Filled accent button. Kept separate so surface/ink utilities never compete with accent/on-accent. */
const primaryButton = buttonShape + ' tw:border-accent tw:bg-accent tw:text-on-accent tw:hover:opacity-90';

export function ThemeGallery({comfort}: {comfort: ReturnType<typeof useReadingComfort>}) {
  const {prefs, updatePrefs, lockedThemes} = comfort;
  // A workspace theme the user has not bought is ignored altogether.
  const assignment = comfort.assignment && !lockedThemes.includes(comfort.assignment.skin) ? comfort.assignment : null;
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState<SkinId | null>(null);
  const [replay, setReplay] = useState(0);
  const [category, setCategory] = useState('All');
  const [previewId, setPreviewId] = useState<SkinId>('scholar-ascent');
  const [today, setToday] = useState(() => new Date());
  const active = resolveActiveSkin(prefs, assignment, today, undefined, lockedThemes);
  // A locked workspace theme cannot be changed here; previews stay browsable.
  const locked = Boolean(assignment?.locked);
  const assignedName = getThemeSkin(assignment?.skin)?.name;
  const followingWorkspace =
    Boolean(assignment) &&
    active === assignment?.skin &&
    (locked || (!manualSkin(prefs, undefined, lockedThemes) && !prefs.classic));
  const preview = getThemeSkin(previewId)!;
  const previewNeedsPro = lockedThemes.includes(preview.id);
  const season = seasonalTheme(today, prefs.seasonalSkip);
  // A pin on a skin this build hides, or the user has not bought, does not count.
  const pinned = prefs.seasonalPinned && Boolean(usableSkin(prefs.skin, lockedThemes));
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => setToday(new Date()), 60_000);
    return () => clearInterval(timer);
  }, [open]);
  function show() {
    setPreviewId(active ?? 'scholar-ascent');
    setToday(new Date());
    setOpen(true);
    dialog.current?.showModal();
  }
  return (
    <>
      <button
        type="button"
        id="theme-studio-open"
        className={themeButton}
        onClick={show}
        aria-label="Themes"
        title="Themes"
      >
        <span aria-hidden="true">✦</span> <span className="theme-button-label">Themes</span>
      </button>
      {createPortal(
        <dialog
          ref={dialog}
          id="theme-studio"
          aria-labelledby="theme-studio-title"
          onClose={() => setOpen(false)}
          className="tw:m-auto tw:box-border tw:w-[min(1040px,calc(100%-24px))] tw:max-h-[90dvh] tw:overflow-y-auto tw:rounded-3xl tw:border tw:border-solid tw:border-line tw:bg-canvas tw:p-5 tw:text-ink tw:shadow-2xl tw:backdrop:bg-black/70 tw:sm:p-7"
        >
          <div className="tw:flex tw:items-start tw:justify-between tw:gap-3">
            <div>
              <p className="tw:m-0 tw:text-xs tw:font-bold tw:tracking-widest tw:text-accent">MAKE ROOM FOR FOCUS</p>
              <h2 id="theme-studio-title" className="tw:my-2 tw:text-2xl tw:font-bold tw:text-ink">
                Theme Studio
              </h2>
              <p className="tw:mt-0 tw:text-sm tw:text-muted">
                {OFFERED_SKINS.length} worlds. One study space. Synced across NoteStream.
              </p>
            </div>
            <button
              type="button"
              className={themeButton}
              aria-label="Close Theme Studio"
              onClick={() => dialog.current?.close()}
            >
              ✕
            </button>
          </div>
          <div className="tw:my-4 tw:flex tw:flex-wrap tw:items-center tw:gap-2" aria-label="Theme mode">
            <button
              type="button"
              className={themeButton}
              disabled={locked}
              aria-pressed={prefs.seasonal}
              onClick={() => updatePrefs({seasonal: !prefs.seasonal, seasonalPinned: false, seasonalSkip: null})}
            >
              Seasonal Auto {prefs.seasonal ? '✓' : ''}
            </button>
            <button
              type="button"
              className={themeButton}
              disabled={locked || !active || (previewNeedsPro && !pinned)}
              aria-pressed={pinned}
              onClick={() => updatePrefs({skin: active, seasonalPinned: !pinned})}
            >
              {pinned ? 'Unpin theme' : 'Pin current theme'}
            </button>
            {prefs.seasonal && !pinned && !locked && (
              <button
                type="button"
                className={themeButton}
                onClick={() =>
                  updatePrefs({seasonalSkip: prefs.seasonalSkip === monthKey(today) ? null : monthKey(today)})
                }
              >
                {prefs.seasonalSkip === monthKey(today) ? 'Undo month skip' : 'Skip this month'}
              </button>
            )}
            <span className="tw:text-sm tw:text-muted" role="status">
              {followingWorkspace
                ? 'Workspace · '
                : pinned
                  ? 'Pinned · '
                  : prefs.seasonal
                    ? 'Seasonal · '
                    : 'Current · '}
              {getThemeSkin(active)?.name ?? comfort.resolvedTheme}
            </span>
          </div>
          {assignment &&
            assignedName &&
            (locked ? (
              <p id="theme-workspace-note" className="tw:text-sm tw:text-ink">
                Your workspace set this theme: {assignedName}. Reading comfort settings below still apply.
              </p>
            ) : (
              <p
                id="theme-workspace-note"
                className="tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:text-sm tw:text-muted"
              >
                Your workspace suggests {assignedName}.
                {!followingWorkspace && (
                  <button
                    type="button"
                    className={themeButton}
                    onClick={() =>
                      updatePrefs(
                        {skin: null, classic: false, seasonal: false, seasonalPinned: false, seasonalSkip: null},
                        {message: `${assignedName} applied`},
                      )
                    }
                  >
                    Use {assignedName}
                  </button>
                )}
              </p>
            ))}
          {prefs.seasonal && !followingWorkspace && (
            <p className="tw:text-sm tw:text-accent">
              {today.toLocaleString(undefined, {month: 'long'})} · {season.spirit}
            </p>
          )}
          <div className="tw:mb-4 tw:flex tw:flex-wrap tw:gap-2" role="group" aria-label="Theme categories">
            {['All', ...THEME_CATEGORIES].map(item => (
              <button
                type="button"
                key={item}
                className={themeButton + ' tw:aria-pressed:border-accent tw:aria-pressed:text-accent'}
                aria-pressed={category === item}
                onClick={() => setCategory(item)}
              >
                {item}
              </button>
            ))}
          </div>
          <div className="tw:grid tw:gap-4 tw:md:grid-cols-[1fr_380px]">
            <div
              className="tw:grid tw:grid-cols-2 tw:content-start tw:gap-2 tw:sm:grid-cols-3"
              aria-label="Theme gallery"
            >
              {OFFERED_SKINS.filter(skin => category === 'All' || skin.category === category).map(skin => (
                <button
                  type="button"
                  key={skin.id}
                  data-theme-card={skin.id}
                  aria-label={`Preview ${skin.name}${lockedThemes.includes(skin.id) ? ', Pro theme' : ''}`}
                  aria-pressed={previewId === skin.id}
                  className={
                    themeButton +
                    ' tw:min-w-0 tw:p-3 tw:text-left tw:aria-pressed:border-accent tw:aria-pressed:outline-1 tw:aria-pressed:outline-accent'
                  }
                  onMouseEnter={() => setHovered(skin.id)}
                  onMouseLeave={() => setHovered(null)}
                  onFocus={() => setHovered(skin.id)}
                  onBlur={() => setHovered(null)}
                  onClick={() => setPreviewId(skin.id)}
                >
                  <span
                    className="theme-scene-thumb"
                    style={{'--art-canvas': skin.canvas, '--art-theme-accent': skin.accent} as CSSProperties}
                  >
                    {open && (
                      <ThemeArtwork
                        skin={skin.id}
                        animated={hovered === skin.id && prefs.effects !== 'off' && !comfort.motionReduced}
                      />
                    )}
                  </span>
                  <span className="tw:block tw:text-xs tw:font-bold">
                    {skin.name}
                    {active === skin.id ? ' ✓' : ''}
                  </span>
                  {lockedThemes.includes(skin.id) && (
                    <span
                      data-theme-pro
                      className="tw:mt-1 tw:inline-flex tw:items-center tw:gap-1 tw:rounded-full tw:border tw:border-solid tw:border-line tw:px-2 tw:text-xs tw:text-muted"
                    >
                      <svg aria-hidden="true" viewBox="0 0 16 16" width="10" height="10" fill="currentColor">
                        <path d="M5 7V5a3 3 0 0 1 6 0v2h1v7H4V7zm1.5 0h3V5a1.5 1.5 0 0 0-3 0z" />
                      </svg>
                      Pro
                    </span>
                  )}
                </button>
              ))}
            </div>
            <section
              aria-label="Live theme preview"
              data-theme="dark"
              style={skinTokens(preview) as CSSProperties}
              className="theme-preview-panel tw:flex tw:flex-col tw:gap-3 tw:self-start tw:rounded-2xl tw:border tw:border-solid tw:border-line tw:bg-surface tw:p-4 tw:text-ink"
            >
              <span className="tw:text-xs tw:font-semibold tw:tracking-widest tw:text-accent">LIVE PREVIEW</span>
              <div
                className="theme-scene-preview"
                style={{'--art-canvas': preview.canvas, '--art-theme-accent': preview.accent} as CSSProperties}
              >
                {open && (
                  <ThemeArtwork
                    key={`${preview.id}:${replay}`}
                    skin={preview.id}
                    animated={prefs.effects !== 'off' && !comfort.motionReduced}
                  />
                )}
              </div>
              <strong className="tw:text-lg tw:text-ink">{preview.name}</strong>
              <span className="tw:text-xs tw:text-muted">{preview.description}</span>
              <p className="theme-preview-caption">{THEME_IDENTITIES[preview.id].subject}</p>
              <p className="theme-preview-caption">{THEME_IDENTITIES[preview.id].motion}</p>
              <button
                type="button"
                className={themeButton + ' theme-art-replay'}
                disabled={prefs.effects === 'off' || comfort.motionReduced}
                onClick={() => setReplay(value => value + 1)}
              >
                Replay animation
              </button>
              <div className="tw:rounded-xl tw:bg-canvas tw:p-3">
                <p className="tw:m-0 tw:font-semibold tw:text-ink">One chapter at a time.</p>
                <p className="tw:mb-0 tw:text-sm tw:text-muted">A clear space for your next breakthrough.</p>
                <div className="tw:mt-3 tw:h-1 tw:rounded-full tw:bg-accent" />
              </div>
              {previewNeedsPro && (
                <p id="theme-pro-note" className="tw:m-0 tw:text-sm tw:text-ink">
                  {preview.name} is part of Pro.
                  {accountOrigin && (
                    <>
                      {' '}
                      <a href={accountOrigin} target="_blank" rel="noopener noreferrer" className="tw:text-accent">
                        Manage account and subscription ↗
                      </a>
                    </>
                  )}
                </p>
              )}
              <button
                id="theme-apply"
                type="button"
                className={primaryButton}
                disabled={locked || previewNeedsPro}
                onClick={() =>
                  updatePrefs(
                    {skin: preview.id, seasonal: false, seasonalPinned: false},
                    {message: `${preview.name} applied`},
                  )
                }
              >
                Apply {preview.name}
              </button>
            </section>
          </div>
          <div className="tw:mt-5 tw:flex tw:flex-wrap tw:items-center tw:gap-2">
            <span className="tw:text-sm tw:text-muted">Classic appearance</span>
            {(['auto', 'light', 'sepia', 'dark', 'ember'] as const).map(mode => (
              <button
                key={mode}
                type="button"
                className={themeButton}
                disabled={locked}
                aria-pressed={!active && prefs.theme === mode}
                onClick={() => comfort.setThemeMode(mode)}
              >
                {mode[0].toUpperCase() + mode.slice(1)}
              </button>
            ))}
            <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm tw:text-ink">
              <input
                type="checkbox"
                checked={prefs.reduceMotion}
                onChange={e => comfort.setReduceMotion(e.target.checked)}
              />
              Reduce motion
            </label>
          </div>
          <div
            className="tw:mt-3 tw:flex tw:flex-wrap tw:items-center tw:gap-2"
            role="group"
            aria-labelledby="theme-effects-label"
          >
            <span id="theme-effects-label" className="tw:text-sm tw:text-muted">
              Theme effects
            </span>
            {EFFECTS_MODES.map(mode => (
              <button
                key={mode}
                type="button"
                data-effects={mode}
                className={themeButton + ' tw:aria-pressed:border-accent tw:aria-pressed:text-accent'}
                aria-pressed={prefs.effects === mode}
                onClick={() =>
                  updatePrefs(
                    {effects: mode},
                    {
                      message: `Theme effects ${mode === 'off' ? 'off' : 'set to ' + mode[0].toUpperCase() + mode.slice(1)}`,
                    },
                  )
                }
              >
                {mode[0].toUpperCase() + mode.slice(1)}
              </button>
            ))}
            {prefs.effects !== 'off' && comfort.motionReduced && (
              <span className="tw:text-sm tw:text-muted">Reduced motion is on, so themes show a still scene.</span>
            )}
          </div>
          <div className="tw:mt-3 tw:flex tw:flex-wrap tw:items-center tw:gap-x-4 tw:gap-y-2">
            <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm tw:text-ink tw:cursor-pointer">
              <input
                type="checkbox"
                id="theme-motivation"
                checked={prefs.motivation}
                className="tw:accent-accent"
                onChange={event =>
                  updatePrefs(
                    {motivation: event.currentTarget.checked},
                    {message: event.currentTarget.checked ? 'Celebrations and XP on' : 'Celebrations and XP hidden'},
                  )
                }
              />
              Celebrations &amp; XP
            </label>
          </div>
          <SoundSettingsPanel
            settings={prefs.sound}
            themePack={themeSoundPack()}
            buttonClassName={themeButton}
            onChange={(sound, message) => updatePrefs({sound}, {message})}
          />
          <p role="status" aria-live="polite" className="tw:mb-0 tw:text-sm tw:text-accent">
            {comfort.announcement}
          </p>
        </dialog>,
        document.body,
      )}
    </>
  );
}
