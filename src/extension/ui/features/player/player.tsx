import {hasProductAccess} from '../../../backend/platform/cloud/workspace.ts';
import {WorkspaceGate, useWorkspaceAccess} from '../../common/workspace-access.tsx';
import {ThemeGallery} from '../../common/theme-gallery.tsx';
import {ThemeCycleButton} from '../../common/theme-cycle-button.tsx';
import {XpBadge} from '../../common/xp-badge.tsx';
import {recordStudy} from '../../common/fx/xp-store.ts';
import {useCallback, useEffect, useRef, useState, useEffectEvent} from 'react';
import type {CSSProperties} from 'react';
import {createRoot} from 'react-dom/client';
import {
  ensurePlayableVideo,
  isMpegFile,
  type ConversionProgress,
} from '../../../backend/platform/local/mpeg-convert.ts';
import {localLectureId, makeLocalLectureId} from '../../../backend/domain/lecture-source.ts';
import {parseChaptersText, parseSubtitles, toWebVtt} from '../../../backend/domain/subtitles.ts';
import {chapterAt, cleanRows, makeSections, timestamp} from '../../../backend/domain/transcript.ts';
import {asList, asRecord} from '../../../backend/domain/validation.ts';
import type {Chapter} from '../../../backend/domain/lecture.ts';
import type {CaptionRow} from '../../../backend/domain/timeline.ts';
import {generateSmartChapters} from '../../../backend/platform/ai/client.ts';
import {readGeminiSessionKey} from '../../../backend/platform/ai/router.ts';
import {
  deleteLocalFileHandle,
  readLocalFileHandle,
  saveLocalFileHandle,
} from '../../../backend/platform/local/file-handles.ts';
import {resolveTranscriptionEngine, transcribeLocalVideoFile} from '../../../backend/platform/local/transcribe.ts';
import type {TranscriptionEngine, TranscriptionProgress} from '../../../backend/platform/local/transcribe.ts';
import {
  HISTORY_CHANNEL,
  deleteLecture,
  listLectures,
  notifyHistoryChange,
  readHistory,
  writeHistory,
} from '../../../backend/database/history.ts';
import type {LectureSummary} from '../../../backend/database/history.ts';
import {readCaption, readChapters, readScreenshot} from '../../../backend/database/record-values.ts';
import {BrandMark} from '../../common/brand-icon.tsx';
import {useReadingComfort} from '../../common/theme.ts';
import {triggerThemeFx} from '../../common/fx/trigger.ts';
import {useThemeFx} from '../../common/fx/use-theme-fx.ts';
import {celebrateMilestone, useThemeMoments} from '../../common/fx/moments.ts';
import {momentsFor} from '../../common/fx/moments-config.ts';
import {MilestoneTracker} from '../../common/fx/milestones.ts';
import {PlayerIcon} from './player-icons.tsx';
import {LectureTitleEditor} from './lecture-title-editor.tsx';
import {splitLessonNumber, tidyLectureTitle} from './lecture-title.ts';
import {CinemaFeatures, CinemaHeadline, CinemaPreview} from './cinema-landing.tsx';
import {PlayerSettingsMenu} from './player-settings-menu.tsx';
import {Scrubber} from './scrubber.tsx';
import type {TimelineMarker} from './scrubber.tsx';
import {PlayerSidebar} from './player-sidebar.tsx';
import type {SidebarTab} from './player-sidebar.tsx';
import {VideoStage} from './video-stage.tsx';
import {useHindiDub} from './use-hindi-dub.ts';
import {DUB_DUCK_LEVEL, DUB_DUCK_LEVELS, normalizeDuckLevel} from '../../../backend/domain/dubbing.ts';
import type {DubDuckLevel} from '../../../backend/domain/dubbing.ts';
import {PLAYBACK_SPEEDS, activeCueIndex, clampTime, shouldLoopAb, sortFilesNaturally} from './player-helpers.ts';
import {usePlaylists, useVideoMeta} from '../playlists/use-playlists.ts';
import {PlaylistPanel, PlaylistShelf, SaveToPlaylist, VideoDescription} from '../playlists/playlist-ui.tsx';
import {isYouTubeVideoId, resumeEntry, youtubeWatchUrl} from '../../../backend/domain/playlist.ts';
import type {Playlist, PlaylistEntry} from '../../../backend/domain/playlist.ts';
import {videoLink} from '../../../backend/domain/transcript.ts';
import type {LoopRange} from './player-helpers.ts';
import {promptDialog} from '../../../../shared/design-system/dialog.js';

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
      playbackRate:
        typeof raw.playbackRate === 'number' && PLAYBACK_SPEEDS.includes(raw.playbackRate) ? raw.playbackRate : 1,
      theaterMode: Boolean(raw.theaterMode),
      captionsEnabled: raw.captionsEnabled !== false,
      captionSize:
        raw.captionSize === 'small'
          ? ('small' as const)
          : raw.captionSize === 'large'
            ? ('large' as const)
            : ('medium' as const),
      ambientGlow: raw.ambientGlow !== false,
      autoPlayNext: raw.autoPlayNext !== false,
      dubVoice: typeof raw.dubVoice === 'string' ? raw.dubVoice.slice(0, 200) : '',
      dubDuck: normalizeDuckLevel(raw.dubDuck),
    };
  } catch {
    return {
      volume: 1,
      muted: false,
      playbackRate: 1,
      theaterMode: false,
      captionsEnabled: true,
      captionSize: 'medium' as const,
      ambientGlow: true,
      autoPlayNext: true,
      dubVoice: '',
      dubDuck: DUB_DUCK_LEVEL,
    };
  }
}

interface PlaylistItem {
  id: string;
  title: string;
  /** Missing for saved-playlist entries not opened yet: they reopen through their saved file handle. */
  file?: File;
  handle?: FileSystemFileHandle;
}

type PermissionHandle = FileSystemFileHandle & {
  queryPermission?: (opts: {mode: 'read'}) => Promise<PermissionState>;
  requestPermission?: (opts: {mode: 'read'}) => Promise<PermissionState>;
};

function stripExtension(name: string): string {
  return name.replace(/\.[^/.]+$/, '') || name;
}

function readTrackCues(video: HTMLVideoElement): CaptionRow[] {
  const tracks = [...video.textTracks].filter(
    track => track.mode !== 'disabled' && ['captions', 'subtitles'].includes(track.kind),
  );
  const track =
    tracks.find(item => item.mode === 'showing' && item.cues?.length) ?? tracks.find(item => item.cues?.length);
  const cues = Array.from(track?.cues ?? []).map(cue => ({
    start: cue.startTime,
    text: 'text' in cue ? (cue as VTTCue).getCueAsHTML?.().textContent || (cue as VTTCue).text : '',
  }));
  return cleanRows(cues);
}

type DropItemWithHandle = DataTransferItem & {
  getAsFileSystemHandle?: () => Promise<{kind?: string; getFile?: () => Promise<File>} | null>;
};

async function readDroppedFiles(dataTransfer: DataTransfer): Promise<{file: File; handle?: FileSystemFileHandle}[]> {
  const items = [...(dataTransfer.items ?? [])];
  if (items.length && items.some(item => typeof (item as DropItemWithHandle).getAsFileSystemHandle === 'function')) {
    const resolved = await Promise.all(
      items.map(async item => {
        try {
          const handle = await (item as DropItemWithHandle).getAsFileSystemHandle?.();
          if (handle?.kind === 'file' && typeof handle.getFile === 'function') {
            return {file: await handle.getFile(), handle: handle as FileSystemFileHandle};
          }
        } catch {
          // Fall back to synchronous DataTransfer File below.
        }
        const fallback = item.getAsFile();
        return fallback ? {file: fallback} : null;
      }),
    );
    const valid = resolved.filter((entry): entry is {file: File; handle?: FileSystemFileHandle} => entry !== null);
    if (valid.length) return valid;
  }
  return [...dataTransfer.files].map(file => ({file}));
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
    [
      'progress',
      {
        title,
        duration: Number.isFinite(duration) ? duration : 0,
        chapters,
        fullTranscript: rows.length > 0,
        watchedThrough: Math.ceil(watchedThrough),
      },
    ],
  ];
  for (const section of makeSections(rows)) {
    parts.push(['rows:' + section.start, section.rows]);
  }
  await writeHistory(videoId, parts);
  notifyHistoryChange('notes-updated', videoId);
}

