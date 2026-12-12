import {useCallback, useEffect, useRef, useState} from 'react';
import type {MouseEvent as ReactMouseEvent, ReactNode, RefObject, SyntheticEvent} from 'react';
import {timestamp} from '../../../backend/domain/transcript.ts';
import {PlayerIcon} from './player-icons.tsx';
import {KEYBOARD_SHORTCUTS, PLAYBACK_SPEEDS, clampTime, stepPlaybackSpeed} from './player-helpers.ts';

export {KEYBOARD_SHORTCUTS, PLAYBACK_SPEEDS, clampTime, stepPlaybackSpeed};

interface VideoStageProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  videoUrl: string;
  trackUrl: string;
  title: string;
  activeChapterTitle?: string;
  /** A lasting status shown where the OSD appears (e.g. the Hindi dub holding the video). */
  statusPill?: string;
  currentTime: number;
  duration: number;
  bufferedEnd: number;
  paused: boolean;
  volume: number;
  muted: boolean;
  playbackRate: number;
  captionsEnabled: boolean;
  hasCaptions: boolean;
  theaterMode: boolean;
  ambientGlow?: boolean;
  onTimeUpdate: (time: number, bufferedEnd: number) => void;
  onDurationChange?: (duration: number) => void;
  onLoadedMetadata: (event: SyntheticEvent<HTMLVideoElement>) => void;
  onPlayStateChange: (paused: boolean) => void;
  onVolumeChange: (volume: number, muted: boolean) => void;
  onChangeSpeed: (rate: number) => void;
  onToggleCaptions: () => void;
  onToggleTheater: () => void;
  onSeek: (time: number) => void;
  onCaptureSlide?: () => void;
  onEnded?: () => void;
  renderScrubber?: (helpers: {
    currentTime: number;
    duration: number;
    bufferedEnd: number;
    onSeek: (time: number) => void;
  }) => ReactNode;
  settingsSlot?: ReactNode;
  topRightSlot?: ReactNode;
  captionsOverlaySlot?: ReactNode;
  playlistControlsSlot?: ReactNode;
  endOverlaySlot?: ReactNode;
}

