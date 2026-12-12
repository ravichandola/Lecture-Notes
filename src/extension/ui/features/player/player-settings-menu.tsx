import {useEffect, useState} from 'react';
import {timestamp} from '../../../backend/domain/transcript.ts';
import {PLAYBACK_SPEEDS} from './player-helpers.ts';
import type {LoopRange} from './player-helpers.ts';

type MenuView = 'main' | 'speed' | 'captions' | 'ab' | 'dub-voice' | 'dub-duck';
type CaptionSize = 'small' | 'medium' | 'large';

export interface PlayerSettingsMenuProps {
  playbackRate: number;
  onSelectSpeed: (rate: number) => void;
  loopAb: LoopRange;
  currentTime: number;
  onChangeLoopAb: (updater: (prev: LoopRange) => LoopRange) => void;
  captionSize: CaptionSize;
  onSelectCaptionSize: (size: CaptionSize) => void;
  loopVideo: boolean;
  onToggleLoopVideo: (next: boolean) => void;
  ambientGlow: boolean;
  onToggleAmbientGlow: (next: boolean) => void;
  autoPlayNext: boolean;
  onToggleAutoPlayNext: (next: boolean) => void;
  hindiAudio: HindiAudioMenuState;
  onToggleHindiAudio?: () => void;
  onSelectHindiVoice: (name: string) => void;
  onSelectDubDuck: (level: number) => void;
  onClose: () => void;
}

/** What the menu shows for the Hindi audio (beta) row; the player owns the feature itself. */
export interface HindiAudioMenuState {
  phase: 'off' | 'starting' | 'on' | 'error';
  /** Why the video is waiting for the dub ('' when it is not). */
  holdReason: 'voice' | 'translation' | '';
  message: string;
  hasCaptions: boolean;
  /** Installed Hindi voices; on-device ones start speaking sooner. */
  voices: readonly {name: string; onDevice: boolean}[];
  /** The learner's pick; '' means automatic. */
  voiceName: string;
  /** The voice speaking now ('' when off). */
  activeVoice: string;
  /** Original-audio level while the dub plays (0–1). */
  duckLevel: number;
  duckLevels: readonly number[];
}

const CAPTION_SIZES: readonly {value: CaptionSize; label: string}[] = [
  {value: 'small', label: 'Small'},
  {value: 'medium', label: 'Medium'},
  {value: 'large', label: 'Large'},
];

function ChevronRightIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ChevronLeftIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M15 6l-6 6 6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 13l4.2 4.2L19 7.5"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function MenuGlyph({kind}: {kind: 'speed' | 'ab' | 'captions' | 'loop' | 'glow' | 'autoplay' | 'dub'}) {
  const props = {width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true as const};
  switch (kind) {
    case 'speed':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.75" />
          <path d="M12 7.5v4.7l3.2 2" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      );
    case 'ab':
      return (
        <svg {...props}>
          <path
            d="M17 4l3 3-3 3M7 20l-3-3 3-3"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M20 7H8a4 4 0 00-4 4M4 17h12a4 4 0 004-4"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'captions':
      return (
        <svg {...props}>
          <rect x="3" y="5.5" width="18" height="13" rx="2.5" stroke="currentColor" strokeWidth="1.75" />
          <path
            d="M10.2 10.2a2 2 0 100 3.6M16.2 10.2a2 2 0 100 3.6"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'loop':
      return (
        <svg {...props}>
          <path
            d="M4 12a8 8 0 0113.7-5.6L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 01-13.7 5.6L4 15.5M4 20v-4.5h4.5"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'glow':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.75" />
          <path
            d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'autoplay':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.75" />
          <path d="M10 8.8v6.4l5.4-3.2-5.4-3.2z" fill="currentColor" />
        </svg>
      );
    case 'dub':
      return (
        <svg {...props}>
          <path
            d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path
            d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

const percent = (level: number) => Math.round(level * 100) + '%';

function hindiAudioNote({phase, holdReason, message, hasCaptions}: HindiAudioMenuState) {
  if (phase === 'off')
    return hasCaptions
      ? 'Reads the captions aloud in Hindi at a natural pace; the video waits for long lines.'
      : 'Needs captions: load subtitles or transcribe first.';
  if (phase === 'on' && holdReason === 'translation') return 'Translating the next lines…';
  if (phase === 'on' && holdReason === 'voice') return 'The video waits while the Hindi line finishes.';
  return message;
}

function SwitchRow({
  kind,
  label,
  checked,
  disabled = false,
  onToggle,
}: {
  kind: 'ab' | 'loop' | 'glow' | 'autoplay' | 'dub';
  label: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      className="player-gear-row"
      onClick={onToggle}
    >
      <span className="player-gear-row-lead">
        <MenuGlyph kind={kind} />
        <span>{label}</span>
      </span>
      <span className="ns-switch-track" aria-hidden="true">
        <span className="ns-switch-thumb" />
      </span>
    </button>
  );
}

export function PlayerSettingsMenu({
  playbackRate,
  onSelectSpeed,
  loopAb,
  currentTime,
  onChangeLoopAb,
  captionSize,
  onSelectCaptionSize,
  loopVideo,
  onToggleLoopVideo,
  ambientGlow,
  onToggleAmbientGlow,
  autoPlayNext,
  onToggleAutoPlayNext,
  hindiAudio,
  onToggleHindiAudio,
  onSelectHindiVoice,
  onSelectDubDuck,
  onClose,
}: PlayerSettingsMenuProps) {
  const [view, setView] = useState<MenuView>('main');

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (view !== 'main') {
        setView('main');
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose, view]);

  const abSummary =
    loopAb.enabled && loopAb.start !== null && loopAb.end !== null
      ? `${timestamp(loopAb.start)}–${timestamp(loopAb.end)}`
      : loopAb.start !== null || loopAb.end !== null
        ? 'Paused'
        : 'Off';

  const captionSummary = captionSize[0].toUpperCase() + captionSize.slice(1);
  const canEnableAb = loopAb.start !== null && loopAb.end !== null && loopAb.end > loopAb.start + 0.5;

  return (
    <div id="player-settings-menu" className="player-gear-menu" role="dialog" aria-label="Player settings">
      {view === 'main' && (
        <div className="player-gear-list">
          <button type="button" className="player-gear-row" onClick={() => setView('speed')}>
            <span className="player-gear-row-lead">
              <MenuGlyph kind="speed" />
              <span>Playback speed</span>
            </span>
            <span className="player-gear-row-meta">
              <span>{playbackRate}x</span>
              <ChevronRightIcon />
            </span>
          </button>

          <button type="button" className="player-gear-row" onClick={() => setView('ab')}>
            <span className="player-gear-row-lead">
              <MenuGlyph kind="ab" />
              <span>A–B Repeat</span>
            </span>
            <span className={loopAb.enabled ? 'player-gear-row-meta is-highlight' : 'player-gear-row-meta'}>
              <span>{abSummary}</span>
              <ChevronRightIcon />
            </span>
          </button>

          <button type="button" className="player-gear-row" onClick={() => setView('captions')}>
            <span className="player-gear-row-lead">
              <MenuGlyph kind="captions" />
              <span>Captions size</span>
            </span>
            <span className="player-gear-row-meta">
              <span>{captionSummary}</span>
              <ChevronRightIcon />
            </span>
          </button>

          <div className="player-gear-divider" role="separator" />

          <SwitchRow
            kind="loop"
            label="Loop current video"
            checked={loopVideo}
            onToggle={() => onToggleLoopVideo(!loopVideo)}
          />
          <SwitchRow
            kind="glow"
            label="Ambient glow"
            checked={ambientGlow}
            onToggle={() => onToggleAmbientGlow(!ambientGlow)}
          />
          <SwitchRow
            kind="autoplay"
            label="Auto-play next"
            checked={autoPlayNext}
            onToggle={() => onToggleAutoPlayNext(!autoPlayNext)}
          />

          {onToggleHindiAudio && (
            <>
              <div className="player-gear-divider" role="separator" />
              <SwitchRow
                kind="dub"
                label="Hindi audio (Beta)"
                checked={hindiAudio.phase === 'on' || hindiAudio.phase === 'starting'}
                disabled={!hindiAudio.hasCaptions && hindiAudio.phase === 'off'}
                onToggle={onToggleHindiAudio}
              />
              <p
                className={hindiAudio.phase === 'error' ? 'player-gear-note is-error' : 'player-gear-note'}
                role="status"
                aria-live="polite"
              >
                {hindiAudioNote(hindiAudio)}
              </p>
              {hindiAudio.hasCaptions && (
                <>
                  <button type="button" className="player-gear-row" onClick={() => setView('dub-voice')}>
                    <span className="player-gear-row-lead">
                      <MenuGlyph kind="dub" />
                      <span>Hindi voice</span>
                    </span>
                    <span className="player-gear-row-meta">
                      <span>{hindiAudio.activeVoice || hindiAudio.voiceName || 'Auto'}</span>
                      <ChevronRightIcon />
                    </span>
                  </button>
                  <button type="button" className="player-gear-row" onClick={() => setView('dub-duck')}>
                    <span className="player-gear-row-lead">
                      <MenuGlyph kind="dub" />
                      <span>Original audio while dubbing</span>
                    </span>
                    <span className="player-gear-row-meta">
                      <span>{percent(hindiAudio.duckLevel)}</span>
                      <ChevronRightIcon />
                    </span>
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}

      {onToggleHindiAudio && view === 'dub-voice' && (
        <div className="player-gear-sub">
          <button type="button" className="player-gear-subhead" onClick={() => setView('main')}>
            <ChevronLeftIcon />
            <span>Hindi voice</span>
          </button>
          <div className="player-gear-divider" role="separator" />
          <div className="player-gear-options">
            {[{name: '', onDevice: false}, ...hindiAudio.voices].map(voice => {
              const active = hindiAudio.voiceName === voice.name;
              return (
                <button
                  key={voice.name || 'auto'}
                  type="button"
                  className={active ? 'player-gear-option is-active' : 'player-gear-option'}
                  onClick={() => {
                    onSelectHindiVoice(voice.name);
                    setView('main');
                  }}
                >
                  <span className="player-gear-check">{active ? <CheckIcon /> : null}</span>
                  <span>
                    {voice.name
                      ? voice.name + (voice.onDevice ? ' · faster, on-device' : ' · online')
                      : 'Auto (best available)'}
                  </span>
                </button>
              );
            })}
          </div>
          {!hindiAudio.voices.length && <p className="player-gear-note">No Hindi voice is installed on this system.</p>}
        </div>
      )}

      {onToggleHindiAudio && view === 'dub-duck' && (
        <div className="player-gear-sub">
          <button type="button" className="player-gear-subhead" onClick={() => setView('main')}>
            <ChevronLeftIcon />
            <span>Original audio while dubbing</span>
          </button>
          <div className="player-gear-divider" role="separator" />
          <div className="player-gear-options">
            {hindiAudio.duckLevels.map(level => {
              const active = hindiAudio.duckLevel === level;
              return (
                <button
                  key={level}
                  type="button"
                  className={active ? 'player-gear-option is-active' : 'player-gear-option'}
                  onClick={() => {
                    onSelectDubDuck(level);
                    setView('main');
                  }}
                >
                  <span className="player-gear-check">{active ? <CheckIcon /> : null}</span>
                  <span>{level === 0 ? 'Muted' : percent(level)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {view === 'speed' && (
        <div className="player-gear-sub">
          <button type="button" className="player-gear-subhead" onClick={() => setView('main')}>
            <ChevronLeftIcon />
            <span>Playback speed</span>
          </button>
          <div className="player-gear-divider" role="separator" />
          <div className="player-gear-options">
            {PLAYBACK_SPEEDS.map(rate => {
              const active = playbackRate === rate;
              return (
                <button
                  key={rate}
                  type="button"
                  className={active ? 'player-gear-option is-active' : 'player-gear-option'}
                  onClick={() => {
                    onSelectSpeed(rate);
                    setView('main');
                  }}
                >
                  <span className="player-gear-check">{active ? <CheckIcon /> : null}</span>
                  <span>{rate === 1 ? '1x (Normal)' : `${rate}x`}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {view === 'captions' && (
        <div className="player-gear-sub">
          <button type="button" className="player-gear-subhead" onClick={() => setView('main')}>
            <ChevronLeftIcon />
            <span>Captions size</span>
          </button>
          <div className="player-gear-divider" role="separator" />
          <div className="player-gear-options">
            {CAPTION_SIZES.map(item => {
              const active = captionSize === item.value;
              return (
                <button
                  key={item.value}
                  type="button"
                  className={active ? 'player-gear-option is-active' : 'player-gear-option'}
                  onClick={() => {
                    onSelectCaptionSize(item.value);
                    setView('main');
                  }}
                >
                  <span className="player-gear-check">{active ? <CheckIcon /> : null}</span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {view === 'ab' && (
        <div className="player-gear-sub">
          <button type="button" className="player-gear-subhead" onClick={() => setView('main')}>
            <ChevronLeftIcon />
            <span>A–B Repeat loop</span>
          </button>
          <div className="player-gear-divider" role="separator" />
          <div className="player-ab-panel">
            <div className="player-ab-actions">
              <button
                type="button"
                className={loopAb.start !== null ? 'player-ab-btn is-set' : 'player-ab-btn'}
                onClick={() =>
                  onChangeLoopAb(prev => ({
                    ...prev,
                    start: currentTime,
                    enabled: prev.end !== null && prev.end > currentTime + 0.5 ? prev.enabled : false,
                  }))
                }
              >
                <span className="player-ab-label">Set A</span>
                <span className="player-ab-time">{loopAb.start !== null ? timestamp(loopAb.start) : '—:—'}</span>
              </button>
              <button
                type="button"
                className={loopAb.end !== null ? 'player-ab-btn is-set' : 'player-ab-btn'}
                onClick={() =>
                  onChangeLoopAb(prev => ({
                    ...prev,
                    end: currentTime,
                    enabled: prev.start !== null && currentTime > prev.start + 0.5,
                  }))
                }
              >
                <span className="player-ab-label">Set B</span>
                <span className="player-ab-time">{loopAb.end !== null ? timestamp(loopAb.end) : '—:—'}</span>
              </button>
            </div>

            <SwitchRow
              kind="ab"
              label={loopAb.enabled ? 'Looping active' : 'Enable A–B loop'}
              checked={loopAb.enabled}
              disabled={!canEnableAb}
              onToggle={() => onChangeLoopAb(prev => ({...prev, enabled: !prev.enabled}))}
            />

            {(loopAb.start !== null || loopAb.end !== null) && (
              <button
                type="button"
                className="player-ab-clear"
                onClick={() => onChangeLoopAb(() => ({enabled: false, start: null, end: null}))}
              >
                Clear markers
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