function LocalPlayerApp() {
  useWorkspaceAccess();
  const canDub = hasProductAccess('hindi-audio');
  const canCapture = hasProductAccess('screenshots');
  const comfort = useReadingComfort();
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
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('chapters');
  const [trackUrl, setTrackUrl] = useState('');
  const [transcriptSource, setTranscriptSource] = useState<'none' | 'saved' | 'uploaded' | 'gemini' | 'whisper'>(
    'none',
  );
  const [engine, setEngine] = useState<TranscriptionEngine>('whisper');
  const [transcribing, setTranscribing] = useState(false);
  const [progress, setProgress] = useState<TranscriptionProgress | null>(null);
  const [autoStatusNote, setAutoStatusNote] = useState('');
  const [error, setError] = useState('');
  const [conversion, setConversion] = useState<ConversionProgress | null>(null);
  const convertAbortRef = useRef<AbortController | null>(null);
  const openTokenRef = useRef(0);
  const [dragging, setDragging] = useState(false);
  const initialPrefs = useRef(readPlayerPrefs());
  const [playbackRate, setPlaybackRate] = useState(initialPrefs.current.playbackRate);
  const [volume, setVolume] = useState(initialPrefs.current.volume);
  const [muted, setMuted] = useState(initialPrefs.current.muted);
  const [theaterMode, setTheaterMode] = useState(initialPrefs.current.theaterMode);
  const [captionsEnabled, setCaptionsEnabled] = useState(initialPrefs.current.captionsEnabled);
  const [captionSize, setCaptionSize] = useState<'small' | 'medium' | 'large'>(initialPrefs.current.captionSize);
  const [ambientGlow, setAmbientGlow] = useState(initialPrefs.current.ambientGlow);
  const [autoPlayNext, setAutoPlayNext] = useState(initialPrefs.current.autoPlayNext);
  const [dubVoice, setDubVoice] = useState(initialPrefs.current.dubVoice);
  const [dubDuck, setDubDuck] = useState<DubDuckLevel>(initialPrefs.current.dubDuck);
  const [loopVideo, setLoopVideo] = useState(false);
  const [loopAb, setLoopAb] = useState<LoopRange>({enabled: false, start: null, end: null});
  const [gearOpen, setGearOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [endState, setEndState] = useState<'none' | 'countdown' | 'suggestions'>('none');
  const [nextCountdown, setNextCountdown] = useState(4);
  const [playlist, setPlaylist] = useState<PlaylistItem[]>([]);
  const [recentLectures, setRecentLectures] = useState<LectureSummary[]>([]);
  const [allLectures, setAllLectures] = useState<LectureSummary[]>([]);
  const [activePlaylistId, setActivePlaylistId] = useState(() => initialParams.current.get('playlist') ?? '');
  const playlists = usePlaylists();
  const activePlaylist = playlists.playlists.find(item => item.id === activePlaylistId) ?? null;
  const [recentHandles, setRecentHandles] = useState<Record<string, FileSystemFileHandle>>({});
  const [currentTime, setCurrentTime] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [paused, setPaused] = useState(true);
  useThemeFx('player', {
    playing: !paused,
    onDegrade: () => comfort.updatePrefs({effects: 'low'}, {message: 'Theme effects lowered to keep playback smooth'}),
  });
  useThemeMoments(comfort.prefs);
  const milestonesRef = useRef(new MilestoneTracker());
  const [recap, setRecap] = useState<LectureSummary | null>(null);
  const fxStartedRef = useRef('');
  useEffect(() => {
    // First play of each lecture gets the theme's one-shot entrance (e.g. a hyperspace streak).
    if (paused || !videoId || fxStartedRef.current === videoId) return;
    fxStartedRef.current = videoId;
    triggerThemeFx('lecture-start');
  }, [paused, videoId]);
  const [duration, setDuration] = useState(0);

  const watchedMap = new Map(
    allLectures.map(item => [item.videoId, {watchedThrough: item.watchedThrough, duration: item.duration}]),
  );
  const videoMeta = useVideoMeta(videoId, {title, duration});

  // A saved playlist drives the queue: its local videos, in its order (files already opened are kept).
  useEffect(() => {
    if (!activePlaylist) return;
    const locals = activePlaylist.items.filter(item => localLectureId(item.videoId));
    setPlaylist(prev => {
      const known = new Map(prev.map(item => [item.id, item]));
      const next: PlaylistItem[] = locals.map(
        entry => known.get(entry.videoId) ?? {id: entry.videoId, title: entry.title},
      );
      const playing = prev.find(item => item.id === stateRef.current.videoId);
      if (playing && !next.some(item => item.id === playing.id)) next.push(playing);
      return next;
    });
  }, [activePlaylist]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const subtitleInputRef = useRef<HTMLInputElement | null>(null);
  const gearWrapRef = useRef<HTMLDivElement | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const drawerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const panelChannelRef = useRef<BroadcastChannel | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pendingSeekRef = useRef(initialSeek);
  const currentWindowIdRef = useRef<number | undefined>(undefined);
  const watchedThroughRef = useRef(0);
  const lastSavedProgressAtRef = useRef(0);

  const stateRef = useRef({
    videoId,
    title,
    rows,
    chapters,
    fullTrack: rows.length > 0,
  });
  stateRef.current = {
    videoId,
    title,
    rows,
    chapters,
    fullTrack: rows.length > 0,
  };

  const hindiDub = useHindiDub({
    videoRef,
    videoUrl,
    rows,
    duration,
    volume,
    muted,
    voiceName: dubVoice,
    duckLevel: dubDuck,
  });
  const stopDub = hindiDub.stop;
  useEffect(() => {
    if (!canDub) stopDub();
  }, [canDub, stopDub]);
  // While the Hindi dub speaks, the lecture's own audio is ducked under it.
  useEffect(() => {
    if (videoRef.current) videoRef.current.volume = volume * hindiDub.duckFactor;
  }, [volume, hindiDub.duckFactor, videoUrl]);

  useEffect(() => {
    if (!gearOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (gearWrapRef.current && !gearWrapRef.current.contains(event.target as Node)) {
        setGearOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [gearOpen]);

  useEffect(() => {
    if (drawerRef.current) drawerRef.current.inert = !drawerOpen;
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || gearOpen) return;
      event.preventDefault();
      setDrawerOpen(false);
      drawerTriggerRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen, gearOpen, videoUrl]);

  const playNext = useEffectEvent((item: PlaylistItem) => playQueueItem(item, false));
  useEffect(() => {
    if (endState !== 'countdown') return;
    if (nextCountdown <= 0) {
      const idx = playlist.findIndex(item => item.id === videoId);
      if (idx >= 0 && idx < playlist.length - 1) {
        setEndState('none');
        pendingSeekRef.current = 0;
        void playNext(playlist[idx + 1]).then(ok => {
          if (!ok) setEndState('suggestions');
        });
      } else {
        setEndState('suggestions');
      }
      return;
    }
    const timer = setTimeout(() => setNextCountdown(prev => prev - 1), 1000);
    return () => clearTimeout(timer);
  }, [endState, nextCountdown, playlist, videoId]);

  useEffect(() => {
    const api = (globalThis as {chrome?: {windows?: {getCurrent?: () => Promise<{id?: number}>}}}).chrome;
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('notestream-sidepanel') : null;
    panelChannelRef.current = channel;
    if (channel) {
      channel.onmessage = ({data}) => {
        if (!data) return;
        const winId = currentWindowIdRef.current;
        if (data.windowId !== undefined && winId !== undefined && data.windowId !== winId) return;
        if (data.type === 'notestream:panel-opened') setPanelOpen(true);
        else if (data.type === 'notestream:panel-closed') setPanelOpen(false);
      };
    }
    api?.windows
      ?.getCurrent?.()
      .then(win => {
        currentWindowIdRef.current = win?.id;
        channel?.postMessage({type: 'notestream:panel-ping', windowId: win?.id});
      })
      .catch(() => {});
    return () => {
      channel?.close();
      panelChannelRef.current = null;
    };
  }, []);

  useEffect(() => {
    const refreshEngine = () => {
      void resolveTranscriptionEngine().then(result => setEngine(result.engine));
    };
    refreshEngine();
    const api = (
      globalThis as {
        chrome?: {
          storage?: {onChanged?: {addListener: (cb: () => void) => void; removeListener: (cb: () => void) => void}};
        };
      }
    ).chrome;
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
          savedRows.push(
            ...asList(record.value)
              .map(readCaption)
              .filter(item => item !== undefined),
          );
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
    return () => {
      active = false;
    };
  }, [requestedVideoId]);

  useEffect(() => {
    try {
      localStorage.setItem(
        PLAYER_PREFS_KEY,
        JSON.stringify({
          volume,
          muted,
          playbackRate,
          theaterMode,
          captionsEnabled,
          captionSize,
          ambientGlow,
          autoPlayNext,
          dubVoice,
          dubDuck,
        }),
      );
    } catch {
      // Ignore storage errors.
    }
  }, [
    volume,
    muted,
    playbackRate,
    theaterMode,
    captionsEnabled,
    captionSize,
    ambientGlow,
    autoPlayNext,
    dubVoice,
    dubDuck,
  ]);

  useEffect(() => {
    let active = true;
    void listLectures()
      .then(async items => {
        if (active) setAllLectures(items);
        const locals = items.filter(item => Boolean(localLectureId(item.videoId))).slice(0, 6);
        if (!active) return;
        setRecentLectures(locals);
        const entries = await Promise.all(
          locals.map(async item => {
            const handle = await readLocalFileHandle(item.videoId);
            return handle ? ([item.videoId, handle] as const) : null;
          }),
        );
        if (!active) return;
        const handleMap: Record<string, FileSystemFileHandle> = {};
        for (const entry of entries) {
          if (entry) handleMap[entry[0]] = entry[1];
        }
        setRecentHandles(handleMap);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [videoId]);

  useEffect(() => {
    if (!videoId || typeof BroadcastChannel !== 'function') return;
    const channel = new BroadcastChannel(HISTORY_CHANNEL);
    channel.onmessage = ({data}) => {
      if (!data || data.videoId !== videoId) return;
      if (data.type === 'frames-cleared') {
        setMarkers([]);
        return;
      }
      if (data.type === 'study-updated' || data.type === 'notes-updated') {
        void readHistory(videoId)
          .then(records => {
            const nextMarkers: TimelineMarker[] = [];
            for (const rec of records) {
              if (rec.part.startsWith('frame:')) {
                const frame = readScreenshot(rec.value);
                if (frame) nextMarkers.push({start: frame.start, label: 'Screenshot', kind: 'frame'});
              }
            }
            setMarkers(nextMarkers.sort((a, b) => a.start - b.start));
          })
          .catch(() => {});
      }
    };
    return () => channel.close();
  }, [videoId]);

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
    const api = (
      globalThis as {
        chrome?: {
          runtime?: {
            onMessage?: {
              addListener: (
                fn: (message: unknown, sender: unknown, sendResponse: (res: unknown) => void) => boolean | void,
              ) => void;
              removeListener: (
                fn: (message: unknown, sender: unknown, sendResponse: (res: unknown) => void) => boolean | void,
              ) => void;
            };
          };
        };
      }
    ).chrome;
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
          chapters: current.chapters,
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
          canvas.height = Math.max(1, Math.round((canvas.width * video.videoHeight) / video.videoWidth));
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

  // openFile is created once; the ref gives it the current transcription function.
  const transcribeRef = useRef(startAiTranscription);
  transcribeRef.current = startAiTranscription;

  const openFile = useCallback(async (selected: File, handle?: FileSystemFileHandle) => {
    abortRef.current?.abort();
    convertAbortRef.current?.abort();
    const token = ++openTokenRef.current;
    setTranscribing(false);
    setProgress(null);
    setAutoStatusNote('');
    setError('');
    setConversion(null);

    // The lecture id always comes from the original file, so notes stay linked to it.
    const nextId = makeLocalLectureId(selected);
    const nextTitle = stripExtension(selected.name);
    if (handle) void saveLocalFileHandle(nextId, handle);

    let playable = selected;
    if (isMpegFile(selected)) {
      const controller = new AbortController();
      convertAbortRef.current = controller;
      setVideoUrl('');
      try {
        playable = (
          await ensurePlayableVideo(selected, nextId, {
            signal: controller.signal,
            onProgress: next => {
              if (openTokenRef.current === token) setConversion(next);
            },
          })
        ).file;
      } catch (err) {
        if (openTokenRef.current !== token) return;
        setConversion(null);
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setError(err instanceof Error ? err.message : 'This MPEG file could not be converted.');
        }
        return;
      }
      if (openTokenRef.current !== token) return;
      setConversion(null);
    }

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
        restoredRows.push(
          ...asList(record.value)
            .map(readCaption)
            .filter(item => item !== undefined),
        );
      } else if (record.part.startsWith('frame:')) {
        const frame = readScreenshot(record.value);
        if (frame) restoredMarkers.push({start: frame.start, label: 'Screenshot', kind: 'frame'});
      }
    }

    if (openTokenRef.current !== token) return;
    const cleaned = cleanRows(restoredRows);
    setFile(playable);
    setVideoId(nextId);
    setTitle(restoredTitle);
    setDuration(0);
    watchedThroughRef.current = restoredWatched;
    lastSavedProgressAtRef.current = 0;
    setVideoUrl(URL.createObjectURL(playable));
    setRows(cleaned);
    setChapters(restoredChapters);
    setMarkers(restoredMarkers.sort((a, b) => a.start - b.start));
    setLoopAb({enabled: false, start: null, end: null});
    setEndState('none');
    setTranscriptSource(cleaned.length ? 'saved' : 'none');
    if (pendingSeekRef.current === 0 && restoredWatched > 5) {
      pendingSeekRef.current = restoredWatched;
    }
    setPlaylist(prev => {
      if (prev.some(item => item.id === nextId)) {
        return prev.map(item => (item.id === nextId ? {...item, file: selected, handle: handle ?? item.handle} : item));
      }
      return [...prev, {id: nextId, title: restoredTitle, file: selected, handle}];
    });

    if (!cleaned.length) {
      void transcribeRef.current({
        targetFile: playable,
        targetId: nextId,
        targetTitle: restoredTitle,
        auto: true,
      });
    }
  }, []);

  const openFiles = useCallback(
    async (selectedFiles: {file: File; handle?: FileSystemFileHandle}[], appendOnly = false) => {
      const valid = sortFilesNaturally(
        selectedFiles
          .filter(
            item =>
              item.file.type.startsWith('video/') || /\.(mp4|webm|mkv|mov|m4v|avi|mpeg|mpg|mpe)$/i.test(item.file.name),
          )
          .map(item => ({...item, name: item.file.name})),
      );
      if (!valid.length) return;
      const items: (PlaylistItem & {file: File})[] = valid.map(entry => ({
        id: makeLocalLectureId(entry.file),
        title: stripExtension(entry.file.name),
        file: entry.file,
        handle: entry.handle,
      }));
      if (!appendOnly) {
        // A fresh selection starts a new queue, so it leaves any saved playlist.
        setActivePlaylistId('');
        const url = new URL(location.href);
        url.searchParams.delete('playlist');
        history.replaceState(null, '', url);
      }
      setPlaylist(prev => {
        const merged = appendOnly ? [...prev] : [];
        for (const item of items) {
          if (!merged.some(existing => existing.id === item.id)) merged.push(item);
        }
        return merged;
      });
      if (!appendOnly || !file) {
        await openFile(items[0].file, items[0].handle);
      }
    },
    [openFile, file],
  );

  async function pickVideoFile(appendOnly = false, single = false) {
    if (!single) setError('');
    const picker = (window as FilePickerWindow).showOpenFilePicker;
    if (picker) {
      try {
        const handles = await picker({
          multiple: !single,
          types: [
            {
              description: 'Video files',
              accept: {'video/*': ['.mp4', '.webm', '.mkv', '.mov', '.m4v', '.avi', '.mpeg', '.mpg', '.mpe']},
            },
          ],
        });
        if (!handles?.length) return;
        const resolved = await Promise.all(handles.map(async handle => ({file: await handle.getFile(), handle})));
        if (single) {
          setError('');
          pendingSeekRef.current = 0;
          await openFile(resolved[0].file, resolved[0].handle);
          return;
        }
        await openFiles(resolved, appendOnly);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Fall back to standard file input when showOpenFilePicker is blocked.
      }
    }
    if (fileInputRef.current) {
      fileInputRef.current.dataset.append = appendOnly ? '1' : '';
      fileInputRef.current.click();
    }
  }

  async function resumeSavedHandle() {
    if (!savedHandle) return;
    setError('');
    try {
      const granted = await (
        savedHandle as FileSystemFileHandle & {
          requestPermission?: (opts: {mode: 'read'}) => Promise<PermissionState>;
        }
      ).requestPermission?.({mode: 'read'});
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
    setAutoStatusNote('');
    const text = await subFile.text();
    const parsed = parseSubtitles(text);
    if (!parsed.length) {
      setError('No timestamped lines found in that subtitle file. Supported formats: .vtt, .srt, or timestamped .txt.');
      return;
    }
    abortRef.current?.abort();
    setTranscribing(false);
    setProgress(null);
    const parsedChapters = /chapters/i.test(subFile.name) ? parseChaptersText(text) : chapters;
    setRows(parsed);
    if (parsedChapters.length) setChapters(parsedChapters);
    setTranscriptSource('uploaded');
    if (videoId) {
      const video = videoRef.current;
      await persistTranscriptRows(
        videoId,
        title || 'Local video',
        video?.duration ?? duration,
        parsed,
        video?.currentTime ?? 0,
        parsedChapters,
      );
    }
  }

  async function handleGenerateChapters() {
    if (!rows.length || chaptersBusy) return;
    setError('');
    setChaptersBusy(true);
    try {
      const geminiKey = await readGeminiSessionKey();
      const generated = await generateSmartChapters({
        geminiKey,
        rows,
        duration: videoRef.current?.duration ?? duration,
      });
      if (!generated.length) {
        setError('Need a longer transcript to split into chapters.');
        return;
      }
      setChapters(generated);
      if (videoId) {
        await persistTranscriptRows(
          videoId,
          title || 'Local video',
          videoRef.current?.duration ?? duration,
          rows,
          videoRef.current?.currentTime ?? 0,
          generated,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate chapters.');
    } finally {
      setChaptersBusy(false);
    }
  }

  async function startAiTranscription({
    targetFile = file,
    targetId = videoId,
    targetTitle = title,
    auto = false,
  }: {
    targetFile?: File | null;
    targetId?: string;
    targetTitle?: string;
    auto?: boolean;
  } = {}) {
    if (!targetFile) return;
    if (!auto && transcribing) return;
    setError('');
    setAutoStatusNote('');
    const controller = new AbortController();
    abortRef.current = controller;
    setTranscribing(true);
    setProgress(null);

    try {
      const result = await transcribeLocalVideoFile(targetFile, {
        signal: controller.signal,
        onProgress: next => {
          if (controller.signal.aborted) return;
          setProgress(next);
        },
        onChunk: (allRows, next) => {
          if (controller.signal.aborted) return;
          setRows(allRows);
          setTranscriptSource(next.engine);
          if (targetId && allRows.length) {
            const video = videoRef.current;
            void persistTranscriptRows(
              targetId,
              targetTitle || 'Local video',
              video?.duration ?? duration,
              allRows,
              video?.currentTime ?? 0,
            );
          }
        },
      });
      if (controller.signal.aborted) return;
      setRows(result.rows);
      setTranscriptSource(result.engine);
      if (!result.rows.length) {
        if (auto) setAutoStatusNote('No speech detected — upload .vtt/.srt if available');
        else setError('No spoken speech was detected in this video.');
      } else if (targetId) {
        const video = videoRef.current;
        await persistTranscriptRows(
          targetId,
          targetTitle || 'Local video',
          video?.duration ?? duration,
          result.rows,
          video?.currentTime ?? 0,
        );
      }
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
      const message = err instanceof Error ? err.message : 'Could not transcribe this video.';
      if (auto) setAutoStatusNote(message);
      else setError(message);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setTranscribing(false);
      }
    }
  }

  function toggleSidePanel() {
    const api = (
      globalThis as {
        chrome?: {
          sidePanel?: {
            open?: (opts: {windowId: number}) => Promise<void>;
            close?: (opts: {windowId: number}) => Promise<void>;
          };
        };
      }
    ).chrome;
    const windowId = currentWindowIdRef.current;
    if (panelOpen) {
      setPanelOpen(false);
      panelChannelRef.current?.postMessage({type: 'notestream:panel-close', windowId});
      if (windowId !== undefined) {
        void api?.sidePanel?.close?.({windowId})?.catch?.(() => {});
      }
      return;
    }
    if (api?.sidePanel?.open && windowId !== undefined) {
      setPanelOpen(true);
      void api.sidePanel.open({windowId}).catch(() => setPanelOpen(false));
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
      videoRef.current.volume = nextVolume * hindiDub.duckFactor;
      videoRef.current.muted = nextMuted;
    }
  }

  /** Celebrates 25/50/75/100% reached by watching (seeks and resumes never celebrate). */
  function trackMilestone(time: number, ended = false) {
    const video = videoRef.current;
    if (milestonesRef.current.lectureId !== videoId) milestonesRef.current = new MilestoneTracker(videoId);
    const total = duration > 0 ? duration : (video?.duration ?? 0);
    const milestone = milestonesRef.current.update(time, total, {
      playing: !video?.paused,
      rate: video?.playbackRate ?? 1,
      ended,
    });
    if (milestone) {
      celebrateMilestone(milestone, document.getElementById('player-seek-bar'));
      void recordStudy({type: 'milestone', videoId, milestone});
    }
  }

  function openStudyStudio() {
    const url = new URL('study.html', location.href);
    url.search = '';
    url.searchParams.set('video', videoId);
    url.searchParams.set('tab', 'notes');
    window.open(url.href, '_blank', 'noopener');
  }

  useEffect(() => {
    if (endState !== 'suggestions' || !videoId) return;
    let live = true;
    void listLectures()
      .then(items => {
        if (live) setRecap(items.find(item => item.videoId === videoId) ?? null);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [endState, videoId]);

  function seekTo(time: number) {
    const video = videoRef.current;
    if (!video) return;
    setEndState('none');
    const clamped = clampTime(time, video.duration);
    video.currentTime = clamped;
    setCurrentTime(clamped);
  }

  function saveProgressCheckpoint(time: number, force = false) {
    if (!videoId) return;
    watchedThroughRef.current = Math.max(watchedThroughRef.current, time);
    const now = Date.now();
    if (!force && now - lastSavedProgressAtRef.current < 5000) return;
    lastSavedProgressAtRef.current = now;
    void writeHistory(videoId, [
      [
        'progress',
        {
          title: title || 'Local video',
          duration: Number.isFinite(duration) ? duration : 0,
          chapters,
          fullTranscript: rows.length > 0,
          watchedThrough: Math.ceil(watchedThroughRef.current),
        },
      ],
    ]).catch(() => {});
  }

  async function captureCurrentSlide() {
    if (!hasProductAccess('screenshots')) return;
    const video = videoRef.current;
    if (!video || !videoId || !video.videoWidth || video.readyState < 2) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(720, video.videoWidth);
      canvas.height = Math.max(1, Math.round((canvas.width * video.videoHeight) / video.videoWidth));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const start = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      const image = canvas.toDataURL('image/jpeg', 0.79);
      const frameId = Math.floor(start);
      await writeHistory(videoId, [['frame:' + frameId, {start, image}]]);
      notifyHistoryChange('study-updated', videoId);
      setMarkers(prev => {
        const filtered = prev.filter(item => Math.floor(item.start) !== frameId);
        return [...filtered, {start, label: 'Screenshot', kind: 'frame' as const}].sort((a, b) => a.start - b.start);
      });
    } catch {
      setError('Could not capture screenshot from this video frame.');
    }
  }

  const playlistIndex = playlist.findIndex(item => item.id === videoId);
  const hasPrev = playlistIndex > 0;
  const hasNext = playlistIndex >= 0 && playlistIndex < playlist.length - 1;
  const nextPlaylistItem = hasNext ? playlist[playlistIndex + 1] : undefined;
  const librarySuggestions = recentLectures
    .filter(item => item.videoId !== videoId && !playlist.some(queued => queued.id === item.videoId))
    .slice(0, 4);
  const endCopy = momentsFor(document.documentElement.dataset.skin).end;
  const recapSections = recap ? Math.max(0, ...Object.values(recap.languages).map(stats => stats.sections)) : 0;
  const endSuggestions = recentLectures.filter(item => item.videoId !== videoId).slice(0, 3);

  /**
   * Opens a queue item. Items from a saved playlist may have no File yet: they reopen through the saved
   * handle. Without a user click (autoplay) Chrome may refuse the permission prompt; then we return false.
   */
  async function playQueueItem(target: PlaylistItem, interactive = true): Promise<boolean> {
    pendingSeekRef.current = 0;
    if (target.file) {
      await openFile(target.file, target.handle);
      return true;
    }
    const handle = (target.handle ?? (await readLocalFileHandle(target.id))) as PermissionHandle | null;
    if (handle) {
      try {
        let state = (await handle.queryPermission?.({mode: 'read'})) ?? 'granted';
        if (state !== 'granted' && interactive) state = (await handle.requestPermission?.({mode: 'read'})) ?? 'denied';
        if (state === 'granted') {
          await openFile(await handle.getFile(), handle);
          return true;
        }
      } catch {
        // Fall through to asking for the file.
      }
    }
    setError(
      interactive
        ? `Choose “${target.title}” from your computer to keep playing this playlist.`
        : `Up next: “${target.title}”. Click it in the playlist to continue (Chrome needs a click to reopen the file).`,
    );
    if (interactive) await pickVideoFile(true, true);
    return false;
  }

  function playPlaylistIndex(index: number) {
    const target = playlist[index];
    if (target) void playQueueItem(target);
  }

  function selectPlaylistInUrl(id: string) {
    const url = new URL(location.href);
    if (id) url.searchParams.set('playlist', id);
    else url.searchParams.delete('playlist');
    history.replaceState(null, '', url);
  }

  /** Plays a saved-playlist entry: local files here, YouTube/Udemy entries in a new tab. */
  function playPlaylistEntry(entry: PlaylistEntry) {
    if (localLectureId(entry.videoId)) {
      const item = playlist.find(queued => queued.id === entry.videoId) ?? {id: entry.videoId, title: entry.title};
      void playQueueItem(item);
      return;
    }
    const url = isYouTubeVideoId(entry.videoId)
      ? youtubeWatchUrl(entry.videoId, activePlaylist?.source?.listId)
      : videoLink(entry.videoId, 0);
    window.open(url, '_blank', 'noopener');
  }

  /** A playlist the player can play: one with a local video, or an empty one of the learner's own to fill. */
  const playsHere = (target: Playlist) =>
    target.items.some(item => localLectureId(item.videoId)) || (!target.source && !target.items.length);

  function openSavedPlaylist(target: Playlist) {
    setActivePlaylistId(target.id);
    selectPlaylistInUrl(target.id);
    setSidebarTab('playlist');
    const locals = target.items.filter(item => localLectureId(item.videoId));
    const first = resumeEntry({...target, items: locals}, watchedMap);
    if (first) playPlaylistEntry(first);
    else setError('This playlist has no local videos. Open it in Study Studio to watch its YouTube lectures.');
  }

  async function saveQueueAsPlaylist() {
    const name = (
      (await promptDialog({
        title: 'Save as playlist',
        label: 'Playlist name',
        value: title ? `${title} & more` : 'My lectures',
      })) ?? ''
    ).trim();
    if (!name) return;
    const created = await playlists.create(
      name,
      playlist.map(item => ({
        videoId: item.id,
        title: item.title,
        duration:
          item.id === videoId ? duration : (allLectures.find(lecture => lecture.videoId === item.id)?.duration ?? 0),
      })),
    );
    setActivePlaylistId(created.id);
    selectPlaylistInUrl(created.id);
  }

  function clearSavedResume() {
    setError('');
    setSavedMeta(null);
    setSavedHandle(null);
    pendingSeekRef.current = 0;
    const url = new URL(location.href);
    url.searchParams.delete('video');
    url.searchParams.delete('t');
    history.replaceState(null, '', url);
  }

  function returnToLibrary() {
    const video = videoRef.current;
    if (video && videoId) saveProgressCheckpoint(video.currentTime, true);
    abortRef.current?.abort();
    setTranscribing(false);
    setProgress(null);
    setAutoStatusNote('');
    setError('');
    setDrawerOpen(false);
    setGearOpen(false);
    setEndState('none');
    setLoopAb({enabled: false, start: null, end: null});
    setVideoUrl(prev => {
      if (prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return '';
    });
    setFile(null);
    setVideoId('');
    setTitle('');
    setRows([]);
    setChapters([]);
    setMarkers([]);
    setDuration(0);
    setCurrentTime(0);
    setBufferedEnd(0);
    setPaused(true);
    setSavedMeta(null);
    setSavedHandle(null);
    pendingSeekRef.current = 0;
    const url = new URL(location.href);
    url.searchParams.delete('video');
    url.searchParams.delete('t');
    history.replaceState(null, '', url);
  }

  async function removeRecentLecture(lecture: LectureSummary) {
    setError('');
    await Promise.all([deleteLecture(lecture.videoId).catch(() => {}), deleteLocalFileHandle(lecture.videoId)]);
    notifyHistoryChange('deleted', lecture.videoId);
    setRecentLectures(prev => prev.filter(item => item.videoId !== lecture.videoId));
    setRecentHandles(prev => {
      if (!(lecture.videoId in prev)) return prev;
      const next = {...prev};
      delete next[lecture.videoId];
      return next;
    });
    setPlaylist(prev => prev.filter(item => item.id !== lecture.videoId));
  }

  async function openRecentLecture(lecture: LectureSummary) {
    setError('');
    const handle = recentHandles[lecture.videoId] ?? (await readLocalFileHandle(lecture.videoId));
    if (handle) {
      try {
        const granted = await (
          handle as FileSystemFileHandle & {
            requestPermission?: (opts: {mode: 'read'}) => Promise<PermissionState>;
          }
        ).requestPermission?.({mode: 'read'});
        if (granted !== 'denied') {
          pendingSeekRef.current = lecture.watchedThrough || 0;
          await openFile(await handle.getFile(), handle);
          return;
        }
      } catch {
        // Fall back to file picker with target lecture context.
      }
    }
    const url = new URL(location.href);
    url.searchParams.set('video', lecture.videoId);
    if (lecture.watchedThrough > 0) url.searchParams.set('t', String(Math.floor(lecture.watchedThrough)));
    history.replaceState(null, '', url);
    setSavedMeta({
      title: lecture.title || lecture.videoId,
      watchedThrough: lecture.watchedThrough,
      rowCount: lecture.captionCount,
    });
    setSavedHandle(handle);
    void pickVideoFile(false);
  }

  const activeCue = captionsEnabled
    ? (() => {
        const idx = activeCueIndex(rows, currentTime);
        return idx >= 0 ? rows[idx] : undefined;
      })()
    : undefined;

  // The pill says what matters (is the transcript there?); line counts and engines stay in the tooltip.
  const transcriptLabel = rows.length ? 'Transcript ready' : autoStatusNote || 'Preparing transcript…';
  const transcriptDetail = !rows.length
    ? undefined
    : `${rows.length} lines · ` +
      (transcriptSource === 'uploaded'
        ? 'from your subtitle file'
        : transcriptSource === 'gemini'
          ? 'transcribed with Gemini'
          : transcriptSource === 'whisper'
            ? 'transcribed on this device'
            : 'saved on this device');

  function renameLecture(nextTitle: string) {
    if (!videoId) return;
    setTitle(nextTitle);
    setPlaylist(prev => prev.map(item => (item.id === videoId ? {...item, title: nextTitle} : item)));
    void writeHistory(videoId, [
      [
        'progress',
        {
          title: nextTitle,
          duration: Number.isFinite(duration) ? duration : 0,
          chapters,
          fullTranscript: rows.length > 0,
          watchedThrough: Math.ceil(watchedThroughRef.current),
        },
      ],
    ])
      .then(() => notifyHistoryChange('study-updated', videoId))
      .catch(() => {});
  }

  return (
    <div
      className={theaterMode ? 'player-shell is-theater' : drawerOpen ? 'player-shell has-drawer-open' : 'player-shell'}
    >
      <header className="player-header">
        <div className="player-header-lead">
          {videoUrl && (
            <button
              ref={drawerTriggerRef}
              id="player-drawer-toggle"
              type="button"
              className={
                drawerOpen ? 'icon-button player-drawer-trigger is-active' : 'icon-button player-drawer-trigger'
              }
              aria-label="Toggle transcript and queue drawer"
              aria-expanded={drawerOpen}
              aria-controls="player-drawer"
              title="Transcript, chapters & queue"
              onClick={() => setDrawerOpen(prev => !prev)}
            >
              <PlayerIcon name="menu" size={18} />
            </button>
          )}
          <div className="brand">
            <BrandMark size={46} />
            <h1 className="ns-wordmark">
              Note<span className="ns-wordmark-accent">Stream</span> <span className="studio-brand-title">Player</span>
            </h1>
          </div>
        </div>
        <div className="player-header-actions">
          <XpBadge comfort={comfort} />
          {videoUrl && (
            <button
              id="player-back-home"
              type="button"
              className="export-button player-back-btn"
              onClick={returnToLibrary}
              title="Back to recent local lectures"
            >
              <PlayerIcon name="back" size={14} />
              <span>Library</span>
            </button>
          )}
          <button
            id="player-open-panel"
            type="button"
            className={panelOpen ? 'export-button is-active' : 'export-button'}
            aria-pressed={panelOpen}
            onClick={toggleSidePanel}
          >
            {panelOpen ? 'Hide Side Panel' : 'Open Side Panel'}
          </button>
          {videoUrl && (
            <button
              id="player-change-video"
              type="button"
              className="export-button"
              onClick={() => void pickVideoFile()}
            >
              Change video
            </button>
          )}
          {/* Same quiet icon group as Study Studio's header. */}
          <div className="header-tools" role="group" aria-label="Player tools">
            <ThemeGallery comfort={comfort} />
            <ThemeCycleButton comfort={comfort} id="player-theme-toggle" />
          </div>
        </div>
      </header>

      <input
        ref={fileInputRef}
        id="local-video-input"
        type="file"
        accept="video/*,.mkv,.mp4,.webm,.mov,.m4v,.mpeg,.mpg,.mpe"
        multiple
        hidden
        onChange={event => {
          const picked = [...(event.currentTarget.files ?? [])];
          const appendOnly = event.currentTarget.dataset.append === '1';
          event.currentTarget.dataset.append = '';
          event.currentTarget.value = '';
          if (picked.length)
            void openFiles(
              picked.map(item => ({file: item})),
              appendOnly,
            );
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
        <div className="player-landing">
          <section
            className={
              'player-dropzone player-hero-card tw:relative tw:grid tw:items-center tw:gap-10 tw:overflow-visible tw:rounded-[2rem] tw:border-2 tw:border-solid tw:px-6 tw:py-10 tw:text-left tw:transition tw:duration-300 tw:sm:px-10 tw:lg:grid-cols-[1.1fr_1fr] tw:lg:py-14 ' +
              (dragging ? 'is-dragging tw:scale-[1.01] tw:border-accent tw:shadow-2xl' : 'tw:border-line')
            }
            onDragOver={event => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={event => {
              event.preventDefault();
              setDragging(false);
              void readDroppedFiles(event.dataTransfer).then(items => {
                if (items.length) void openFiles(items);
              });
            }}
          >
            {/* Ambient light that drifts behind the hero. */}
            <div
              aria-hidden="true"
              className="tw:pointer-events-none tw:absolute tw:inset-0 tw:overflow-hidden tw:rounded-[2rem]"
            >
              <div className="tw:absolute tw:-left-24 tw:-top-24 tw:size-80 tw:rounded-full tw:bg-accent/20 tw:blur-3xl tw:anim:animate-float" />
              <div className="tw:absolute tw:-bottom-28 tw:right-10 tw:size-96 tw:rounded-full tw:bg-lavender/60 tw:blur-3xl tw:anim:animate-bob" />
            </div>
            {dragging && (
              <div
                aria-hidden="true"
                className="tw:pointer-events-none tw:absolute tw:inset-3 tw:z-10 tw:grid tw:place-items-center tw:rounded-[1.6rem] tw:border-2 tw:border-dashed tw:border-accent tw:bg-surface/85 tw:backdrop-blur-sm tw:anim:animate-fade-in"
              >
                <span className="tw:flex tw:flex-col tw:items-center tw:gap-3 tw:text-xl tw:font-black tw:text-ink">
                  <span className="tw:grid tw:size-16 tw:place-items-center tw:rounded-2xl tw:bg-accent tw:text-on-accent tw:shadow-xl tw:anim:animate-bob">
                    <PlayerIcon name="play" size={28} />
                  </span>
                  Drop to start watching
                </span>
              </div>
            )}

            <div className="tw:relative tw:flex tw:flex-col tw:items-start tw:gap-5">
              <span className="tw:inline-flex tw:items-center tw:gap-2 tw:rounded-full tw:border tw:border-solid tw:border-line tw:bg-surface tw:px-3 tw:py-1 tw:text-xs tw:font-extrabold tw:uppercase tw:tracking-widest tw:text-accent tw:anim:animate-rise-in">
                <span aria-hidden="true" className="tw:size-2 tw:rounded-full tw:bg-good tw:anim:animate-pulse" /> Live
                notes for any video file
              </span>
              {savedMeta ? (
                <h2 className="tw:m-0 tw:text-3xl tw:font-black tw:leading-tight tw:text-ink tw:sm:text-4xl">{`Resume “${splitLessonNumber(tidyLectureTitle(savedMeta.title)).text}”`}</h2>
              ) : (
                <CinemaHeadline />
              )}
              <p className="player-hero-sub tw:m-0 tw:max-w-xl tw:text-base tw:leading-relaxed tw:text-muted tw:sm:text-lg">
                {savedMeta
                  ? `Your saved progress${savedMeta.watchedThrough ? ` (${timestamp(savedMeta.watchedThrough)})` : ''} and ${savedMeta.rowCount} transcript lines are ready. Re-open the file to jump straight back in.`
                  : 'Play lecture videos from your computer. NoteStream transcribes them, splits them into chapters and writes your notes while you watch.'}
              </p>
              <div className="player-dropzone-actions tw:flex tw:flex-wrap tw:items-center tw:gap-3">
                {savedHandle && (
                  <button
                    id="resume-saved-file"
                    type="button"
                    className="primary player-cta-btn"
                    onClick={() => void resumeSavedHandle()}
                  >
                    Resume saved video
                  </button>
                )}
                <button
                  id="choose-local-video"
                  type="button"
                  className={
                    savedHandle ? 'player-secondary-btn' : 'primary player-cta-btn tw:min-h-12 tw:px-7 tw:text-base'
                  }
                  onClick={() => void pickVideoFile()}
                >
                  <span className="tw:relative tw:inline-flex tw:items-center tw:gap-2">
                    <PlayerIcon name="play" size={16} /> Choose video file(s)
                  </span>
                </button>
                {savedMeta && (
                  <button id="back-to-recent-btn" type="button" className="player-ghost-btn" onClick={clearSavedResume}>
                    ← All recent lectures
                  </button>
                )}
              </div>
              <span className="player-drop-hint tw:opacity-100 tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:text-sm tw:text-muted">
                or drag &amp; drop
                {['MP4', 'WebM', 'MKV', 'MPEG'].map(format => (
                  <span
                    key={format}
                    className="tw:rounded-md tw:border tw:border-solid tw:border-line tw:bg-surface tw:px-2 tw:py-0.5 tw:text-xs tw:font-bold tw:text-ink"
                  >
                    {format}
                  </span>
                ))}
              </span>
              <span className="tw:-mt-3 tw:text-sm tw:text-muted">
                Have subtitles? Add a <strong className="tw:text-ink">.srt</strong> or{' '}
                <strong className="tw:text-ink">.vtt</strong> file once the video plays.
              </span>
              {conversion && (
                <div id="mpeg-conversion" className="player-conversion" role="status" aria-live="polite">
                  <p>
                    {conversion.ratio === null
                      ? 'Preparing MPEG video for playback…'
                      : `Converting MPEG video for playback… ${Math.round(conversion.ratio * 100)}%`}
                  </p>
                  <progress max={1} value={conversion.ratio ?? undefined} aria-label="MPEG conversion progress" />
                  <span>Converted on this device and kept for next time. Large lectures can take a while.</span>
                  <button
                    id="cancel-mpeg-conversion"
                    type="button"
                    className="player-ghost-btn"
                    onClick={() => {
                      openTokenRef.current++;
                      convertAbortRef.current?.abort();
                      setConversion(null);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              )}
              {error && (
                <p className="player-error" role="alert">
                  {error}
                </p>
              )}
            </div>
            <div className="tw:relative tw:hidden tw:sm:block">
              <CinemaPreview />
            </div>
          </section>

          {!savedMeta && <CinemaFeatures />}

          {recentLectures.length > 0 && !savedMeta && (
            <section className="player-recent-section" aria-label="Recent local lectures">
              <div className="player-recent-head">
                <h3>Recent local lectures</h3>
                <span className="player-recent-count">{recentLectures.length}</span>
              </div>
              <div className="player-recent-grid">
                {recentLectures.map((item, idx) => {
                  const ratio =
                    item.duration > 0 ? Math.min(100, Math.round((item.watchedThrough / item.duration) * 100)) : 0;
                  const instant = Boolean(recentHandles[item.videoId]);
                  return (
                    <div
                      key={item.videoId}
                      className="player-recent-card"
                      style={{'--stagger-index': idx} as CSSProperties}
                    >
                      <button type="button" className="player-recent-main" onClick={() => void openRecentLecture(item)}>
                        <div className="player-recent-top">
                          <span className="player-recent-play" aria-hidden="true">
                            <PlayerIcon name="play" size={13} />
                          </span>
                          <span className={instant ? 'player-recent-mode is-instant' : 'player-recent-mode'}>
                            {instant ? '1-click resume' : 'Select file'}
                          </span>
                          {item.duration > 0 && <span className="player-recent-pct">{ratio}%</span>}
                        </div>
                        <strong className="player-recent-title" title={item.title || item.videoId}>
                          {item.title || item.videoId}
                        </strong>
                        <span className="player-recent-meta">
                          {item.watchedThrough > 0 ? `Watched ${timestamp(item.watchedThrough)}` : 'Ready to play'}
                          {item.duration > 0 ? ` · ${timestamp(item.duration)}` : ''}
                          {item.captionCount > 0 ? ` · ${item.captionCount} lines` : ''}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="player-recent-delete"
                        aria-label={`Remove ${item.title || item.videoId}`}
                        title="Remove from recent lectures"
                        onClick={() => void removeRecentLecture(item)}
                      >
                        <PlayerIcon name="trash" size={14} />
                      </button>
                      <div className="player-recent-track" aria-hidden="true">
                        <div className="player-recent-fill" style={{width: `${item.duration > 0 ? ratio : 0}%`}} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {!savedMeta && (
            <section className="player-recent-section player-playlists-section" aria-label="Your playlists">
              <div className="player-recent-head">
                <h3>Your playlists</h3>
                <span className="player-recent-count">{playlists.playlists.filter(playsHere).length}</span>
              </div>
              {/* The player plays files from this computer, so YouTube imports and YouTube-only playlists live in Study Studio. */}
              <PlaylistShelf
                api={playlists}
                watched={watchedMap}
                onOpen={openSavedPlaylist}
                youtube={false}
                show={playsHere}
                emptyText="No playlists yet. Name one above, or open several videos and save the queue as a playlist."
              />
            </section>
          )}
        </div>
      ) : (
        <div className={drawerOpen ? 'player-drawer-stage is-drawer-open' : 'player-drawer-stage'}>
          <aside
            ref={drawerRef}
            id="player-drawer"
            className={drawerOpen ? 'player-drawer is-open' : 'player-drawer'}
            aria-hidden={!drawerOpen}
            aria-label="Chapters, queue, and transcript drawer"
          >
            <div className="player-drawer-inner">
              <div className="player-drawer-header">
                <div className="player-drawer-brand">
                  <BrandMark size={22} />
                  <span>Study Drawer</span>
                </div>
                <button
                  id="player-drawer-close"
                  type="button"
                  className="icon-button player-drawer-close-btn"
                  aria-label="Close drawer"
                  onClick={() => {
                    setDrawerOpen(false);
                    drawerTriggerRef.current?.focus();
                  }}
                >
                  <PlayerIcon name="close" size={16} />
                </button>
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
                playlistCount={playlist.length}
                playlistSlot={
                  activePlaylist ? (
                    <div className="player-sidebar-panel">
                      <PlaylistPanel
                        playlist={activePlaylist}
                        currentId={videoId}
                        watched={watchedMap}
                        api={playlists}
                        onPlay={playPlaylistEntry}
                        available={entry => Boolean(localLectureId(entry.videoId))}
                        onClose={() => {
                          setActivePlaylistId('');
                          selectPlaylistInUrl('');
                        }}
                      />
                    </div>
                  ) : (
                    <div className="player-sidebar-panel">
                      <div className="player-queue-toolbar">
                        <span className="player-queue-summary">
                          {playlist.length} {playlist.length === 1 ? 'video' : 'videos'} in queue
                        </span>
                        <button
                          id="player-add-queue-btn"
                          type="button"
                          className="player-queue-add-btn"
                          onClick={() => void pickVideoFile(true)}
                        >
                          + Add videos
                        </button>
                        {playlist.length > 0 && (
                          <button
                            id="player-save-queue-btn"
                            type="button"
                            className="player-queue-add-btn"
                            onClick={() => void saveQueueAsPlaylist()}
                          >
                            Save as playlist
                          </button>
                        )}
                      </div>
                      <div className="player-queue-list">
                        {playlist.map((item, idx) => {
                          const isActive = item.id === videoId;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              className={isActive ? 'player-queue-row is-active' : 'player-queue-row'}
                              onClick={() => playPlaylistIndex(idx)}
                            >
                              <span className="player-chapter-index">{idx + 1}</span>
                              <span className="player-queue-title" title={item.title}>
                                {item.title}
                              </span>
                              {isActive && <span className="player-queue-playing">Playing</span>}
                            </button>
                          );
                        })}
                        {librarySuggestions.length > 0 && (
                          <div className="player-queue-subhead">
                            <span>From your library</span>
                          </div>
                        )}
                        {librarySuggestions.map(item => (
                          <button
                            key={item.videoId}
                            type="button"
                            className="player-queue-row is-library"
                            onClick={() => void openRecentLecture(item)}
                          >
                            <span className="player-chapter-index">
                              <PlayerIcon name="play" size={10} />
                            </span>
                            <span className="player-queue-title" title={item.title || item.videoId}>
                              {item.title || item.videoId}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )
                }
              />
            </div>
          </aside>
          <main className={theaterMode ? 'player-workspace is-theater' : 'player-workspace'}>
            <div className="player-stage">
              <VideoStage
                videoRef={videoRef}
                videoUrl={videoUrl}
                trackUrl={trackUrl}
                title={title}
                activeChapterTitle={chapters.length ? chapterAt(chapters, currentTime)?.title : undefined}
                statusPill={
                  hindiDub.holdReason === 'voice'
                    ? 'Hindi line finishing…'
                    : hindiDub.holdReason === 'translation'
                      ? 'Translating to Hindi…'
                      : ''
                }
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
                ambientGlow={ambientGlow}
                onTimeUpdate={(time, buf) => {
                  setCurrentTime(time);
                  setBufferedEnd(buf);
                  saveProgressCheckpoint(time);
                  trackMilestone(time, Boolean(videoRef.current?.ended));
                  const abTarget = shouldLoopAb(time, loopAb);
                  if (abTarget !== null) {
                    seekTo(abTarget);
                  }
                }}
                onEnded={() => {
                  trackMilestone(videoRef.current?.duration ?? duration, true);
                  if (loopVideo) {
                    seekTo(0);
                    void videoRef.current?.play().catch(() => {});
                  } else if (autoPlayNext && hasNext) {
                    setNextCountdown(4);
                    setEndState('countdown');
                  } else {
                    setEndState('suggestions');
                  }
                }}
                onDurationChange={nextDuration => {
                  setDuration(prev => (Math.abs(prev - nextDuration) > 0.05 ? nextDuration : prev));
                }}
                onLoadedMetadata={event => {
                  const video = event.currentTarget;
                  video.playbackRate = playbackRate;
                  video.volume = volume * hindiDub.duckFactor;
                  video.muted = muted;
                  setPaused(video.paused);
                  const rawDuration = video.duration;
                  if (!Number.isFinite(rawDuration)) {
                    const resumeTarget = pendingSeekRef.current;
                    pendingSeekRef.current = 0;
                    const finishResolve = () => {
                      const resolved =
                        Number.isFinite(video.duration) && video.duration > 0 ? video.duration : video.currentTime;
                      if (resolved > 0) setDuration(resolved);
                      const target = resumeTarget > 0 && resumeTarget < resolved ? resumeTarget : 0;
                      video.currentTime = target;
                      setCurrentTime(target);
                    };
                    video.addEventListener('seeked', finishResolve, {once: true});
                    video.currentTime = 1e10;
                    return;
                  }
                  const nextDuration = rawDuration > 0 ? rawDuration : 0;
                  if (nextDuration > 0) setDuration(nextDuration);
                  if (pendingSeekRef.current > 0 && pendingSeekRef.current < nextDuration) {
                    video.currentTime = pendingSeekRef.current;
                    setCurrentTime(pendingSeekRef.current);
                  }
                  pendingSeekRef.current = 0;
                }}
                onPlayStateChange={nextPaused => {
                  setPaused(nextPaused);
                  if (!nextPaused) setEndState('none');
                  if (nextPaused && videoRef.current) saveProgressCheckpoint(videoRef.current.currentTime, true);
                }}
                endOverlaySlot={
                  endState !== 'none' && (
                    <div
                      id="player-end-screen"
                      className="player-end-screen"
                      role="dialog"
                      aria-label={endState === 'countdown' ? 'Up next countdown' : 'Playback finished'}
                      onClick={event => event.stopPropagation()}
                    >
                      {endState === 'countdown' && nextPlaylistItem ? (
                        <div className="player-end-countdown">
                          <span className="player-end-eyebrow">Up next in {nextCountdown}s</span>
                          <h3 className="player-end-next-title">{nextPlaylistItem.title}</h3>
                          <div className="player-end-countdown-actions">
                            <button
                              id="player-end-play-next"
                              type="button"
                              className="player-end-primary"
                              onClick={() => playPlaylistIndex(playlistIndex + 1)}
                            >
                              <PlayerIcon name="play" size={16} />
                              <span>Play now</span>
                            </button>
                            <button
                              id="player-end-cancel-next"
                              type="button"
                              className="player-end-secondary"
                              onClick={() => setEndState('suggestions')}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="player-end-card">
                          <div className="player-end-head">
                            <div>
                              <span className="player-end-eyebrow">{endCopy.eyebrow}</span>
                              <h3>{endCopy.title}</h3>
                              <ul className="player-end-recap" aria-label="Lecture recap">
                                {duration > 0 && <li>{Math.max(1, Math.round(duration / 60))} min lecture</li>}
                                {chapters.length > 0 && (
                                  <li>
                                    {chapters.length} chapter{chapters.length === 1 ? '' : 's'}
                                  </li>
                                )}
                                {recapSections > 0 && (
                                  <li>
                                    {recapSections} note section{recapSections === 1 ? '' : 's'}
                                  </li>
                                )}
                                {markers.length > 0 && (
                                  <li>
                                    {markers.length} screenshot{markers.length === 1 ? '' : 's'}
                                  </li>
                                )}
                              </ul>
                            </div>
                            <button
                              id="player-end-dismiss"
                              type="button"
                              className="player-chrome-btn"
                              aria-label="Close end screen"
                              onClick={() => setEndState('none')}
                            >
                              <PlayerIcon name="close" size={17} />
                            </button>
                          </div>
                          <button
                            id="player-end-study"
                            type="button"
                            className="player-end-primary player-end-study"
                            onClick={openStudyStudio}
                          >
                            <PlayerIcon name="list" size={16} />
                            <span>Review in Study Studio</span>
                          </button>
                          <div className="player-end-grid">
                            <button
                              id="player-end-replay"
                              type="button"
                              className="player-end-tile is-replay"
                              onClick={() => {
                                setEndState('none');
                                seekTo(0);
                                void videoRef.current?.play().catch(() => {});
                              }}
                            >
                              <span className="player-end-tile-icon">
                                <PlayerIcon name="replay" size={20} />
                              </span>
                              <strong>Replay lecture</strong>
                              <span>Watch "{title}" again</span>
                            </button>
                            {endSuggestions.map(item => {
                              const pct =
                                item.duration > 0
                                  ? Math.min(100, Math.round((item.watchedThrough / item.duration) * 100))
                                  : 0;
                              return (
                                <button
                                  key={item.videoId}
                                  type="button"
                                  className="player-end-tile"
                                  onClick={() => void openRecentLecture(item)}
                                >
                                  <span className="player-end-tile-icon">
                                    <PlayerIcon name="play" size={18} />
                                  </span>
                                  <strong title={item.title || item.videoId}>{item.title || item.videoId}</strong>
                                  <span>{pct > 0 ? `${pct}% watched · Resume` : 'From your library'}</span>
                                </button>
                              );
                            })}
                            <button
                              id="player-end-pick-local"
                              type="button"
                              className="player-end-tile is-browse"
                              onClick={() => void pickVideoFile(false)}
                            >
                              <span className="player-end-tile-icon">
                                <PlayerIcon name="list" size={18} />
                              </span>
                              <strong>Browse local file…</strong>
                              <span>Open another video from computer</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                }
                onVolumeChange={applyVolume}
                onChangeSpeed={applySpeed}
                onToggleCaptions={() => setCaptionsEnabled(prev => !prev)}
                onToggleTheater={() => setTheaterMode(prev => !prev)}
                onSeek={seekTo}
                onCaptureSlide={canCapture ? () => void captureCurrentSlide() : undefined}
                topRightSlot={
                  <button
                    id="player-capture-btn"
                    hidden={!canCapture}
                    type="button"
                    className="player-chrome-btn"
                    title="Capture slide screenshot (s)"
                    aria-label="Capture slide screenshot"
                    onClick={event => {
                      event.stopPropagation();
                      void captureCurrentSlide();
                    }}
                  >
                    <PlayerIcon name="camera" size={18} />
                  </button>
                }
                playlistControlsSlot={
                  playlist.length > 1 && (
                    <div className="player-playlist-nav">
                      <button
                        id="player-prev-btn"
                        type="button"
                        className="player-chrome-btn"
                        disabled={!hasPrev}
                        onClick={() => playPlaylistIndex(playlistIndex - 1)}
                        title="Previous video"
                        aria-label="Previous video"
                      >
                        <PlayerIcon name="prev" size={18} />
                      </button>
                      <button
                        id="player-next-btn"
                        type="button"
                        className="player-chrome-btn"
                        disabled={!hasNext}
                        onClick={() => playPlaylistIndex(playlistIndex + 1)}
                        title="Next video"
                        aria-label="Next video"
                      >
                        <PlayerIcon name="next" size={18} />
                      </button>
                    </div>
                  )
                }
                settingsSlot={
                  <div className="player-gear-wrap" ref={gearWrapRef}>
                    <button
                      id="player-settings-btn"
                      type="button"
                      className={gearOpen ? 'player-chrome-btn is-active' : 'player-chrome-btn'}
                      onClick={() => setGearOpen(prev => !prev)}
                      title="Player settings"
                      aria-label="Player settings"
                      aria-expanded={gearOpen}
                    >
                      <PlayerIcon name="settings" size={19} />
                    </button>
                    {gearOpen && (
                      <PlayerSettingsMenu
                        playbackRate={playbackRate}
                        onSelectSpeed={applySpeed}
                        loopAb={loopAb}
                        currentTime={currentTime}
                        onChangeLoopAb={setLoopAb}
                        captionSize={captionSize}
                        onSelectCaptionSize={setCaptionSize}
                        loopVideo={loopVideo}
                        onToggleLoopVideo={setLoopVideo}
                        ambientGlow={ambientGlow}
                        onToggleAmbientGlow={setAmbientGlow}
                        autoPlayNext={autoPlayNext}
                        onToggleAutoPlayNext={setAutoPlayNext}
                        hindiAudio={{
                          phase: hindiDub.phase,
                          holdReason: hindiDub.holdReason,
                          message: hindiDub.message,
                          hasCaptions: rows.length > 0,
                          voices: hindiDub.voices,
                          voiceName: dubVoice,
                          activeVoice: hindiDub.activeVoice,
                          duckLevel: dubDuck,
                          duckLevels: DUB_DUCK_LEVELS,
                        }}
                        onToggleHindiAudio={canDub ? hindiDub.toggle : undefined}
                        onSelectHindiVoice={setDubVoice}
                        onSelectDubDuck={level => setDubDuck(normalizeDuckLevel(level))}
                        onClose={() => {
                          setGearOpen(false);
                          gearWrapRef.current?.querySelector<HTMLButtonElement>('#player-settings-btn')?.focus();
                        }}
                      />
                    )}
                  </div>
                }
                captionsOverlaySlot={
                  activeCue && (
                    <div id="player-cc-overlay" className={`player-cc-overlay is-${captionSize}`} aria-live="polite">
                      <span>{activeCue.text}</span>
                    </div>
                  )
                }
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
                  <div className="player-title-col">
                    <LectureTitleEditor title={title || 'Local video'} onRename={renameLecture} />
                    <div className="player-meta-row">
                      {duration > 0 && (
                        <span className="player-meta-item">
                          <PlayerIcon name="clock" size={14} />
                          {timestamp(duration)}
                        </span>
                      )}
                      <span
                        id="transcript-status-text"
                        data-engine={engine}
                        data-lines={rows.length || undefined}
                        title={transcriptDetail}
                        className={
                          rows.length
                            ? 'player-meta-pill is-ready'
                            : transcribing
                              ? 'player-meta-pill is-busy'
                              : 'player-meta-pill'
                        }
                        role="status"
                      >
                        {transcribing && progress
                          ? `${progress.message}${progress.totalChunks > 0 ? ` (${Math.round((progress.completedChunks / progress.totalChunks) * 100)}%)` : ''}`
                          : transcriptLabel}
                      </span>
                    </div>
                  </div>
                  <div className="player-transcript-actions">
                    <button
                      id="player-open-drawer-btn"
                      type="button"
                      className={drawerOpen ? 'is-active' : undefined}
                      aria-expanded={drawerOpen}
                      aria-controls="player-drawer"
                      onClick={() => setDrawerOpen(prev => !prev)}
                    >
                      <PlayerIcon name="list" size={14} />
                      <span>Chapters &amp; Queue</span>
                    </button>
                    <button id="upload-transcript-btn" type="button" onClick={() => subtitleInputRef.current?.click()}>
                      {rows.length ? 'Replace .vtt / .srt' : 'Upload .vtt / .srt'}
                    </button>
                    {rows.length >= 3 && (
                      <button
                        id="auto-chapters-btn"
                        type="button"
                        onClick={() => void handleGenerateChapters()}
                        disabled={chaptersBusy || transcribing}
                      >
                        {chaptersBusy ? 'Generating…' : chapters.length ? 'Refresh chapters' : '✨ Auto chapters'}
                      </button>
                    )}
                    {transcribing && (
                      <button
                        id="cancel-transcribe-btn"
                        type="button"
                        className="danger-ghost"
                        onClick={() => {
                          abortRef.current?.abort();
                          setTranscribing(false);
                          setProgress(null);
                          setAutoStatusNote('Auto-transcription cancelled');
                        }}
                      >
                        Cancel
                      </button>
                    )}
                    {!transcribing && !rows.length && autoStatusNote && (
                      <button id="retry-transcribe-btn" type="button" onClick={() => void startAiTranscription()}>
                        Retry transcribe
                      </button>
                    )}
                  </div>
                </div>

                {transcribing && progress && (
                  <progress
                    className="player-progress-bar"
                    max={progress.stage === 'loading-model' ? 100 : Math.max(1, progress.totalChunks)}
                    value={
                      progress.stage === 'loading-model' ? (progress.modelProgress ?? 0) : progress.completedChunks
                    }
                  />
                )}

                {error && (
                  <p className="player-error" role="alert">
                    {error}
                  </p>
                )}

                <div className="player-info-actions">
                  <SaveToPlaylist api={playlists} entry={{videoId, title: title || 'Local video', duration}} />
                  {activePlaylist && (
                    <button
                      type="button"
                      className="pl-button"
                      onClick={() => {
                        setSidebarTab('playlist');
                        setDrawerOpen(true);
                      }}
                    >
                      {activePlaylist.title} · {Math.max(1, playlistIndex + 1)}/{playlist.length}
                    </button>
                  )}
                </div>
                <VideoDescription
                  meta={videoMeta.meta}
                  status={videoMeta.status}
                  title={title || 'Local video'}
                  duration={duration}
                  onSeek={seconds => {
                    seekTo(seconds);
                    void videoRef.current?.play().catch(() => {});
                  }}
                  onSave={videoMeta.saveDescription}
                  extra={
                    <>
                      {rows.length > 0 && <span>{rows.length} transcript lines</span>}
                      {chapters.length > 0 && <span>{chapters.length} chapters</span>}
                    </>
                  }
                />
              </section>
            </div>
          </main>
        </div>
      )}
    </div>
  );
}

const root = document.getElementById('root');
if (root)
  createRoot(root).render(
    <WorkspaceGate feature="player" title="NoteStream Player">
      <LocalPlayerApp />
    </WorkspaceGate>,
  );
