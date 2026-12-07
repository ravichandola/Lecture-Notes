import {useCallback, useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {localLectureId, makeLocalLectureId} from '../../domain/lecture-source.ts';
import {parseChaptersText, parseSubtitles, toWebVtt} from '../../domain/subtitles.ts';
import {chapterAt, cleanRows, makeSections, timestamp} from '../../domain/transcript.ts';
import {asList, asRecord} from '../../domain/validation.ts';
import type {Chapter} from '../../domain/lecture.ts';
import type {CaptionRow} from '../../domain/timeline.ts';
import {generateSmartChapters} from '../../platform/ai/client.ts';
import {readGeminiSessionKey} from '../../platform/ai/router.ts';
import {readLocalFileHandle, saveLocalFileHandle} from '../../platform/local/file-handles.ts';
import {resolveTranscriptionEngine, transcribeLocalVideoFile} from '../../platform/local/transcribe.ts';
import type {TranscriptionEngine, TranscriptionProgress} from '../../platform/local/transcribe.ts';
import {notifyHistoryChange, readHistory, writeHistory} from '../../platform/storage/history.ts';
import {readCaption, readChapters, readScreenshot} from '../../platform/storage/record-values.ts';
import {BrandMark} from '../../ui/brand-icon.tsx';
import {useTheme} from '../../ui/theme.ts';
import {Scrubber} from './scrubber.tsx';
import type {TimelineMarker} from './scrubber.tsx';
import {PlayerSidebar} from './player-sidebar.tsx';
import type {SidebarTab} from './player-sidebar.tsx';
import {VideoStage} from './video-stage.tsx';
import {PLAYBACK_SPEEDS, activeCueIndex, clampTime} from './player-helpers.ts';

type FilePickerWindow = Window & {
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: {description?: string; accept: Record<string, string[]>}[];
  }) => Promise<FileSystemFileHandle[]>;
};

const PLAYER_PREFS_KEY = 'notestream-player-prefs';

function readPlayerPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(PLAYER_PREFS_KEY) || '{}') as Record<string, unknown>;
    return {
      volume: typeof raw.volume === 'number' && raw.volume >= 0 && raw.volume <= 1 ? raw.volume : 1,
      muted: Boolean(raw.muted),
      playbackRate: typeof raw.playbackRate === 'number' && PLAYBACK_SPEEDS.includes(raw.playbackRate) ? raw.playbackRate : 1,
      theaterMode: Boolean(raw.theaterMode),
      captionsEnabled: raw.captionsEnabled !== false,
    };
  } catch {
    return {volume: 1, muted: false, playbackRate: 1, theaterMode: false, captionsEnabled: true};
  }
}

function stripExtension(name: string): string {
  return name.replace(/\.[^/.]+$/, '') || name;
}

function readTrackCues(video: HTMLVideoElement): CaptionRow[] {
  const tracks = [...video.textTracks].filter(track =>
    track.mode !== 'disabled' && ['captions', 'subtitles'].includes(track.kind));
  const track = tracks.find(item => item.mode === 'showing' && item.cues?.length) ?? tracks.find(item => item.cues?.length);
  const cues = Array.from(track?.cues ?? []).map(cue => ({
    start: cue.startTime,
    text: 'text' in cue ? (cue as VTTCue).getCueAsHTML?.().textContent || (cue as VTTCue).text : '',
  }));
  return cleanRows(cues);
}

async function persistTranscriptRows(
  videoId: string,
  title: string,
  duration: number,
  rows: CaptionRow[],
  watchedThrough: number,
  chapters: readonly Chapter[] = [],
) {
  const parts: [string, unknown][] = [
    ['progress', {
      title,
      duration: Number.isFinite(duration) ? duration : 0,
      chapters,
      fullTranscript: rows.length > 0,
      watchedThrough: Math.ceil(watchedThrough),
    }],
  ];
  for (const section of makeSections(rows)) {
    parts.push(['rows:' + section.start, section.rows]);
  }
  await writeHistory(videoId, parts);
  notifyHistoryChange('notes-updated', videoId);
}

