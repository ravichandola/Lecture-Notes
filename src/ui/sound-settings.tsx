import {useReadingComfort} from './theme.ts';
import {themeButton} from './theme-gallery.tsx';
import {momentsFor} from './fx/moments-config.ts';
import {playThemeSound} from './fx/moments.ts';
import {SOUND_EVENTS, SOUND_PACK_IDS, SOUND_PACK_LABELS, configureSounds} from './fx/sound.ts';
import type {SoundCue, SoundEvent} from './fx/sound.ts';
import type {SoundPack} from './fx/moments-config.ts';

const EVENT_COPY: Record<SoundEvent, {icon: string; label: string; hint: string}> = {
  xp: {icon: '✨', label: 'XP gained', hint: 'Each card, quiz or note that earns XP'},
  reward: {icon: '🎁', label: 'Rewards', hint: 'Level up, chest, achievements, quests, daily goal'},
  complete: {icon: '🎓', label: 'Lecture complete', hint: 'Watching a lecture to the end'},
  milestone: {icon: '🏁', label: 'Watch milestones', hint: '25%, 50% and 75% watched'},
  click: {icon: '👆', label: 'Button clicks', hint: 'A soft tick on every press'},
};

const pct = (v: number) => Math.round(v * 100) + '%';

/**
 * Theme sound settings: master switch and volume, which pack plays (the theme's own or one everywhere),
 * and a switch, volume and preview for each kind of moment. Everything is synthesized, so nothing is copyrighted.
 */
export function SoundSettings({comfort}: {comfort: ReturnType<typeof useReadingComfort>}) {
  const {prefs, updatePrefs} = comfort;
  const themePack = momentsFor(document.documentElement.dataset.skin).sound;
  const preview = (cue: SoundCue, next = prefs) => {
    configureSounds({enabled: true, volume: next.soundVolume, pack: next.soundPack, events: next.soundEvents});
    playThemeSound(cue, {force: true});
  };
  const setEvent = (event: SoundEvent, patch: Partial<{on: boolean; volume: number}>, message = '') =>
    updatePrefs(prev => ({...prev, soundEvents: {...prev.soundEvents, [event]: {...prev.soundEvents[event], ...patch}}}), {message});

  return <div className="sound-settings tw:mt-3 tw:rounded-2xl tw:border tw:border-solid tw:border-line tw:p-3">
    <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-x-4 tw:gap-y-2">
      <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm tw:font-semibold tw:text-ink tw:cursor-pointer">
        <input type="checkbox" id="theme-sounds" checked={prefs.sounds} className="tw:accent-accent"
          onChange={event => updatePrefs({sounds: event.currentTarget.checked},
            {message: event.currentTarget.checked ? 'Theme sounds on' : 'Theme sounds off'})} />
        🔊 Theme sounds
      </label>
      {prefs.sounds && <>
        <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm tw:text-muted">
          Master
          <input type="range" id="theme-sound-volume" min={0} max={100} step={5}
            value={Math.round(prefs.soundVolume * 100)} className="tw:accent-accent tw:w-28"
            aria-valuetext={pct(prefs.soundVolume)}
            onChange={event => updatePrefs({soundVolume: Number(event.currentTarget.value) / 100})}
            onPointerUp={() => preview('reward')} />
          <span className="tw:w-9 tw:text-xs tw:tabular-nums">{pct(prefs.soundVolume)}</span>
        </label>
        <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm tw:text-muted">
          Style
          <select id="theme-sound-pack" value={prefs.soundPack} className="tw:rounded-lg tw:border tw:border-solid tw:border-line tw:bg-surface tw:px-2 tw:py-1 tw:text-sm tw:text-ink"
            onChange={event => {
              const soundPack = event.currentTarget.value as SoundPack | 'theme';
              updatePrefs({soundPack}, {message: 'Sound style: ' + (soundPack === 'theme' ? 'match theme' : SOUND_PACK_LABELS[soundPack])});
              preview('reward', {...prefs, soundPack});
            }}>
            <option value="theme">Match theme ({SOUND_PACK_LABELS[themePack]})</option>
            {SOUND_PACK_IDS.map(pack => <option key={pack} value={pack}>{SOUND_PACK_LABELS[pack]}</option>)}
          </select>
        </label>
      </>}
    </div>
    {prefs.sounds && <ul className="tw:mt-3 tw:mb-0 tw:grid tw:list-none tw:gap-1.5 tw:p-0" aria-label="Sound for each moment">
      {SOUND_EVENTS.map(event => {
        const setting = prefs.soundEvents[event];
        const copy = EVENT_COPY[event];
        return <li key={event} data-sound-event={event} data-on={setting.on}
          className={'tw:flex tw:flex-wrap tw:items-center tw:gap-x-3 tw:gap-y-1 tw:rounded-xl tw:px-2.5 tw:py-2 tw:bg-canvas ' + (setting.on ? '' : 'tw:opacity-60')}>
          <label className="tw:flex tw:min-w-0 tw:flex-1 tw:items-center tw:gap-2 tw:cursor-pointer">
            <input type="checkbox" checked={setting.on} className="tw:accent-accent" id={'theme-sound-' + event}
              onChange={e => setEvent(event, {on: e.currentTarget.checked}, `${copy.label} sound ${e.currentTarget.checked ? 'on' : 'off'}`)} />
            <span aria-hidden="true" className="tw:text-base">{copy.icon}</span>
            <span className="tw:flex tw:min-w-0 tw:flex-col">
              <span className="tw:text-sm tw:font-semibold tw:text-ink">{copy.label}</span>
              <span className="tw:text-xs tw:text-muted">{copy.hint}</span>
            </span>
          </label>
          <input type="range" min={0} max={100} step={5} value={Math.round(setting.volume * 100)} disabled={!setting.on}
            aria-label={copy.label + ' volume'} aria-valuetext={pct(setting.volume)} className="tw:accent-accent tw:w-24"
            onChange={e => setEvent(event, {volume: Number(e.currentTarget.value) / 100})}
            onPointerUp={() => preview(event)} />
          <span className="tw:w-9 tw:text-xs tw:text-muted tw:tabular-nums">{pct(setting.volume)}</span>
          <button type="button" className={themeButton + ' tw:px-2 tw:py-1 tw:text-xs'} aria-label={'Play ' + copy.label + ' sound'}
            onClick={() => preview(event)}>▶</button>
        </li>;
      })}
    </ul>}
    {prefs.sounds && <p className="tw:mt-2 tw:mb-0 tw:text-xs tw:text-muted">Sounds are generated on your device: no audio files, nothing copyrighted.</p>}
  </div>;
}
