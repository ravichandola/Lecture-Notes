import {useEffect, useRef, useState} from 'react';
import type {CSSProperties} from 'react';
import {createPortal} from 'react-dom';
import {THEME_CATEGORIES, THEME_SKINS, getThemeSkin, skinTokens} from './theme-skins.ts';
import type {SkinId} from './theme-skins.ts';
import {monthKey, resolveSkin, seasonalTheme} from './seasonal-calendar.ts';
import {useReadingComfort} from './theme.ts';
import {EFFECTS_MODES, SOUND_VOLUMES} from './reading-prefs.ts';
import {configureSounds} from './fx/sound.ts';
import {playThemeSound} from './fx/moments.ts';

const buttonShape = 'tw:rounded-xl tw:border tw:border-solid tw:px-3 tw:py-2 tw:text-sm tw:font-semibold tw:cursor-pointer tw:focus-visible:outline-2 tw:focus-visible:outline-accent tw:disabled:opacity-50';
export const themeButton = buttonShape + ' tw:border-line tw:bg-surface tw:text-ink tw:hover:border-accent';
/** Filled accent button. Kept separate so surface/ink utilities never compete with accent/on-accent. */
const primaryButton = buttonShape + ' tw:border-accent tw:bg-accent tw:text-on-accent tw:hover:opacity-90';

