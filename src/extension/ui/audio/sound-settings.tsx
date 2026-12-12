import type {SoundCue, SoundEvent, SoundEventSetting, SoundPack, SoundSettings} from './types.ts';
import {SOUND_EVENTS} from './settings.ts';
import {SOUND_PACK_IDS, SOUND_PACK_LABELS} from './voices.ts';
import {playCue} from './player.ts';

/**
 * The sound settings panel. Driven entirely by props: it reads `settings`, reports changes through
 * `onChange` and never touches storage, themes or prefs. The host decides where settings live.
 * Kept out of index.ts so the pure layer stays importable without React (node tests).
 */
export interface SoundSettingsPanelProps {
  settings: SoundSettings;
  /** The active theme's pack, played when `settings.pack` is 'theme'. */
  themePack: SoundPack;
  /** `message` is a short status line the host may announce (e.g. "Rewards sound off"). */
  onChange: (next: SoundSettings, message?: string) => void;
  /** Extra classes for the small ▶ buttons, to match the host's button style. */
  buttonClassName?: string;
}

const EVENT_COPY: Record<SoundEvent, {icon: string; label: string; hint: string}> = {
  xp: {icon: '✨', label: 'XP gained', hint: 'Each card, quiz or note that earns XP'},
  reward: {icon: '🎁', label: 'Rewards', hint: 'Level up, chest, achievements, quests, daily goal'},
  complete: {icon: '🎓', label: 'Lecture complete', hint: 'Watching a lecture to the end'},
  milestone: {icon: '🏁', label: 'Watch milestones', hint: '25%, 50% and 75% watched'},
  click: {icon: '👆', label: 'Button clicks', hint: 'A soft tick on every press'},
};
/** The cue each settings row previews. */
const EVENT_PREVIEW: Record<SoundEvent, SoundCue> = {
  xp: 'xp',
  reward: 'reward',
  complete: 'complete',
  milestone: 'milestone',
  click: 'click',
};

const pct = (v: number) => Math.round(v * 100) + '%';

export function SoundSettingsPanel({settings, themePack, onChange, buttonClassName = ''}: SoundSettingsPanelProps) {
  const preview = (cue: SoundCue, next = settings) => playCue(cue, {themePack, preview: true, settings: next});
  const setEvent = (event: SoundEvent, patch: Partial<SoundEventSetting>, message?: string) =>
    onChange({...settings, events: {...settings.events, [event]: {...settings.events[event], ...patch}}}, message);

  return (
    <div className="sound-settings tw:mt-3 tw:rounded-2xl tw:border tw:border-solid tw:border-line tw:p-3">
      <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-x-4 tw:gap-y-2">
        <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm tw:font-semibold tw:text-ink tw:cursor-pointer">
          <input
            type="checkbox"
            id="theme-sounds"
            checked={settings.enabled}
            className="tw:accent-accent"
            onChange={e =>
              onChange(
                {...settings, enabled: e.currentTarget.checked},
                e.currentTarget.checked ? 'Theme sounds on' : 'Theme sounds off',
              )
            }
          />
          🔊 Theme sounds
        </label>
        {settings.enabled && (
          <>
            <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm tw:text-muted">
              Master
              <input
                type="range"
                id="theme-sound-volume"
                min={0}
                max={100}
                step={5}
                value={Math.round(settings.volume * 100)}
                className="tw:accent-accent tw:w-28"
                aria-valuetext={pct(settings.volume)}
                onChange={e => onChange({...settings, volume: Number(e.currentTarget.value) / 100})}
                onPointerUp={() => preview('reward')}
              />
              <span className="tw:w-9 tw:text-xs tw:tabular-nums">{pct(settings.volume)}</span>
            </label>
            <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm tw:text-muted">
              Style
              <select
                id="theme-sound-pack"
                value={settings.pack}
                className="tw:rounded-lg tw:border tw:border-solid tw:border-line tw:bg-surface tw:px-2 tw:py-1 tw:text-sm tw:text-ink"
                onChange={e => {
                  const next = {...settings, pack: e.currentTarget.value as SoundPack | 'theme'};
                  onChange(
                    next,
                    'Sound style: ' + (next.pack === 'theme' ? 'match theme' : SOUND_PACK_LABELS[next.pack]),
                  );
                  preview('reward', next);
                }}
              >
                <option value="theme">Match theme ({SOUND_PACK_LABELS[themePack]})</option>
                {SOUND_PACK_IDS.map(pack => (
                  <option key={pack} value={pack}>
                    {SOUND_PACK_LABELS[pack]}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
      {settings.enabled && (
        <ul className="tw:mt-3 tw:mb-0 tw:grid tw:list-none tw:gap-1.5 tw:p-0" aria-label="Sound for each moment">
          {SOUND_EVENTS.map(event => {
            const row = settings.events[event];
            const copy = EVENT_COPY[event];
            return (
              <li
                key={event}
                data-sound-event={event}
                data-on={row.on}
                className={
                  'tw:flex tw:flex-wrap tw:items-center tw:gap-x-3 tw:gap-y-1 tw:rounded-xl tw:px-2.5 tw:py-2 tw:bg-canvas ' +
                  (row.on ? '' : 'tw:opacity-60')
                }
              >
                <label className="tw:flex tw:min-w-0 tw:flex-1 tw:items-center tw:gap-2 tw:cursor-pointer">
                  <input
                    type="checkbox"
                    checked={row.on}
                    className="tw:accent-accent"
                    id={'theme-sound-' + event}
                    onChange={e =>
                      setEvent(
                        event,
                        {on: e.currentTarget.checked},
                        `${copy.label} sound ${e.currentTarget.checked ? 'on' : 'off'}`,
                      )
                    }
                  />
                  <span aria-hidden="true" className="tw:text-base">
                    {copy.icon}
                  </span>
                  <span className="tw:flex tw:min-w-0 tw:flex-col">
                    <span className="tw:text-sm tw:font-semibold tw:text-ink">{copy.label}</span>
                    <span className="tw:text-xs tw:text-muted">{copy.hint}</span>
                  </span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(row.volume * 100)}
                  disabled={!row.on}
                  aria-label={copy.label + ' volume'}
                  aria-valuetext={pct(row.volume)}
                  className="tw:accent-accent tw:w-24"
                  onChange={e => setEvent(event, {volume: Number(e.currentTarget.value) / 100})}
                  onPointerUp={() => preview(EVENT_PREVIEW[event])}
                />
                <span className="tw:w-9 tw:text-xs tw:text-muted tw:tabular-nums">{pct(row.volume)}</span>
                <button
                  type="button"
                  className={buttonClassName + ' tw:px-2 tw:py-1 tw:text-xs'}
                  aria-label={'Play ' + copy.label + ' sound'}
                  onClick={() => preview(EVENT_PREVIEW[event])}
                >
                  ▶
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {settings.enabled && (
        <p className="tw:mt-2 tw:mb-0 tw:text-xs tw:text-muted">
          Sounds are generated on your device: no audio files, nothing copyrighted.
        </p>
      )}
    </div>
  );
}