function LocalPlayerApp() {
  const [theme, toggleTheme] = useTheme();
  const initialParams = useRef(new URLSearchParams(location.search));
  const requestedVideoId = localLectureId(initialParams.current.get('video') ?? '') ?? '';
  const initialSeek = Math.max(0, Number(initialParams.current.get('t') ?? '0') || 0);

  const [videoId, setVideoId] = useState(requestedVideoId);
  const [title, setTitle] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [savedHandle, setSavedHandle] = useState<FileSystemFileHandle | null>(null);
  const [savedMeta, setSavedMeta] = useState<{title: string; watchedThrough: number; rowCount: number} | null>(null);
  const [rows, setRows] = useState<CaptionRow[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [markers, setMarkers] = useState<TimelineMarker[]>([]);
  const [chaptersBusy, setChaptersBusy] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('transcript');
  const [trackUrl, setTrackUrl] = useState('');
  const [transcriptSource, setTranscriptSource] = useState<'none' | 'saved' | 'uploaded' | 'gemini' | 'whisper'>('none');
  const [engine, setEngine] = useState<TranscriptionEngine>('whisper');
  const [transcribing, setTranscribing] = useState(false);
  const [progress, setProgress] = useState<TranscriptionProgress | null>(null);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const initialPrefs = useRef(readPlayerPrefs());
  const [playbackRate, setPlaybackRate] = useState(initialPrefs.current.playbackRate);
  const [volume, setVolume] = useState(initialPrefs.current.volume);
  const [muted, setMuted] = useState(initialPrefs.current.muted);
  const [theaterMode, setTheaterMode] = useState(initialPrefs.current.theaterMode);
  const [captionsEnabled, setCaptionsEnabled] = useState(initialPrefs.current.captionsEnabled);
  const [currentTime, setCurrentTime] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [paused, setPaused] = useState(true);
  const [duration, setDuration] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const subtitleInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pendingSeekRef = useRef(initialSeek);
  const currentWindowIdRef = useRef<number | undefined>(undefined);

  const stateRef = useRef({
    videoId,
    title,
    rows,
    fullTrack: rows.length > 0,
  });
  stateRef.current = {
    videoId,
    title,
    rows,
    fullTrack: rows.length > 0,
  };

  useEffect(() => {
    const api = (globalThis as {chrome?: {windows?: {getCurrent?: () => Promise<{id?: number}>}}}).chrome;
    api?.windows?.getCurrent?.().then(win => {
      currentWindowIdRef.current = win?.id;
    }).catch(() => {});
  }, []);

  useEffect(() => {
    const refreshEngine = () => {
      void resolveTranscriptionEngine().then(result => setEngine(result.engine));
    };
    refreshEngine();
    const api = (globalThis as {
      chrome?: {
        storage?: {onChanged?: {addListener: (cb: () => void) => void; removeListener: (cb: () => void) => void}};
      };
    }).chrome;
    api?.storage?.onChanged?.addListener(refreshEngine);
    return () => api?.storage?.onChanged?.removeListener(refreshEngine);
  }, []);

  useEffect(() => {
    if (!requestedVideoId) return;
    let active = true;
    void (async () => {
      const [records, handle] = await Promise.all([
        readHistory(requestedVideoId).catch(() => []),
        readLocalFileHandle(requestedVideoId),
      ]);
      if (!active) return;
      let savedTitle = '';
      let watched = 0;
      const savedRows: CaptionRow[] = [];
      for (const record of records) {
        if (record.part === 'progress') {
          const data = asRecord(record.value);
          if (typeof data?.title === 'string') savedTitle = data.title;
          if (typeof data?.watchedThrough === 'number') watched = data.watchedThrough;
        } else if (record.part.startsWith('rows:')) {
          savedRows.push(...asList(record.value).map(readCaption).filter(item => item !== undefined));
        }
      }
      const cleaned = cleanRows(savedRows);
      setSavedHandle(handle);
      if (savedTitle || cleaned.length || watched) {
        setSavedMeta({title: savedTitle || requestedVideoId, watchedThrough: watched, rowCount: cleaned.length});
        if (savedTitle) setTitle(savedTitle);
        if (cleaned.length) {
          setRows(cleaned);
          setTranscriptSource('saved');
        }
      }
    })();
    return () => { active = false; };
  }, [requestedVideoId]);

  useEffect(() => {
    try {
      localStorage.setItem(PLAYER_PREFS_KEY, JSON.stringify({
        volume, muted, playbackRate, theaterMode, captionsEnabled,
      }));
    } catch {
      // Ignore storage errors.
    }
  }, [volume, muted, playbackRate, theaterMode, captionsEnabled]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    // Keep track cues accessible via video.textTracks without rendering duplicate native captions.
    for (const track of video.textTracks) {
      if (['captions', 'subtitles'].includes(track.kind)) {
        track.mode = 'hidden';
      }
    }
  }, [captionsEnabled, trackUrl]);

  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  useEffect(() => {
    if (!rows.length) {
      setTrackUrl('');
      return;
    }
    const vtt = toWebVtt(rows, duration);
    const nextUrl = URL.createObjectURL(new Blob([vtt], {type: 'text/vtt'}));
    setTrackUrl(nextUrl);
    return () => URL.revokeObjectURL(nextUrl);
  }, [rows, duration]);

  useEffect(() => {
    const api = (globalThis as {
      chrome?: {
        runtime?: {
          onMessage?: {
            addListener: (fn: (message: unknown, sender: unknown, sendResponse: (res: unknown) => void) => boolean | void) => void;
            removeListener: (fn: (message: unknown, sender: unknown, sendResponse: (res: unknown) => void) => boolean | void) => void;
          };
        };
      };
    }).chrome;
    const onMessage = (message: unknown, _sender: unknown, sendResponse: (res: unknown) => void) => {
      const msg = asRecord(message);
      const type = typeof msg?.type === 'string' ? msg.type : '';
      const targetId = typeof msg?.videoId === 'string' ? msg.videoId : '';
      const current = stateRef.current;
      const video = videoRef.current;
      if (!type.startsWith('notestream:local-')) return;
      if (!current.videoId || (targetId && targetId !== current.videoId) || !video) {
        sendResponse(null);
        return;
      }

      if (type === 'notestream:local-read') {
        const trackCues = readTrackCues(video);
        const transcript = current.rows.length ? current.rows : trackCues;
        sendResponse({
          id: current.videoId,
          title: current.title || 'Local video',
          time: Number.isFinite(video.currentTime) ? video.currentTime : 0,
          duration: Number.isFinite(video.duration) ? video.duration : 0,
          paused: video.paused,
          ended: video.ended,
          seeking: video.seeking,
          ad: false,
          cues: trackCues,
          captions: [],
          transcript,
          fullTrack: current.fullTrack || trackCues.length > 0,
        });
        return;
      }

      if (type === 'notestream:local-seek') {
        const time = typeof msg?.time === 'number' && Number.isFinite(msg.time) ? Math.max(0, msg.time) : NaN;
        if (!Number.isFinite(time)) {
          sendResponse({ok: false});
          return;
        }
        video.currentTime = time;
        sendResponse({ok: true});
        return;
      }

      if (type === 'notestream:local-frame') {
        if (!video.videoWidth || video.readyState < 2 || video.seeking) {
          sendResponse(null);
          return;
        }
        try {
          const canvas = document.createElement('canvas');
          canvas.width = Math.min(720, video.videoWidth);
          canvas.height = Math.max(1, Math.round(canvas.width * video.videoHeight / video.videoWidth));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            sendResponse(null);
            return;
          }
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          sendResponse({
            start: Number.isFinite(video.currentTime) ? video.currentTime : 0,
            image: canvas.toDataURL('image/jpeg', 0.79),
          });
        } catch {
          sendResponse(null);
        }
      }
    };
    api?.runtime?.onMessage?.addListener(onMessage);
    return () => api?.runtime?.onMessage?.removeListener(onMessage);
  }, []);

  const openFile = useCallback(async (selected: File, handle?: FileSystemFileHandle) => {
    abortRef.current?.abort();
    setTranscribing(false);
    setProgress(null);
    setError('');

    const nextId = makeLocalLectureId(selected);
    const nextTitle = stripExtension(selected.name);
    if (handle) void saveLocalFileHandle(nextId, handle);

    const url = new URL(location.href);
    url.searchParams.set('video', nextId);
    if (pendingSeekRef.current > 0) url.searchParams.set('t', String(Math.floor(pendingSeekRef.current)));
    else url.searchParams.delete('t');
    history.replaceState(null, '', url);

    const records = await readHistory(nextId).catch(() => []);
    const restoredRows: CaptionRow[] = [];
    const restoredMarkers: TimelineMarker[] = [];
    let restoredChapters: Chapter[] = [];
    let restoredTitle = nextTitle;
    let restoredWatched = 0;
    for (const record of records) {
      if (record.part === 'progress') {
        const data = asRecord(record.value);
        if (typeof data?.title === 'string' && data.title) restoredTitle = data.title;
        if (typeof data?.watchedThrough === 'number') restoredWatched = data.watchedThrough;
        restoredChapters = readChapters(data?.chapters);
      } else if (record.part.startsWith('rows:')) {
        restoredRows.push(...asList(record.value).map(readCaption).filter(item => item !== undefined));
      } else if (record.part.startsWith('frame:')) {
        const frame = readScreenshot(record.value);
        if (frame) restoredMarkers.push({start: frame.start, label: 'Screenshot', kind: 'frame'});
      }
    }

    const cleaned = cleanRows(restoredRows);
    setFile(selected);
    setVideoId(nextId);
    setTitle(restoredTitle);
    setDuration(0);
    setVideoUrl(URL.createObjectURL(selected));
    setRows(cleaned);
    setChapters(restoredChapters);
    setMarkers(restoredMarkers.sort((a, b) => a.start - b.start));
    setTranscriptSource(cleaned.length ? 'saved' : 'none');
    if (pendingSeekRef.current === 0 && restoredWatched > 5) {
      pendingSeekRef.current = restoredWatched;
    }
  }, []);

  async function pickVideoFile() {
    setError('');
    const picker = (window as FilePickerWindow).showOpenFilePicker;
    if (picker) {
      try {
        const [handle] = await picker({
          multiple: false,
          types: [{
            description: 'Video files',
            accept: {'video/*': ['.mp4', '.webm', '.mkv', '.mov', '.m4v', '.avi']},
          }],
        });
        if (!handle) return;
        const picked = await handle.getFile();
        await openFile(picked, handle);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Fall back to standard file input when showOpenFilePicker is blocked.
      }
    }
    fileInputRef.current?.click();
  }

  async function resumeSavedHandle() {
    if (!savedHandle) return;
    setError('');
    try {
      const granted = await (savedHandle as FileSystemFileHandle & {
        requestPermission?: (opts: {mode: 'read'}) => Promise<PermissionState>;
      }).requestPermission?.({mode: 'read'});
      if (granted === 'denied') {
        setError('Permission to read the saved file was denied. Choose the file manually.');
        return;
      }
      const picked = await savedHandle.getFile();
      await openFile(picked, savedHandle);
    } catch {
      setError('Could not reopen the saved video file. Please choose it from your computer.');
    }
  }

  async function handleSubtitleFile(subFile: File) {
    setError('');
    const text = await subFile.text();
    const parsed = parseSubtitles(text);
    if (!parsed.length) {
      setError('No timestamped lines found in that subtitle file. Supported formats: .vtt, .srt, or timestamped .txt.');
      return;
    }
    const parsedChapters = /chapters/i.test(subFile.name) ? parseChaptersText(text) : chapters;
    setRows(parsed);
    if (parsedChapters.length) setChapters(parsedChapters);
    setTranscriptSource('uploaded');
    if (videoId) {
      const video = videoRef.current;
      await persistTranscriptRows(videoId, title || 'Local video', video?.duration ?? duration, parsed, video?.currentTime ?? 0, parsedChapters);
    }
  }

  async function handleGenerateChapters() {
    if (!rows.length || chaptersBusy) return;
    setError('');
    setChaptersBusy(true);
    try {
      const geminiKey = await readGeminiSessionKey();
      const generated = await generateSmartChapters({geminiKey, rows, duration: videoRef.current?.duration ?? duration});
      if (!generated.length) {
        setError('Need a longer transcript to split into chapters.');
        return;
      }
      setChapters(generated);
      if (videoId) {
        await persistTranscriptRows(videoId, title || 'Local video', videoRef.current?.duration ?? duration, rows, videoRef.current?.currentTime ?? 0, generated);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate chapters.');
    } finally {
      setChaptersBusy(false);
    }
  }

  async function startAiTranscription() {
    if (!file || transcribing) return;
    setError('');
    const controller = new AbortController();
    abortRef.current = controller;
    setTranscribing(true);
    setProgress(null);

    try {
      const result = await transcribeLocalVideoFile(file, {
        signal: controller.signal,
        onProgress: next => setProgress(next),
        onChunk: (allRows, next) => {
          setRows(allRows);
          setTranscriptSource(next.engine);
          if (videoId && allRows.length) {
            const video = videoRef.current;
            void persistTranscriptRows(videoId, title || 'Local video', video?.duration ?? duration, allRows, video?.currentTime ?? 0);
          }
        },
      });
      setRows(result.rows);
      setTranscriptSource(result.engine);
      if (!result.rows.length) {
        setError('No spoken speech was detected in this video.');
      } else if (videoId) {
        const video = videoRef.current;
        await persistTranscriptRows(videoId, title || 'Local video', video?.duration ?? duration, result.rows, video?.currentTime ?? 0);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Could not transcribe this video.');
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setTranscribing(false);
    }
  }

  function openSidePanel() {
    const api = (globalThis as {
      chrome?: {sidePanel?: {open?: (opts: {windowId: number}) => Promise<void>}};
    }).chrome;
    const windowId = currentWindowIdRef.current;
    if (api?.sidePanel?.open && windowId !== undefined) {
      void api.sidePanel.open({windowId}).catch(() => {});
    }
  }

  function applySpeed(rate: number) {
    setPlaybackRate(rate);
    if (videoRef.current) videoRef.current.playbackRate = rate;
  }

  function applyVolume(nextVolume: number, nextMuted: boolean) {
    setVolume(nextVolume);
    setMuted(nextMuted);
    if (videoRef.current) {
      videoRef.current.volume = nextVolume;
      videoRef.current.muted = nextMuted;
    }
  }

  function seekTo(time: number) {
    const video = videoRef.current;
    if (!video) return;
    const clamped = clampTime(time, video.duration);
    video.currentTime = clamped;
    setCurrentTime(clamped);
  }

  const activeCue = captionsEnabled ? (() => {
    const idx = activeCueIndex(rows, currentTime);
    return idx >= 0 ? rows[idx] : undefined;
  })() : undefined;

  const transcriptLabel =
    transcriptSource === 'uploaded' ? `Uploaded transcript ready (${rows.length} lines)` :
    transcriptSource === 'gemini' ? `Transcribed with Gemini (${rows.length} lines)` :
    transcriptSource === 'whisper' ? `Transcribed with Local Whisper (${rows.length} lines)` :
    transcriptSource === 'saved' ? `Saved transcript restored (${rows.length} lines)` :
    'No transcript loaded yet — upload .vtt/.srt or transcribe audio with AI';

  return <div className={theaterMode ? 'player-shell is-theater' : 'player-shell'}>
    <header className="player-header">
      <div className="brand">
        <BrandMark size={34} />
        <div>
          <h1>NoteStream Player</h1>
        </div>
      </div>
      <div className="player-header-actions">
        <button id="player-theme-toggle" className="icon-button theme-button" type="button" onClick={toggleTheme}
          aria-label={'Toggle theme (current: ' + theme + ')'} title={'Theme: ' + theme}>
          <span aria-hidden="true">{theme === 'dark' ? '☀' : theme === 'sepia' ? '◐' : '☾'}</span>
        </button>
        <button id="player-open-panel" type="button" className="export-button" onClick={openSidePanel}>
          Open Side Panel
        </button>
        {videoUrl && <button id="player-change-video" type="button" className="export-button" onClick={() => void pickVideoFile()}>
          Change video
        </button>}
      </div>
    </header>

    <input
      ref={fileInputRef}
      id="local-video-input"
      type="file"
      accept="video/*,.mkv,.mp4,.webm,.mov,.m4v"
      hidden
      onChange={event => {
        const picked = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (picked) void openFile(picked);
      }}
    />
    <input
      ref={subtitleInputRef}
      id="local-subtitle-input"
      type="file"
      accept=".vtt,.srt,.txt,text/vtt,text/plain"
      hidden
      onChange={event => {
        const picked = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (picked) void handleSubtitleFile(picked);
      }}
    />

    {!videoUrl ? (
      <section
        className={dragging ? 'player-dropzone is-dragging' : 'player-dropzone'}
        onDragOver={event => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={event => {
          event.preventDefault();
          setDragging(false);
          const dropped = [...event.dataTransfer.files].find(item =>
            item.type.startsWith('video/') || /\.(mp4|webm|mkv|mov|m4v|avi)$/i.test(item.name));
          if (dropped) void openFile(dropped);
        }}
      >
        <h2>{savedMeta ? `Resume "${savedMeta.title}"` : 'Open a local lecture video'}</h2>
        <p>
          {savedMeta
            ? `Your saved progress${savedMeta.watchedThrough ? ` (${timestamp(savedMeta.watchedThrough)})` : ''} and ${savedMeta.rowCount} transcript lines are ready. Re-open the video file to continue playback.`
            : 'Play any MP4, WebM, MOV, or MKV video directly in your browser. Open the NoteStream side panel for live AI notes and screenshots.'}
        </p>
        <div className="player-dropzone-actions">
          {savedHandle && (
            <button id="resume-saved-file" type="button" className="primary" onClick={() => void resumeSavedHandle()}>
              Resume saved video
            </button>
          )}
          <button id="choose-local-video" type="button" className={savedHandle ? '' : 'primary'} onClick={() => void pickVideoFile()}>
            Choose video file
          </button>
        </div>
        {error && <p className="player-error" role="alert">{error}</p>}
      </section>
    ) : (
      <main className={theaterMode ? 'player-workspace is-theater' : 'player-workspace'}>
        <div className="player-stage">
          <VideoStage
            videoRef={videoRef}
            videoUrl={videoUrl}
            trackUrl={trackUrl}
            title={title}
            activeChapterTitle={chapters.length ? chapterAt(chapters, currentTime)?.title : undefined}
            currentTime={currentTime}
            duration={duration}
            bufferedEnd={bufferedEnd}
            paused={paused}
            volume={volume}
            muted={muted}
            playbackRate={playbackRate}
            captionsEnabled={captionsEnabled}
            hasCaptions={rows.length > 0}
            theaterMode={theaterMode}
            onTimeUpdate={(time, buf) => {
              setCurrentTime(time);
              setBufferedEnd(buf);
            }}
            onLoadedMetadata={event => {
              const video = event.currentTarget;
              const nextDuration = Number.isFinite(video.duration) ? video.duration : 0;
              setDuration(nextDuration);
              video.playbackRate = playbackRate;
              video.volume = volume;
              video.muted = muted;
              setPaused(video.paused);
              if (pendingSeekRef.current > 0 && pendingSeekRef.current < nextDuration) {
                video.currentTime = pendingSeekRef.current;
                setCurrentTime(pendingSeekRef.current);
              }
              pendingSeekRef.current = 0;
            }}
            onPlayStateChange={setPaused}
            onVolumeChange={applyVolume}
            onChangeSpeed={applySpeed}
            onToggleCaptions={() => setCaptionsEnabled(prev => !prev)}
            onToggleTheater={() => setTheaterMode(prev => !prev)}
            onSeek={seekTo}
            captionsOverlaySlot={activeCue && (
              <div id="player-cc-overlay" className="player-cc-overlay" aria-live="polite">
                <span>{activeCue.text}</span>
              </div>
            )}
            renderScrubber={({currentTime: cur, duration: dur, bufferedEnd: buf, onSeek: seekFn}) => (
              <Scrubber
                videoUrl={videoUrl}
                currentTime={cur}
                duration={dur}
                bufferedEnd={buf}
                chapters={chapters}
                markers={markers}
                onSeek={seekFn}
              />
            )}
          />

          <section className="player-info-card" aria-label="Video and transcript controls">
          <div className="player-title-row">
            <div>
              <h2 id="local-video-title">{title}</h2>
              <div className="player-meta-row">
                {duration > 0 && <span>Duration: {timestamp(duration)}</span>}
                <span>AI Engine: {engine === 'gemini' ? 'Gemini Audio (key connected)' : 'Local Whisper (in-browser)'}</span>
              </div>
            </div>
            <div className="player-transcript-actions">
              <button id="upload-transcript-btn" type="button" onClick={() => subtitleInputRef.current?.click()} disabled={transcribing}>
                {rows.length ? 'Replace transcript (.vtt / .srt)' : 'Upload transcript (.vtt / .srt)'}
              </button>
              {rows.length >= 3 && (
                <button id="auto-chapters-btn" type="button" onClick={() => void handleGenerateChapters()} disabled={chaptersBusy || transcribing}>
                  {chaptersBusy ? 'Generating chapters…' : chapters.length ? 'Refresh AI chapters' : '✨ Auto chapters'}
                </button>
              )}
              {transcribing ? (
                <button id="cancel-transcribe-btn" type="button" className="danger-ghost" onClick={() => abortRef.current?.abort()}>
                  Cancel transcription
                </button>
              ) : (
                <button id="ai-transcribe-btn" type="button" className="primary" onClick={() => void startAiTranscription()}>
                  {engine === 'gemini' ? 'Transcribe with Gemini' : 'Transcribe with Local Whisper'}
                </button>
              )}
            </div>
          </div>

          <div className="player-status-banner" data-tone={rows.length ? 'ok' : 'warn'} role="status">
            <span id="transcript-status-text">{transcribing && progress ? progress.message : transcriptLabel}</span>
            {transcribing && progress && progress.totalChunks > 0 && (
              <span>{Math.round((progress.completedChunks / progress.totalChunks) * 100)}%</span>
            )}
          </div>

          {transcribing && progress && (
            <progress
              className="player-progress-bar"
              max={progress.stage === 'loading-model' ? 100 : Math.max(1, progress.totalChunks)}
              value={progress.stage === 'loading-model' ? (progress.modelProgress ?? 0) : progress.completedChunks}
            />
          )}

          {error && <p className="player-error" role="alert">{error}</p>}

          <div className="player-controls-bar">
            <div className="player-speed-group" role="group" aria-label="Playback speed">
              <span>Speed:</span>
              {PLAYBACK_SPEEDS.map(rate => (
                <button
                  key={rate}
                  type="button"
                  className={playbackRate === rate ? 'is-active' : undefined}
                  onClick={() => applySpeed(rate)}
                >
                  {rate}x
                </button>
              ))}
            </div>
            <p className="player-hint">
              Shortcuts: Space/K play · J/L ±10s · T theater · F fullscreen · ? all shortcuts
            </p>
          </div>
        </section>
        </div>
        <PlayerSidebar
          activeTab={sidebarTab}
          onSelectTab={setSidebarTab}
          rows={rows}
          chapters={chapters}
          currentTime={currentTime}
          onSeek={seekTo}
          onGenerateChapters={() => void handleGenerateChapters()}
          chaptersBusy={chaptersBusy}
        />
      </main>
    )}
  </div>;
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<LocalPlayerApp />);