export function ThemeGallery({comfort}: {comfort: ReturnType<typeof useReadingComfort>}) {
  const {prefs, updatePrefs} = comfort;
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState('All');
  const [previewId, setPreviewId] = useState<SkinId>('scholar-ascent');
  const [today, setToday] = useState(() => new Date());
  const active = resolveSkin(prefs, today);
  const preview = getThemeSkin(previewId)!;
  const season = seasonalTheme(today, prefs.seasonalSkip);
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
  return <>
    <button type="button" id="theme-studio-open" className={themeButton} onClick={show}>✦ Themes</button>
    {createPortal(<dialog ref={dialog} id="theme-studio" aria-labelledby="theme-studio-title"
      onClose={() => setOpen(false)}
      className="tw:m-auto tw:box-border tw:w-[min(880px,calc(100%-24px))] tw:max-h-[90dvh] tw:overflow-y-auto tw:rounded-3xl tw:border tw:border-solid tw:border-line tw:bg-canvas tw:p-5 tw:text-ink tw:shadow-2xl tw:backdrop:bg-black/70 tw:sm:p-7">
      <div className="tw:flex tw:items-start tw:justify-between tw:gap-3">
        <div><p className="tw:m-0 tw:text-xs tw:font-bold tw:tracking-widest tw:text-accent">MAKE ROOM FOR FOCUS</p>
          <h2 id="theme-studio-title" className="tw:my-2 tw:text-2xl tw:font-bold tw:text-ink">Theme Studio</h2>
          <p className="tw:mt-0 tw:text-sm tw:text-muted">19 worlds. One study space. Synced across NoteStream.</p></div>
        <button type="button" className={themeButton} aria-label="Close Theme Studio" onClick={() => dialog.current?.close()}>✕</button>
      </div>
      <div className="tw:my-4 tw:flex tw:flex-wrap tw:items-center tw:gap-2" aria-label="Theme mode">
        <button type="button" className={themeButton} aria-pressed={prefs.seasonal} onClick={() => updatePrefs({seasonal: !prefs.seasonal, seasonalPinned: false, seasonalSkip: null})}>Seasonal Auto {prefs.seasonal ? '✓' : ''}</button>
        <button type="button" className={themeButton} disabled={!active} aria-pressed={prefs.seasonalPinned}
          onClick={() => updatePrefs({skin: active, seasonalPinned: !prefs.seasonalPinned})}>{prefs.seasonalPinned ? 'Unpin theme' : 'Pin current theme'}</button>
        {prefs.seasonal && !prefs.seasonalPinned && <button type="button" className={themeButton} onClick={() => updatePrefs({seasonalSkip: prefs.seasonalSkip === monthKey(today) ? null : monthKey(today)})}>{prefs.seasonalSkip === monthKey(today) ? 'Undo month skip' : 'Skip this month'}</button>}
        <span className="tw:text-sm tw:text-muted" role="status">{prefs.seasonalPinned ? 'Pinned · ' : prefs.seasonal ? 'Seasonal · ' : 'Current · '}{getThemeSkin(active)?.name ?? comfort.resolvedTheme}</span>
      </div>
      {prefs.seasonal && <p className="tw:text-sm tw:text-accent">{today.toLocaleString(undefined, {month: 'long'})} · {season.spirit}</p>}
      <div className="tw:mb-4 tw:flex tw:flex-wrap tw:gap-2" role="group" aria-label="Theme categories">
        {['All', ...THEME_CATEGORIES].map(item => <button type="button" key={item} className={themeButton + ' tw:aria-pressed:border-accent tw:aria-pressed:text-accent'} aria-pressed={category === item} onClick={() => setCategory(item)}>{item}</button>)}
      </div>
      <div className="tw:grid tw:gap-4 tw:md:grid-cols-[1fr_240px]">
        <div className="tw:grid tw:grid-cols-2 tw:content-start tw:gap-2 tw:sm:grid-cols-3" aria-label="Theme gallery">
          {THEME_SKINS.filter(skin => category === 'All' || skin.category === category).map(skin => <button
            type="button" key={skin.id} data-theme-card={skin.id} aria-label={`Preview ${skin.name}`} aria-pressed={previewId === skin.id}
            className={themeButton + ' tw:min-w-0 tw:p-3 tw:text-left tw:aria-pressed:border-accent tw:aria-pressed:outline-1 tw:aria-pressed:outline-accent'}
            onClick={() => setPreviewId(skin.id)}>
            <span className="tw:mb-2 tw:flex tw:h-8 tw:overflow-hidden tw:rounded-lg" aria-hidden="true">
              {[skin.canvas, skin.surface, skin.accent, skin.secondary].map((color, index) => <span key={index} className="tw:flex-1" style={{backgroundColor: color}} />)}
            </span>
            <span className="tw:block tw:text-xs tw:font-bold">{skin.name}{active === skin.id ? ' ✓' : ''}</span>
          </button>)}
        </div>
        <section aria-label="Live theme preview" data-theme="dark" style={skinTokens(preview) as CSSProperties}
          className="tw:flex tw:flex-col tw:gap-3 tw:self-start tw:rounded-2xl tw:border tw:border-solid tw:border-line tw:bg-surface tw:p-4 tw:text-ink">
          <span className="tw:text-xs tw:font-semibold tw:tracking-widest tw:text-accent">LIVE PREVIEW</span>
          <strong className="tw:text-lg tw:text-ink">{preview.name}</strong>
          <span className="tw:text-xs tw:text-muted">{preview.description}</span>
          <div className="tw:rounded-xl tw:bg-canvas tw:p-3">
            <p className="tw:m-0 tw:font-semibold tw:text-ink">One chapter at a time.</p>
            <p className="tw:mb-0 tw:text-sm tw:text-muted">A clear space for your next breakthrough.</p>
            <div className="tw:mt-3 tw:h-1 tw:rounded-full tw:bg-accent" />
          </div>
          <button id="theme-apply" type="button" className={primaryButton}
            onClick={() => updatePrefs({skin: preview.id, seasonal: false, seasonalPinned: false}, {message: `${preview.name} applied`})}>Apply {preview.name}</button>
        </section>
      </div>
      <div className="tw:mt-5 tw:flex tw:flex-wrap tw:items-center tw:gap-2">
        <span className="tw:text-sm tw:text-muted">Classic appearance</span>
        {(['auto', 'light', 'sepia', 'dark'] as const).map(mode => <button key={mode} type="button" className={themeButton} aria-pressed={!active && prefs.theme === mode} onClick={() => comfort.setThemeMode(mode)}>{mode[0].toUpperCase() + mode.slice(1)}</button>)}
        <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm tw:text-ink"><input type="checkbox" checked={prefs.reduceMotion} onChange={e => comfort.setReduceMotion(e.target.checked)} />Reduce motion</label>
      </div>
      <div className="tw:mt-3 tw:flex tw:flex-wrap tw:items-center tw:gap-2" role="group" aria-labelledby="theme-effects-label">
        <span id="theme-effects-label" className="tw:text-sm tw:text-muted">Theme effects</span>
        {EFFECTS_MODES.map(mode => <button key={mode} type="button" data-effects={mode} className={themeButton + ' tw:aria-pressed:border-accent tw:aria-pressed:text-accent'}
          aria-pressed={prefs.effects === mode}
          onClick={() => updatePrefs({effects: mode}, {message: `Theme effects ${mode === 'off' ? 'off' : 'set to ' + mode[0].toUpperCase() + mode.slice(1)}`})}>
          {mode[0].toUpperCase() + mode.slice(1)}</button>)}
        {prefs.effects !== 'off' && comfort.motionReduced && <span className="tw:text-sm tw:text-muted">Reduced motion is on, so themes show a still scene.</span>}
      </div>
      <div className="tw:mt-3 tw:flex tw:flex-wrap tw:items-center tw:gap-x-4 tw:gap-y-2">
        <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm tw:text-ink tw:cursor-pointer">
          <input type="checkbox" id="theme-motivation" checked={prefs.motivation} className="tw:accent-accent"
            onChange={event => updatePrefs({motivation: event.currentTarget.checked},
              {message: event.currentTarget.checked ? 'Milestone celebrations on' : 'Milestone celebrations off'})} />
          Milestone celebrations
        </label>
        <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm tw:text-ink tw:cursor-pointer">
          <input type="checkbox" id="theme-sounds" checked={prefs.sounds} className="tw:accent-accent"
            onChange={event => updatePrefs({sounds: event.currentTarget.checked},
              {message: event.currentTarget.checked ? 'Theme sounds on' : 'Theme sounds off'})} />
          Theme sounds
        </label>
        {prefs.sounds && <>
          <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm tw:text-muted">
            Volume
            <input type="range" id="theme-sound-volume" min={0} max={SOUND_VOLUMES.length - 1} step={1}
              value={Math.max(0, SOUND_VOLUMES.indexOf(prefs.soundVolume))} className="tw:accent-accent"
              aria-valuetext={Math.round(prefs.soundVolume * 100) + '%'}
              onChange={event => updatePrefs({soundVolume: SOUND_VOLUMES[Number(event.currentTarget.value)]})} />
          </label>
          <button type="button" className={themeButton} onClick={() => {
            configureSounds({enabled: true, volume: prefs.soundVolume});
            playThemeSound('milestone', {force: true});
          }}>Test sound</button>
        </>}
      </div>
      <p role="status" aria-live="polite" className="tw:mb-0 tw:text-sm tw:text-accent">{comfort.announcement}</p>
    </dialog>, document.body)}
  </>;
}