export function VideoStage({
  videoRef,
  videoUrl,
  trackUrl,
  title,
  activeChapterTitle,
  statusPill = '',
  currentTime,
  duration,
  bufferedEnd,
  paused,
  volume,
  muted,
  playbackRate,
  captionsEnabled,
  hasCaptions,
  theaterMode,
  ambientGlow = true,
  onTimeUpdate,
  onDurationChange,
  onLoadedMetadata,
  onPlayStateChange,
  onVolumeChange,
  onChangeSpeed,
  onToggleCaptions,
  onToggleTheater,
  onSeek,
  onCaptureSlide,
  onEnded,
  renderScrubber,
  settingsSlot,
  topRightSlot,
  captionsOverlaySlot,
  playlistControlsSlot,
  endOverlaySlot,
}: VideoStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const ambientCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const osdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rippleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [idle, setIdle] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [centerFlash, setCenterFlash] = useState<'play' | 'pause' | null>(null);
  const [osdText, setOsdText] = useState('');
  const [seekRipple, setSeekRipple] = useState<{side: 'left' | 'right'; label: string; key: number} | null>(null);

  const showOsd = useCallback((text: string) => {
    setOsdText(text);
    if (osdTimerRef.current) clearTimeout(osdTimerRef.current);
    osdTimerRef.current = setTimeout(() => setOsdText(''), 950);
  }, []);

  const flashPlayIcon = useCallback((kind: 'play' | 'pause') => {
    setCenterFlash(kind);
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => setCenterFlash(null), 480);
  }, []);

  const triggerRipple = useCallback((side: 'left' | 'right', delta: number) => {
    setSeekRipple({
      side,
      label: `${delta > 0 ? '+' : ''}${delta}s`,
      key: Date.now(),
    });
    if (rippleTimerRef.current) clearTimeout(rippleTimerRef.current);
    rippleTimerRef.current = setTimeout(() => setSeekRipple(null), 560);
  }, []);

  const bumpActivity = useCallback(() => {
    setIdle(false);
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) setIdle(true);
    }, 2400);
  }, [videoRef]);

  const sampleAmbient = useCallback(() => {
    const video = videoRef.current;
    const canvas = ambientCanvasRef.current;
    if (!ambientGlow || !video || !canvas || video.readyState < 2 || !video.videoWidth) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    try {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    } catch {
      // Ignore transient frame read failures.
    }
  }, [ambientGlow, videoRef]);

  useEffect(() => {
    if (!ambientGlow) {
      const canvas = ambientCanvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    sampleAmbient();
    if (paused) return;
    const timer = setInterval(sampleAmbient, 260);
    return () => clearInterval(timer);
  }, [ambientGlow, paused, videoUrl, sampleAmbient]);

  useEffect(() => {
    if (paused) {
      setIdle(false);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    } else {
      bumpActivity();
    }
  }, [paused, bumpActivity]);

  useEffect(() => {
    const onFsChange = () => setFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      if (osdTimerRef.current) clearTimeout(osdTimerRef.current);
      if (rippleTimerRef.current) clearTimeout(rippleTimerRef.current);
    };
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch(() => {});
      flashPlayIcon('play');
    } else {
      video.pause();
      flashPlayIcon('pause');
    }
    bumpActivity();
  }, [videoRef, flashPlayIcon, bumpActivity]);

  const seekBy = useCallback(
    (delta: number) => {
      const video = videoRef.current;
      if (!video) return;
      const next = clampTime(video.currentTime + delta, video.duration);
      onSeek(next);
      triggerRipple(delta < 0 ? 'left' : 'right', delta);
      bumpActivity();
    },
    [videoRef, onSeek, triggerRipple, bumpActivity],
  );

  const toggleFullscreen = useCallback(async () => {
    const stage = stageRef.current;
    if (!stage) return;
    try {
      if (document.fullscreenElement === stage) await document.exitFullscreen();
      else await stage.requestFullscreen?.();
    } catch {
      // Ignore fullscreen denial without gesture.
    }
  }, []);

  const togglePip = useCallback(async () => {
    const video = videoRef.current as (HTMLVideoElement & {requestPictureInPicture?: () => Promise<unknown>}) | null;
    if (!video) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture?.();
      else await video.requestPictureInPicture?.();
    } catch {
      // Ignore unsupported PiP errors.
    }
  }, [videoRef]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable]')) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();

      if (key === '?' || (event.key === '/' && event.shiftKey)) {
        event.preventDefault();
        setShortcutsOpen(prev => !prev);
        return;
      }
      if (event.key === 'Escape' && shortcutsOpen) {
        setShortcutsOpen(false);
        return;
      }
      if (event.key === ' ' || key === 'k') {
        event.preventDefault();
        togglePlay();
      } else if (key === 'j') {
        event.preventDefault();
        seekBy(-10);
      } else if (key === 'l') {
        event.preventDefault();
        seekBy(10);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        seekBy(-5);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        seekBy(5);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        const nextVol = Math.min(1, Math.round((volume + 0.05) * 100) / 100);
        onVolumeChange(nextVol, false);
        showOsd(`Volume ${Math.round(nextVol * 100)}%`);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        const nextVol = Math.max(0, Math.round((volume - 0.05) * 100) / 100);
        onVolumeChange(nextVol, nextVol === 0);
        showOsd(`Volume ${Math.round(nextVol * 100)}%`);
      } else if (key === 'm') {
        event.preventDefault();
        const nextMuted = !muted;
        onVolumeChange(volume, nextMuted);
        showOsd(nextMuted ? 'Muted' : `Volume ${Math.round(volume * 100)}%`);
      } else if (key === 'f') {
        event.preventDefault();
        void toggleFullscreen();
      } else if (key === 't') {
        event.preventDefault();
        onToggleTheater();
        showOsd(theaterMode ? 'Default view' : 'Theater mode');
      } else if (key === 'p' || key === 'i') {
        event.preventDefault();
        void togglePip();
      } else if (key === 'c') {
        event.preventDefault();
        onToggleCaptions();
        showOsd(captionsEnabled ? 'Captions off' : 'Captions on');
      } else if (key === 's' && onCaptureSlide) {
        event.preventDefault();
        onCaptureSlide();
        showOsd('Screenshot saved');
      } else if (event.key === '<' || (event.key === ',' && event.shiftKey)) {
        event.preventDefault();
        const next = stepPlaybackSpeed(playbackRate, -1);
        onChangeSpeed(next);
        showOsd(`${next}x`);
      } else if (event.key === '>' || (event.key === '.' && event.shiftKey)) {
        event.preventDefault();
        const next = stepPlaybackSpeed(playbackRate, 1);
        onChangeSpeed(next);
        showOsd(`${next}x`);
      } else if (/^[0-9]$/.test(event.key) && duration > 0) {
        event.preventDefault();
        const pct = Number(event.key) / 10;
        onSeek(duration * pct);
        showOsd(`${pct * 100}%`);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    shortcutsOpen,
    togglePlay,
    seekBy,
    volume,
    muted,
    onVolumeChange,
    showOsd,
    toggleFullscreen,
    onToggleTheater,
    theaterMode,
    togglePip,
    onToggleCaptions,
    captionsEnabled,
    onCaptureSlide,
    playbackRate,
    onChangeSpeed,
    duration,
    onSeek,
  ]);

  function handleDoubleClick(event: ReactMouseEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - box.left) / Math.max(1, box.width);
    if (ratio < 0.33) seekBy(-10);
    else if (ratio > 0.67) seekBy(10);
    else void toggleFullscreen();
  }

  const volumeIcon = muted || volume === 0 ? 'volume-mute' : volume < 0.5 ? 'volume-low' : 'volume-high';
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;

  return (
    <div className={ambientGlow ? 'player-video-wrap has-ambient' : 'player-video-wrap'}>
      <canvas
        ref={ambientCanvasRef}
        id="player-ambient-canvas"
        className="player-ambient-canvas"
        width={24}
        height={14}
        aria-hidden="true"
      />
      <div
        ref={stageRef}
        className={[
          'player-video-card',
          theaterMode ? 'is-theater' : '',
          ambientGlow ? 'has-ambient' : '',
          idle && !paused ? 'is-idle' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onMouseMove={bumpActivity}
        onMouseLeave={() => {
          if (!paused) setIdle(true);
        }}
      >
        <video
          ref={videoRef}
          id="local-video-element"
          className="player-video"
          src={videoUrl}
          playsInline
          onLoadedMetadata={onLoadedMetadata}
          onLoadedData={sampleAmbient}
          onSeeked={sampleAmbient}
          onDurationChange={event => {
            const d = event.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) onDurationChange?.(d);
          }}
          onTimeUpdate={event => {
            const video = event.currentTarget;
            const buf = video.buffered.length ? video.buffered.end(video.buffered.length - 1) : 0;
            if (Number.isFinite(video.duration) && video.duration > 0) onDurationChange?.(video.duration);
            onTimeUpdate(video.currentTime, buf);
          }}
          onPlay={() => onPlayStateChange(false)}
          onPause={() => onPlayStateChange(true)}
          onEnded={event => {
            const video = event.currentTarget;
            if (!Number.isFinite(video.duration) && video.currentTime > 0) onDurationChange?.(video.currentTime);
            onPlayStateChange(true);
            onEnded?.();
          }}
        >
          {trackUrl && <track kind="captions" label="Lecture transcript" src={trackUrl} default />}
        </video>

        <div
          className="player-hit-surface"
          onClick={togglePlay}
          onDoubleClick={handleDoubleClick}
          role="presentation"
        />

        <div className="player-top-overlay">
          <div className="player-top-meta">
            <span className="player-overlay-title">{title}</span>
            {activeChapterTitle && <span className="player-overlay-chapter">{activeChapterTitle}</span>}
          </div>
          <div className="player-top-actions">
            {topRightSlot}
            <button
              id="player-shortcuts-btn"
              type="button"
              className="player-chrome-btn"
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
              onClick={event => {
                event.stopPropagation();
                setShortcutsOpen(prev => !prev);
              }}
            >
              <PlayerIcon name="keyboard" size={18} />
            </button>
          </div>
        </div>

        {captionsOverlaySlot}

        {endOverlaySlot}

        {centerFlash && (
          <div className="player-center-flash" key={centerFlash + '-' + Math.floor(currentTime)} aria-hidden="true">
            <PlayerIcon name={centerFlash} size={32} />
          </div>
        )}

        {seekRipple && (
          <div key={seekRipple.key} className={`player-seek-ripple is-${seekRipple.side}`} aria-hidden="true">
            <span>{seekRipple.label}</span>
          </div>
        )}

        {osdText && (
          <div className="player-osd-pill" role="status">
            {osdText}
          </div>
        )}
        {!osdText && statusPill && (
          <div className="player-osd-pill is-soft" role="status">
            {statusPill}
          </div>
        )}

        {shortcutsOpen && (
          <div
            id="player-shortcuts-modal"
            className="player-shortcuts-overlay"
            role="dialog"
            aria-label="Keyboard shortcuts"
            onClick={event => event.stopPropagation()}
          >
            <div className="player-shortcuts-head">
              <strong>Keyboard shortcuts</strong>
              <button
                type="button"
                className="player-chrome-btn"
                aria-label="Close shortcuts"
                onClick={() => setShortcutsOpen(false)}
              >
                <PlayerIcon name="close" size={18} />
              </button>
            </div>
            <dl className="player-shortcuts-grid">
              {KEYBOARD_SHORTCUTS.map(item => (
                <div key={item.keys} className="player-shortcut-row">
                  <dt>
                    <kbd>{item.keys}</kbd>
                  </dt>
                  <dd>{item.action}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        <div className="player-bottom-controls" onClick={event => event.stopPropagation()}>
          {renderScrubber ? (
            renderScrubber({currentTime, duration, bufferedEnd, onSeek})
          ) : (
            <div
              id="player-seek-bar"
              className="player-scrubber"
              role="slider"
              aria-label="Seek video"
              aria-valuemin={0}
              aria-valuemax={Math.floor(duration)}
              aria-valuenow={Math.floor(currentTime)}
              tabIndex={0}
              onClick={event => {
                if (duration <= 0) return;
                const rect = event.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width)));
                onSeek(ratio * duration);
              }}
            >
              <div className="player-scrubber-track">
                <div className="player-scrubber-buffered" style={{width: `${bufferedPct}%`}} />
                <div className="player-scrubber-played" style={{width: `${progressPct}%`}} />
                <div className="player-scrubber-thumb" style={{left: `${progressPct}%`}} />
              </div>
            </div>
          )}

          <div className="player-controls-row">
            <div className="player-controls-left">
              <button
                id="player-play-toggle"
                type="button"
                className="player-chrome-btn"
                onClick={togglePlay}
                aria-label={paused ? 'Play (k)' : 'Pause (k)'}
                title={paused ? 'Play (k)' : 'Pause (k)'}
              >
                <PlayerIcon name={paused ? 'play' : 'pause'} size={22} />
              </button>
              {playlistControlsSlot}
              <div className="player-volume-wrap">
                <button
                  id="player-mute-btn"
                  type="button"
                  className="player-chrome-btn"
                  onClick={() => onVolumeChange(volume, !muted)}
                  aria-label={muted ? 'Unmute (m)' : 'Mute (m)'}
                  title={muted ? 'Unmute (m)' : 'Mute (m)'}
                >
                  <PlayerIcon name={volumeIcon} size={20} />
                </button>
                <input
                  id="player-volume-slider"
                  className="player-volume-slider"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  aria-label="Volume"
                  onChange={event => {
                    const next = Number(event.currentTarget.value);
                    onVolumeChange(next, next === 0);
                  }}
                />
              </div>
              <span className="player-timecode" id="player-timecode">
                {timestamp(currentTime)} / {timestamp(duration)}
              </span>
            </div>

            <div className="player-controls-right">
              {hasCaptions && (
                <button
                  id="player-cc-toggle"
                  type="button"
                  className={captionsEnabled ? 'player-chrome-btn is-active' : 'player-chrome-btn'}
                  onClick={onToggleCaptions}
                  aria-pressed={captionsEnabled}
                  title="Subtitles/CC (c)"
                  aria-label="Toggle captions"
                >
                  <PlayerIcon name="captions" size={20} />
                </button>
              )}
              <button
                id="player-speed-pill"
                type="button"
                className="player-chrome-pill"
                onClick={() => {
                  const next = stepPlaybackSpeed(playbackRate, 1);
                  onChangeSpeed(next === 2.5 && playbackRate === 2.5 ? 1 : next === playbackRate ? 0.5 : next);
                }}
                title="Cycle playback speed"
              >
                {playbackRate}x
              </button>
              {settingsSlot}
              <button
                id="player-theater-toggle"
                type="button"
                className={theaterMode ? 'player-chrome-btn is-active' : 'player-chrome-btn'}
                onClick={onToggleTheater}
                aria-pressed={theaterMode}
                title="Theater mode (t)"
                aria-label="Theater mode"
              >
                <PlayerIcon name="theater" size={20} />
              </button>
              <button
                id="player-pip-toggle"
                type="button"
                className="player-chrome-btn"
                onClick={() => void togglePip()}
                title="Picture-in-Picture (p)"
                aria-label="Picture-in-Picture"
              >
                <PlayerIcon name="pip" size={20} />
              </button>
              <button
                id="player-fullscreen-toggle"
                type="button"
                className="player-chrome-btn"
                onClick={() => void toggleFullscreen()}
                title="Fullscreen (f)"
                aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              >
                <PlayerIcon name={fullscreen ? 'fullscreen-exit' : 'fullscreen'} size={20} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
