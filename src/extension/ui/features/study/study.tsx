import {accountOrigin, hasProductAccess} from '../../../backend/platform/cloud/workspace.ts';
import {SignInButton, WorkspaceAccount, WorkspaceGate, useWorkspaceAccess} from '../../common/workspace-access.tsx';
import type {ProductFeature} from '../../../backend/platform/cloud/workspace.ts';
import {ThemeGallery} from '../../common/theme-gallery.tsx';
import {ThemeCycleButton} from '../../common/theme-cycle-button.tsx';
import {useCallback, useEffect, useMemo, useRef, useState, useEffectEvent} from 'react';
import {createRoot} from 'react-dom/client';
import {GEMINI_ORIGIN} from '../../../backend/platform/gemini.ts';
import {
  answerLectureQuestion,
  generateSectionNotes,
  generateStudyPractice,
} from '../../../backend/platform/ai/client.ts';
import {generateLanguageNotes, planLanguageNotes} from './language-notes.ts';
import {activateChromeAi, getAiRuntimeState, setAiMode} from '../../../backend/platform/ai/router.ts';
import type {AiMode, AiRuntimeState} from '../../../backend/platform/ai/router.ts';
import {
  changeRevision,
  HISTORY_CHANNEL,
  listLectures,
  notifyHistoryChange,
  readHistory,
  writeHistory,
} from '../../../backend/database/history.ts';
import {
  DEFAULT_LANGUAGE,
  LANGUAGES,
  LANGUAGE_IDS,
  getLanguage,
  isSupportedLanguage,
} from '../../../backend/domain/languages.ts';
import {cleanRows, timestamp, videoLink} from '../../../backend/domain/transcript.ts';
import {localLectureId} from '../../../backend/domain/lecture-source.ts';
import {openLocalPlayerTab} from '../../../backend/platform/local/player.ts';
import {AskLecture} from './ask.tsx';
import {buildSuggestedQuestions, retrieveLectureContext} from './ask-retrieval.ts';
import {FlashcardsDeck, useReviewClock} from './flashcards.tsx';
import {buildLectureNotes} from '../../../backend/study/library-data.ts';
import {LibraryManager} from '../library/library.tsx';
import {LectureSidebar} from './lecture-sidebar.tsx';
import type {SidebarView} from './lecture-sidebar.tsx';
import {usePlaylists, useVideoMeta} from '../playlists/use-playlists.ts';
import {PlaylistStepper, SaveToPlaylist, VideoDescription} from '../playlists/playlist-ui.tsx';
import {
  isYouTubeVideoId,
  playlistHas,
  resumeEntry,
  youtubeThumbnail,
  youtubeWatchUrl,
} from '../../../backend/domain/playlist.ts';
import type {Playlist, PlaylistEntry} from '../../../backend/domain/playlist.ts';
import {StudyNotes} from './study-notes.tsx';
import {InterviewQuestions, Quiz} from './practice.tsx';
import {
  buildFlashcards,
  exportAnkiTsv,
  dailyDeck,
  reviewedToday,
  listWeakTopics,
  quizMissParts,
  recordQuizWeakTopics,
  rateRevision,
  sortReviewDeck,
  resolveTopic,
  newlyResolvedTopics,
} from '../../../backend/study/revision.ts';
import {useReadingComfort} from '../../common/theme.ts';
import {useThemeFx} from '../../common/fx/use-theme-fx.ts';
import {useThemeMoments} from '../../common/fx/moments.ts';
import {XpBadge} from '../../common/xp-badge.tsx';
import {TodayStrip} from './today-strip.tsx';
import type {QuestTarget} from './quest-target.ts';
import {recordStudy} from '../../common/fx/xp-store.ts';
import {isNewCard} from '../../../backend/domain/global-review.ts';
import {GlobalReview, ReviewSettingsFields, useGlobalReviewSummary} from './global-review.tsx';
import {ReminderSettingsFields} from './reminder-settings.tsx';
import {ExamMode, pickExam, useExams} from './exam-mode.tsx';
import type {ExamRevisionTarget} from './exam-mode.tsx';
import {examDayFor, markExamRevised} from '../../../backend/database/exams.ts';
import {daysBetween, dayKey} from '../../../backend/domain/gamification/days.ts';
import {noteReviewed} from '../../../backend/database/review-day.ts';
import {quizKey} from '../../../backend/domain/gamification/index.ts';
import {BrandMark} from '../../common/brand-icon.tsx';
import {StudioIcon} from './studio-art.tsx';
import type {StudioIconName} from './studio-art.tsx';
import {downloadFile} from '../../../backend/platform/download.ts';
import type {FormEvent, KeyboardEvent as ReactKeyboardEvent} from 'react';
import type {Language} from '../../../backend/domain/languages.ts';
import type {AnswerSegment, AskTurn, Chapter, QuizQuestion, Revision} from '../../../backend/domain/lecture.ts';
import type {Rating} from '../../../backend/domain/review-schedule.ts';
import type {CaptionRow} from '../../../backend/domain/timeline.ts';
import {asList, asRecord} from '../../../backend/domain/validation.ts';
import {extensionApi} from '../../../backend/platform/extension-api.ts';
import type {HistoryRecord, LectureSummary} from '../../../backend/database/history.ts';
import {readCaption, readChapters} from '../../../backend/database/record-values.ts';
import type {Flashcard} from '../../../backend/study/revision.ts';

type StudyTab = 'notes' | 'ask' | 'interview' | 'quiz' | 'flashcards';
type PracticeTab = Extract<StudyTab, 'interview' | 'quiz'>;
type StudyTurn = AskTurn & {refusal?: string};
type StudyPart = [part: string, value: unknown];
/** Progress of creating notes in the selected language from saved captions. */
interface LanguageNotesState {
  status: 'idle' | 'confirm' | 'generating' | 'needs-ai' | 'error' | 'done';
  done: number;
  total: number;
  source?: Language;
  withoutCaptions?: number;
  error?: string;
}
const SECTION_TIMEOUT_MS = 150_000;
const IDLE_LANGUAGE_NOTES: LanguageNotesState = {status: 'idle', done: 0, total: 0};

function readTurn(value: unknown): StudyTurn | undefined {
  const turn = asRecord(value);
  if (typeof turn?.question !== 'string' || typeof turn.found !== 'boolean') return undefined;
  const segments = asList(turn.segments).flatMap(raw => {
    const segment = asRecord(raw);
    if (typeof segment?.text !== 'string') return [];
    const note = asRecord(segment.noteRef);
    return [
      {
        text: segment.text,
        cues: asList(segment.cues)
          .map(readCaption)
          .filter(cue => cue !== undefined),
        noteRef:
          typeof note?.sectionId === 'number' && typeof note.heading === 'string' && typeof note.start === 'number'
            ? {sectionId: note.sectionId, heading: note.heading, start: note.start}
            : undefined,
      } satisfies AnswerSegment,
    ];
  });
  return {
    question: turn.question,
    found: turn.found,
    segments,
    id: typeof turn.id === 'string' ? turn.id : undefined,
    refusal: typeof turn.refusal === 'string' ? turn.refusal : undefined,
    createdAt: typeof turn.createdAt === 'number' ? turn.createdAt : undefined,
  };
}

const MAX_CHAT_TURNS = 50;
const TAB_FEATURES: Record<StudyTab, ProductFeature> = {
  notes: 'studio',
  ask: 'ask',
  interview: 'practice',
  quiz: 'practice',
  flashcards: 'flashcards',
};
const TABS: {id: StudyTab; label: string; icon: StudioIconName}[] = [
  {id: 'notes', label: 'Notes', icon: 'library'},
  {id: 'ask', label: 'Ask this lecture', icon: 'chat'},
  {id: 'interview', label: 'Interview questions', icon: 'sparkles'},
  {id: 'quiz', label: 'Quiz', icon: 'quiz'},
  {id: 'flashcards', label: 'Flashcards', icon: 'cards'},
];

/** Below this width the library is an overlay drawer instead of a column beside the lecture (matches study.css). */
const DRAWER_QUERY = '(max-width: 980px)';
function isDrawerViewport() {
  return window.matchMedia(DRAWER_QUERY).matches;
}

function readWorkspace() {
  try {
    return asRecord(JSON.parse(localStorage.getItem('notestream-study-workspace') || '{}')) ?? {};
  } catch {
    return {};
  }
}

function parseStudyRecords(videoId: string, records: HistoryRecord[], preferredLanguage: Language) {
  const built = buildLectureNotes(videoId, records, preferredLanguage);
  let scope: 'all' | 'follow' = 'follow';
  let chapters: Chapter[] = [];
  const rows: CaptionRow[] = [];
  let chat: StudyTurn[] = [];
  for (const {part, value} of records) {
    const [kind, language] = part.split(':');
    const data = asRecord(value);
    if (kind === 'progress') {
      chapters = readChapters(data?.chapters);
    } else if (kind === 'view') {
      scope = data?.scope === 'all' ? 'all' : 'follow';
    } else if (kind === 'rows') {
      rows.push(
        ...asList(value)
          .map(readCaption)
          .filter(row => row !== undefined),
      );
    } else if (kind === 'chat' && language === built.language) {
      chat = asList(value)
        .slice(-MAX_CHAT_TURNS)
        .map(readTurn)
        .filter(turn => turn !== undefined);
    }
  }
  return {...built, scope, watchedThrough: built.lecture.watchedThrough, chapters, rows: cleanRows(rows), chat};
}

function LanguageNotesStatus({
  state,
  language,
  showing,
  builtInAi,
  onConfirm,
  onConnect,
  onRetry,
}: {
  state: LanguageNotesState;
  language: Language;
  showing?: Language;
  builtInAi: boolean;
  onConfirm: () => void;
  onConnect: () => void;
  onRetry: () => void;
}) {
  const label = getLanguage(language).label;
  const meanwhile = showing ? ` Showing your ${getLanguage(showing).label} notes until they're ready.` : '';
  let message = '';
  let action: {label: string; run: () => void} | undefined;
  if (state.status === 'confirm') {
    message =
      `Create ${label} notes for ${state.total} section${state.total === 1 ? '' : 's'}? ` +
      (builtInAi ? 'Chrome built-in AI can take up to a minute per section.' : 'This uses your Gemini API key.') +
      meanwhile;
    action = {label: 'Create notes', run: onConfirm};
  } else if (state.status === 'generating') {
    message = `Creating ${label} notes… ${state.done} of ${state.total} sections ready.` + meanwhile;
    if (builtInAi)
      message +=
        ' Chrome built-in AI runs on your device, so each section can take up to a minute.' +
        (language === 'hinglish' ? ' It cannot write Hinglish well; connect Gemini for natural Hinglish.' : '');
  } else if (state.status === 'needs-ai') {
    message =
      `${label} notes haven't been created for ${state.total} section${state.total === 1 ? '' : 's'} yet. Connect Gemini or enable Chrome built-in AI to create them.` +
      (showing ? ` Showing your ${getLanguage(showing).label} notes for now.` : '');
    action = {label: 'Connect AI', run: onConnect};
  } else if (state.status === 'error') {
    message = `Couldn't finish the ${label} notes (${state.done} of ${state.total} done): ${state.error}`;
    action = {label: 'Retry', run: onRetry};
  } else if (showing && state.withoutCaptions) {
    message = `Captions for this lecture weren't saved, so ${label} notes can't be created here. Showing your ${getLanguage(showing).label} notes. Open the lecture with the side panel in ${label} to generate them.`;
  }
  if (!message) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-language-notes={state.status}
      className="tw:mb-4 tw:flex tw:flex-wrap tw:items-center tw:gap-3 tw:rounded-xl tw:border tw:border-solid tw:border-line tw:bg-surface tw:px-4 tw:py-3 tw:text-sm tw:text-ink"
    >
      {state.status === 'generating' && (
        <span aria-hidden="true" className="tw:inline-block tw:size-2 tw:rounded-full tw:bg-accent tw:animate-pulse" />
      )}
      <span className="tw:min-w-0 tw:flex-1">{message}</span>
      {action && (
        <button
          type="button"
          onClick={action.run}
          className="tw:rounded-lg tw:border tw:border-solid tw:border-accent tw:bg-transparent tw:px-3 tw:py-1 tw:text-sm tw:font-semibold tw:text-accent tw:cursor-pointer"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

/** "12 days to go", or "12d" for the header badge. */
function formatExamDays(days: number, short = false) {
  if (short) return days <= 0 ? 'today' : days + 'd';
  return days <= 0 ? 'exam today' : days === 1 ? 'exam tomorrow' : days + ' days to go';
}

function StudyApp() {
  useWorkspaceAccess();
  const allowedTabs = TABS.filter(tab => hasProductAccess(TAB_FEATURES[tab.id]));
  const canReview = hasProductAccess('flashcards');
  const canUseExams = hasProductAccess('exams');
  const canExport = hasProductAccess('exports');
  const comfort = useReadingComfort();
  useThemeFx('study', {
    onDegrade: () => comfort.updatePrefs({effects: 'low'}, {message: 'Theme effects lowered to keep things smooth'}),
  });
  useThemeMoments(comfort.prefs);
  const initialParams = useMemo(() => new URLSearchParams(location.search), []);
  const savedWorkspace = useMemo(readWorkspace, []);
  const initialTab = TABS.find(t => t.id === (initialParams.get('tab') || savedWorkspace.tab))?.id ?? 'notes';
  const requestedLanguage =
    initialParams.get('lang') || (!initialParams.has('video') ? savedWorkspace.language : undefined);
  const initialLang = isSupportedLanguage(requestedLanguage) ? requestedLanguage : undefined;
  const initialVideo =
    initialParams.get('video') || (typeof savedWorkspace.videoId === 'string' ? savedWorkspace.videoId : '');

  const [lectures, setLectures] = useState<LectureSummary[]>([]);
  const [videoId, setVideoId] = useState(initialVideo);
  const [language, setLanguage] = useState(initialLang || DEFAULT_LANGUAGE);
  const [selectedTab, setActiveTab] = useState(initialTab);
  const activeTab = allowedTabs.some(tab => tab.id === selectedTab) ? selectedTab : 'notes';
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [geminiKey, setGeminiKey] = useState('');
  const [aiState, setAiState] = useState<AiRuntimeState | null>(null);
  const [chromeDownloadPct, setChromeDownloadPct] = useState<number | null>(null);
  const [apiInput, setApiInput] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState('');
  /** Which practice set is being generated: one at a time, shown only on its own tab. */
  const [practiceBusy, setPracticeBusy] = useState<PracticeTab | null>(null);
  /** The last practice failure, shown only on the tab whose set failed. */
  const [practiceError, setPracticeError] = useState<{kind: PracticeTab; message: string} | null>(null);
  const [askPending, setAskPending] = useState(false);
  const [askError, setAskError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [libraryOpen, setLibraryOpen] = useState(() => !isDrawerViewport() && savedWorkspace.libraryOpen !== false);
  const [managerOpen, setManagerOpen] = useState(false);
  const [noteQuestion, setNoteQuestion] = useState('');
  const [focusSection, setFocusSection] = useState<number | null>(null);
  const [languageNotes, setLanguageNotes] = useState<LanguageNotesState>(IDLE_LANGUAGE_NOTES);
  const [languageNotesRun, setLanguageNotesRun] = useState(0);
  /**
   * "videoId:language" pairs picked in the Language dropdown whose notes the learner has not yet agreed to create.
   * Kept with the workspace, so reloading the page does not start the generation either.
   */
  const awaitingLanguage = useRef(
    new Set(asList(savedWorkspace.awaitingLanguage).filter(item => typeof item === 'string')),
  );
  const [sidebarView, setSidebarView] = useState<SidebarView>(() =>
    initialParams.get('playlist') || savedWorkspace.sidebarView === 'playlists' ? 'playlists' : 'lectures',
  );
  const [activePlaylistId, setActivePlaylistId] = useState(
    () =>
      initialParams.get('playlist') || (typeof savedWorkspace.playlistId === 'string' ? savedWorkspace.playlistId : ''),
  );
  const playlists = usePlaylists({autoSync: true});
  const [reviewRequested, setReviewMode] = useState(() => initialParams.get('mode') === 'review');
  const reviewMode = canReview && reviewRequested;
  const [reviewVersion, setReviewVersion] = useState(0);
  const reviewSummary = useGlobalReviewSummary(reviewVersion);
  /** null: not in exam mode; '' the nearest exam; 'new' the create form; else an exam id. */
  const [examRequested, setExamMode] = useState<string | null>(() =>
    initialParams.get('mode') === 'exam' ? (initialParams.get('exam') ?? '') : null,
  );
  const examMode = canUseExams ? examRequested : null;
  const [examPreset, setExamPreset] = useState('');
  /**
   * A revision round opened from the exam screen. Rating this lecture's cards until none are left for today marks
   * the round done (docs/plans/exam-mode-and-revision-planner.md §4, Known limitations).
   */
  const [examRevision, setExamRevision] = useState<
    (ExamRevisionTarget & {videoId: string; rated: boolean; status: 'active' | 'done' | 'failed'}) | null
  >(null);
  const exams = useExams();
  const nextExam = exams
    ? pickExam(
        exams.filter(exam => exam.examDay >= dayKey(new Date())),
        '',
      )
    : undefined;

  const askAbortRef = useRef<AbortController | null>(null);
  const practiceAbortRef = useRef<AbortController | null>(null);
  const settingsRef = useRef<HTMLDialogElement>(null);
  const managerRef = useRef<HTMLDialogElement>(null);
  const headerRef = useRef<HTMLElement>(null);

  // The header's real height (it depends on the theme's fonts), so the shell and the sticky library fill exactly
  // the rest of the window: a fixed guess left the page a few pixels taller than the window.
  useEffect(() => {
    const header = headerRef.current;
    if (!header || typeof ResizeObserver !== 'function') return;
    const update = () => document.documentElement.style.setProperty('--studio-header-h', header.offsetHeight + 'px');
    const observer = new ResizeObserver(update);
    observer.observe(header);
    update();
    return () => observer.disconnect();
  }, []);
  // On narrow screens the tab bar scrolls sideways: keep the active tab centred in view.
  useEffect(() => {
    const tab = document.getElementById(`study-tab-${activeTab}`);
    const bar = tab?.parentElement;
    if (!tab || !bar || bar.scrollWidth <= bar.clientWidth) return;
    bar.scrollTo({left: tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2, behavior: 'smooth'});
  }, [activeTab, loading]);
  // Once the lecture header has scrolled out of view, a slim row under the tabs keeps the title and Resume in reach.
  const [contextBar, setContextBar] = useState<HTMLElement | null>(null);
  const [contextHidden, setContextHidden] = useState(false);
  useEffect(() => {
    if (!contextBar || typeof IntersectionObserver !== 'function') {
      setContextHidden(false);
      return;
    }
    const observer = new IntersectionObserver(([entry]) =>
      setContextHidden(!entry.isIntersecting && entry.boundingClientRect.top < 0),
    );
    observer.observe(contextBar);
    return () => observer.disconnect();
  }, [contextBar]);
  const loadVersion = useRef(0);
  const currentVideo = useRef(initialVideo);
  const lecturePreferences = useRef(asRecord(savedWorkspace.lectures) ?? {});
  // Taken once, so the list does not reorder under the pointer as lectures are opened.
  const openedAt = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(lecturePreferences.current).flatMap(([id, value]) => {
          const at = asRecord(value)?.openedAt;
          return typeof at === 'number' ? [[id, at]] : [];
        }),
      ),
    [],
  );

  useEffect(() => {
    if (managerOpen) managerRef.current?.showModal();
  }, [managerOpen]);

  useEffect(() => {
    if (loading || loadError) return;
    const url = new URL(location.href);
    if (videoId) url.searchParams.set('video', videoId);
    else url.searchParams.delete('video');
    url.searchParams.set('lang', language);
    url.searchParams.set('tab', activeTab);
    if (activePlaylistId) url.searchParams.set('playlist', activePlaylistId);
    else url.searchParams.delete('playlist');
    if (reviewMode) url.searchParams.set('mode', 'review');
    else if (examMode !== null) url.searchParams.set('mode', 'exam');
    else url.searchParams.delete('mode');
    if (examMode && examMode !== 'new') url.searchParams.set('exam', examMode);
    else url.searchParams.delete('exam');
    history.replaceState(null, '', url);
    if (videoId) {
      const studying = !reviewMode && examMode === null;
      const previous = asRecord(lecturePreferences.current[videoId])?.openedAt;
      lecturePreferences.current[videoId] = {language, tab: activeTab, openedAt: studying ? Date.now() : previous};
    }
    try {
      localStorage.setItem(
        'notestream-study-workspace',
        JSON.stringify({
          videoId,
          language,
          tab: activeTab,
          libraryOpen,
          sidebarView,
          playlistId: activePlaylistId,
          awaitingLanguage: [...awaitingLanguage.current],
          lectures: lecturePreferences.current,
        }),
      );
    } catch {
      /* Storage may be unavailable. The URL still preserves this workspace. */
    }
  }, [
    loading,
    loadError,
    videoId,
    language,
    activeTab,
    libraryOpen,
    sidebarView,
    activePlaylistId,
    reviewMode,
    examMode,
    languageNotesRun,
  ]);

  const loadKey = useCallback(async () => {
    try {
      const stored = await extensionApi()?.storage?.session?.get?.('geminiKey');
      const nextKey = typeof stored?.geminiKey === 'string' ? stored.geminiKey : '';
      if (nextKey) setGeminiKey(nextKey);
      setAiState(await getAiRuntimeState(nextKey));
    } catch {
      setAiState(await getAiRuntimeState('').catch(() => null));
    }
  }, []);

  // Drawer mode: shrinking the window into it closes the library so it never covers the lecture unasked;
  // while it is open as a drawer, Escape closes it.
  useEffect(() => {
    const query = window.matchMedia(DRAWER_QUERY);
    const onChange = () => {
      if (query.matches) setLibraryOpen(false);
    };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  useEffect(() => {
    if (!libraryOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !isDrawerViewport() || document.querySelector('dialog[open]')) return;
      setLibraryOpen(false);
      document.querySelector<HTMLButtonElement>('#studio-library-toggle')?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [libraryOpen]);

  const loadLecturesAndActive = useCallback(async (targetVideoId: string, targetLang?: Language) => {
    const version = ++loadVersion.current;
    currentVideo.current = targetVideoId;
    askAbortRef.current?.abort();
    practiceAbortRef.current?.abort();
    setLoading(true);
    setLoadError('');
    setRecords([]);
    setNoteQuestion('');
    setFocusSection(null);
    try {
      const items = await listLectures();
      if (version !== loadVersion.current) return;
      setLectures(items);
      const chosenId =
        targetVideoId && items.some(item => item.videoId === targetVideoId) ? targetVideoId : items[0]?.videoId || '';
      setVideoId(chosenId);
      currentVideo.current = chosenId;
      if (chosenId) {
        const recs = await readHistory(chosenId);
        if (version !== loadVersion.current) return;
        setRecords(recs);
        if (targetLang) setLanguage(targetLang);
        else {
          const viewRec = asRecord(recs.find(r => r.part === 'view')?.value);
          const summaryPreferred = items.find(i => i.videoId === chosenId)?.preferredLanguage;
          const resolved = isSupportedLanguage(viewRec?.language)
            ? viewRec.language
            : summaryPreferred || DEFAULT_LANGUAGE;
          setLanguage(resolved);
        }
      } else {
        setRecords([]);
      }
    } catch {
      if (version === loadVersion.current) setLoadError('Could not load your saved lectures. Please try again.');
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadKey();
    void loadLecturesAndActive(initialVideo, initialLang);
  }, [loadKey, loadLecturesAndActive, initialVideo, initialLang]);

  const refreshFromOutside = useEffectEvent(() => void refreshSavedData());

  useEffect(() => {
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(HISTORY_CHANNEL) : null;
    if (!channel) return;
    channel.onmessage = ({data}) => {
      if (!data?.videoId) return;
      if (data.type === 'deleted') {
        void loadLecturesAndActive(data.videoId === videoId ? '' : videoId, language);
      } else {
        refreshFromOutside();
      }
    };
    return () => channel.close();
  }, [videoId, language, loadLecturesAndActive]);

  // Switching language must give notes in that language: sections studied in another language are generated
  // from the saved captions with the same AI engine as the side panel, and saved in the panel's format.
  useEffect(() => {
    if (loading || !videoId) return;
    const controller = new AbortController();
    const {signal} = controller;
    const target = videoId;
    setLanguageNotes(IDLE_LANGUAGE_NOTES);
    void (async () => {
      const plan = planLanguageNotes(await readHistory(target), language);
      if (signal.aborted) return;
      const base = {
        done: 0,
        total: plan.missing.length,
        source: plan.sourceLanguage,
        withoutCaptions: plan.withoutCaptions,
      };
      const choice = target + ':' + language;
      if (!plan.missing.length) {
        awaitingLanguage.current.delete(choice);
        setLanguageNotes({...base, status: 'idle'});
        return;
      }
      const runtime = await getAiRuntimeState(geminiKey);
      if (signal.aborted) return;
      setAiState(runtime);
      const hasAi =
        runtime.engine === 'gemini' ? Boolean(geminiKey) : runtime.engine === 'chrome' && runtime.chromeReady;
      if (!hasAi) {
        setLanguageNotes({...base, status: 'needs-ai'});
        return;
      }
      if (awaitingLanguage.current.has(choice)) {
        setLanguageNotes({...base, status: 'confirm'});
        return;
      }
      try {
        await generateLanguageNotes({
          language,
          plan,
          signal,
          concurrency: runtime.engine === 'chrome' ? 1 : 2,
          // A hung on-device model must not leave the progress stuck forever: give each section a time limit.
          generate: (section, previousHeadings) =>
            generateSectionNotes({
              geminiKey,
              rows: section.rows,
              previousHeadings,
              chapterTitle: section.chapterTitle,
              language,
              signal: AbortSignal.any([signal, AbortSignal.timeout(SECTION_TIMEOUT_MS)]),
            }),
          save: async record => {
            await writeHistory(target, [record]);
            const sectionId = Number(record[0].split(':')[2]);
            if (asList(asRecord(record[1])?.topics).length)
              void recordStudy({type: 'notes', videoId: target, language, sectionId});
            if (!signal.aborted && currentVideo.current === target) setRecords(await readHistory(target));
            notifyHistoryChange('notes-updated', target);
          },
          onProgress: (done, total) => {
            if (!signal.aborted) setLanguageNotes({...base, status: 'generating', done, total});
          },
        });
        if (!signal.aborted) setLanguageNotes({...base, status: 'done', done: base.total});
      } catch (error) {
        if (signal.aborted) return;
        setLanguageNotes(previous => ({
          ...base,
          status: 'error',
          done: previous.done,
          error:
            error instanceof DOMException && error.name === 'TimeoutError'
              ? 'A section took too long.'
              : error instanceof TypeError
                ? 'Could not reach the AI service.'
                : error instanceof Error
                  ? error.message
                  : 'Something went wrong.',
        }));
      }
    })();
    return () => controller.abort();
  }, [loading, videoId, language, geminiKey, languageNotesRun]);

  async function refreshSavedData() {
    const version = loadVersion.current;
    const selected = currentVideo.current;
    try {
      const items = await listLectures();
      if (version !== loadVersion.current) return;
      setLectures(items);
      if (!items.some(item => item.videoId === selected)) {
        await loadLecturesAndActive('');
        return;
      }
      const next = await readHistory(selected);
      if (version === loadVersion.current && currentVideo.current === selected) setRecords(next);
      if (version === loadVersion.current) setLoadError('');
    } catch {
      setLoadError('Could not refresh your saved lectures. Please try again.');
    }
  }

  useEffect(() => {
    const onFocus = () => refreshFromOutside();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  useEffect(() => {
    askAbortRef.current?.abort();
    practiceAbortRef.current?.abort();
    setAskPending(false);
    setAskError('');
    setPracticeBusy(null);
    setPracticeError(null);
  }, [videoId, language]);

  const parsed = useMemo(() => {
    if (!videoId || !records.length || records[0].videoId !== videoId) return null;
    return parseStudyRecords(videoId, records, language);
  }, [videoId, records, language]);

  const flashcards = useMemo(() => {
    if (!parsed) return [];
    return sortReviewDeck(
      buildFlashcards({
        videoId: parsed.lecture.id,
        entries: parsed.entries,
        archive: parsed.archive,
        quizResult: parsed.quizResult,
        revision: parsed.revision,
        language: parsed.language,
      }),
    );
  }, [parsed]);

  const watched = useMemo(
    () => new Map(lectures.map(item => [item.videoId, {watchedThrough: item.watchedThrough, duration: item.duration}])),
    [lectures],
  );
  const savedIds = useMemo(() => new Set(lectures.map(item => item.videoId)), [lectures]);
  const currentLecture = lectures.find(item => item.videoId === videoId);
  const activePlaylist = playlists.playlists.find(item => item.id === activePlaylistId) ?? null;
  // The stepper follows the open playlist, else the first playlist this lecture is in.
  const stepperPlaylist =
    activePlaylist && playlistHas(activePlaylist, videoId)
      ? activePlaylist
      : (playlists.playlists.find(item => playlistHas(item, videoId)) ?? null);
  const videoMeta = useVideoMeta(videoId, {
    title: currentLecture?.title || '',
    duration: currentLecture?.duration || 0,
  });

  const now = useReviewClock();
  const dueCount = dailyDeck(flashcards, reviewedToday(parsed?.revision.cards, now), now).length;

  // Opening another lecture ends a revision round started from the exam screen.
  useEffect(() => {
    setExamRevision(current => (current && current.videoId !== videoId ? null : current));
  }, [videoId]);
  useEffect(() => {
    if (
      !examRevision ||
      examRevision.status !== 'active' ||
      !examRevision.rated ||
      examRevision.videoId !== videoId ||
      dueCount > 0
    )
      return;
    const {examId, round} = examRevision;
    setExamRevision(current => current && {...current, status: 'done'});
    void markExamRevised(examId, videoId, round).catch(() =>
      setExamRevision(current => current && {...current, status: 'failed'}),
    );
  }, [examRevision, dueCount, videoId]);
  const weakTopics = useMemo(() => (parsed ? listWeakTopics(parsed.revision) : []), [parsed]);
  const suggestions = useMemo(
    () =>
      parsed
        ? buildSuggestedQuestions({
            chapter: parsed.chapters[0],
            entries: parsed.entries,
            language: parsed.language,
          })
        : [],
    [parsed],
  );

  async function selectLecture(nextId: string, tab?: StudyTab, lang?: string) {
    if (isDrawerViewport()) setLibraryOpen(false);
    setReviewMode(false);
    setExamMode(null);
    const saved = asRecord(lecturePreferences.current[nextId]);
    const nextTab = tab || TABS.find(item => item.id === saved?.tab)?.id;
    if (nextTab) setActiveTab(nextTab);
    const nextLang = isSupportedLanguage(lang) ? lang : saved?.language;
    await loadLecturesAndActive(nextId, isSupportedLanguage(nextLang) ? nextLang : undefined);
  }

  /** A Today quest shortcut: open the lecture where the work is, then the tab where it is done. */
  function openQuest(target: QuestTarget) {
    if (target.review) {
      openReview();
      return;
    }
    setReviewMode(false);
    if (target.videoId && target.videoId !== videoId) {
      void selectLecture(target.videoId, target.tab, target.language);
      return;
    }
    if (target.language && target.language !== language) selectLang(target.language);
    selectTab(target.tab);
  }

  function selectLang(nextLang: string) {
    if (!isSupportedLanguage(nextLang)) return;
    if (nextLang !== language) awaitingLanguage.current.add(videoId + ':' + nextLang);
    setLanguage(nextLang);
    setNoteQuestion('');
    setFocusSection(null);
    const url = new URL(location.href);
    url.searchParams.set('lang', nextLang);
    history.replaceState(null, '', url);
  }

  function selectTab(nextTab: StudyTab) {
    if (!hasProductAccess(TAB_FEATURES[nextTab])) return;
    setActiveTab(nextTab);
    if (nextTab !== 'ask') setNoteQuestion('');
    if (nextTab !== 'notes') setFocusSection(null);
    const url = new URL(location.href);
    url.searchParams.set('tab', nextTab);
    history.replaceState(null, '', url);
  }

  async function connectGemini(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = apiInput.trim();
    if (connecting) return;
    if (!trimmed) {
      setConnectError('Error: Paste your Gemini API key before connecting.');
      return;
    }
    setConnecting(true);
    setConnectError('');
    try {
      const granted = await extensionApi()?.permissions?.request?.({origins: [GEMINI_ORIGIN]});
      if (granted === false) {
        setConnectError('Allow Gemini access to connect.');
        return;
      }
      await extensionApi()?.storage?.session?.set?.({geminiKey: trimmed});
      setGeminiKey(trimmed);
      setAiState(await getAiRuntimeState(trimmed));
      setApiInput('');
      setAskError('');
      setPracticeError(null);
      settingsRef.current?.close();
    } catch {
      setConnectError('Could not connect Gemini. Try again.');
    } finally {
      setConnecting(false);
    }
  }

  async function openExternal(url: string) {
    const tabs = extensionApi()?.tabs;
    if (tabs?.create) await tabs.create({url});
    else window.open(url, '_blank', 'noopener');
  }

  /** Plays a playlist entry where it lives: studied lectures open here; new ones open on YouTube (inside the playlist) or in the NoteStream Player. */
  async function playPlaylistEntry(
    entry: PlaylistEntry,
    playlist: Playlist | null = activePlaylist ?? stepperPlaylist,
  ) {
    if (playlist && playlist.id !== activePlaylistId) setActivePlaylistId(playlist.id);
    if (savedIds.has(entry.videoId)) {
      await selectLecture(entry.videoId);
      return;
    }
    if (localLectureId(entry.videoId)) {
      await openLocalPlayerTab(entry.videoId, 0, playlist?.id);
      return;
    }
    await openExternal(
      isYouTubeVideoId(entry.videoId)
        ? youtubeWatchUrl(entry.videoId, playlist?.source?.listId)
        : videoLink(entry.videoId, 0),
    );
  }

  function openPlaylist(playlist: Playlist) {
    setActivePlaylistId(playlist.id);
    setSidebarView('playlists');
    const resume = resumeEntry(playlist, watched);
    if (resume && savedIds.has(resume.videoId) && resume.videoId !== videoId) void selectLecture(resume.videoId);
  }

  function resumeLink(start: number) {
    const listId = stepperPlaylist?.source?.listId;
    return listId && isYouTubeVideoId(videoId) ? youtubeWatchUrl(videoId, listId, start) : videoLink(videoId, start);
  }

  function openReview() {
    if (!hasProductAccess('flashcards')) return;
    if (isDrawerViewport()) setLibraryOpen(false);
    setExamMode(null);
    setReviewMode(true);
  }

  /** Exam mode: '' the nearest exam, 'new' the create form (optionally from a playlist), else an exam id. */
  function openExam(id = '', playlistId = '') {
    if (!hasProductAccess('exams')) return;
    if (isDrawerViewport()) setLibraryOpen(false);
    setReviewMode(false);
    setExamRevision(null);
    setExamPreset(playlistId);
    setExamMode(id);
  }

  function jumpToVideo(start: number) {
    return jumpToLecture(videoId, start);
  }

  async function jumpToLecture(id: string, start: number) {
    if (localLectureId(id)) {
      await openLocalPlayerTab(id, start);
      return;
    }
    const url = videoLink(id, start);
    const tabs = extensionApi()?.tabs;
    if (tabs?.create) await tabs.create({url});
    else window.open(url, '_blank', 'noopener');
  }

  async function persistPart(part: string, value: unknown) {
    const misses =
      parsed && part === 'practice:' + parsed.language + ':quiz'
        ? quizMissParts(parsed.language, parsed.entries, parsed.quizResult, parsed.archive, Date.now(), true)
        : [];
    const updates: StudyPart[] = [...misses, [part, value]];
    await writeHistory(videoId, updates);
    if (currentVideo.current === videoId)
      setRecords(prev => [
        ...prev.filter(row => !updates.some(([key]) => key === row.part)),
        ...updates.map(([part, value]) => ({videoId, part, value})),
      ]);
    notifyHistoryChange('study-updated', videoId);
  }

  async function handleAsk(question: string) {
    if (!hasProductAccess('ask')) return;
    if (!parsed || askPending) return;
    setAskError('');
    const retrieved = retrieveLectureContext({
      question,
      rows: parsed.rows,
      entries: parsed.entries,
      chapters: parsed.chapters,
      scope: parsed.scope,
      watchedThrough: parsed.watchedThrough,
      currentChapter: parsed.chapters[0] ?? null,
    });

    if (retrieved.spoilerBlocked) {
      const turn = {
        id: crypto.randomUUID(),
        question,
        found: false,
        refusal: 'This has not appeared in the lecture yet.',
        segments: [],
        createdAt: Date.now(),
      };
      await persistPart('chat:' + parsed.language, [...parsed.chat, turn].slice(-MAX_CHAT_TURNS));
      return;
    }

    if (!retrieved.rows.length) {
      const turn = {
        id: crypto.randomUUID(),
        question,
        found: false,
        refusal: 'Not found in this lecture.',
        segments: [],
        createdAt: Date.now(),
      };
      await persistPart('chat:' + parsed.language, [...parsed.chat, turn].slice(-MAX_CHAT_TURNS));
      return;
    }

    const runtime = await getAiRuntimeState(geminiKey);
    setAiState(runtime);
    const hasAi = runtime.engine === 'gemini' ? Boolean(geminiKey) : runtime.engine === 'chrome' && runtime.chromeReady;
    if (!hasAi) {
      setAskError('Connect Gemini or enable Chrome Built-in AI to ask questions.');
      settingsRef.current?.showModal();
      return;
    }

    const controller = new AbortController();
    askAbortRef.current = controller;
    setAskPending(true);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 45000);

    try {
      const result = await answerLectureQuestion({
        geminiKey,
        question,
        context: {
          language: parsed.language,
          history: parsed.chat.slice(-4),
          captions: retrieved.rows,
          notes: retrieved.notes,
          chapterTitle: parsed.chapters[0]?.title || '',
        },
        signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        const turn = {
          id: crypto.randomUUID(),
          question,
          found: result.found,
          refusal: result.found ? '' : 'Not found in this lecture.',
          segments: result.segments,
          createdAt: Date.now(),
        };
        await persistPart('chat:' + parsed.language, [...parsed.chat, turn].slice(-MAX_CHAT_TURNS));
      }
    } catch (error) {
      if (!controller.signal.aborted || timedOut) {
        setAskError(
          timedOut
            ? 'Gemini timed out. Try again.'
            : error instanceof TypeError
              ? 'Could not reach Gemini. Try again.'
              : error instanceof Error
                ? error.message
                : 'Could not finish the request. Try again.',
        );
      }
    } finally {
      clearTimeout(timer);
      if (askAbortRef.current === controller) {
        askAbortRef.current = null;
        setAskPending(false);
      }
    }
  }

  async function handleClearChat() {
    if (!parsed) return;
    askAbortRef.current?.abort();
    setAskPending(false);
    setAskError('');
    await persistPart('chat:' + parsed.language, []);
  }

  async function handleGeneratePractice(kind: PracticeTab) {
    if (!hasProductAccess('practice')) return;
    if (!parsed || practiceBusy) return;
    const runtime = await getAiRuntimeState(geminiKey);
    setAiState(runtime);
    const hasAi = runtime.engine === 'gemini' ? Boolean(geminiKey) : runtime.engine === 'chrome' && runtime.chromeReady;
    if (!hasAi) {
      setPracticeError({
        kind,
        message:
          'Connect Gemini or enable Chrome Built-in AI to generate ' +
          (kind === 'quiz' ? 'a quiz.' : 'interview questions.'),
      });
      settingsRef.current?.showModal();
      return;
    }
    const readyEntries = parsed.entries.filter(entry => entry.state === 'ready' && entry.topics?.length);
    const topics = readyEntries.flatMap(entry => {
      const ratings = entry.edits?.ratings ?? {};
      return (entry.topics ?? []).flatMap((topic, index) => {
        if (ratings[String(index)]?.rating === 'bad') return [];
        return [{...topic, chapter: entry.chapter?.title}];
      });
    });
    if (!topics.length) {
      setPracticeError({
        kind,
        message: 'Generate study notes first (and make sure not all topics are marked “Needs work”).',
      });
      return;
    }

    const controller = new AbortController();
    practiceAbortRef.current = controller;
    setPracticeBusy(kind);
    setPracticeError(null);
    let timedOut = false;
    // Long enough for Gemini's own retries of a busy server (2 s and 4 s back-off) on top of a slow answer.
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 75000);

    try {
      const questions = await generateStudyPractice({
        geminiKey,
        kind,
        language: parsed.language,
        topics,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        const result = {
          kind,
          questions,
          sectionCount: readyEntries.length,
          answers: Array(questions.length).fill(undefined),
          graded: false,
        };
        await persistPart('practice:' + parsed.language + ':' + kind, result);
      }
    } catch (error) {
      if (!controller.signal.aborted || timedOut) {
        // Nothing here retries on its own (the client already did), so a passing failure says what to do.
        const code = asRecord(error)?.code;
        const passing = code === 'quota' || code === 'network';
        setPracticeError({
          kind,
          message: timedOut
            ? 'Gemini took too long to answer. Try again.'
            : error instanceof TypeError
              ? 'Could not reach Gemini. Check your connection and try again.'
              : error instanceof Error
                ? error.message + (passing ? ' Try again in a minute.' : '')
                : 'Could not finish the request. Try again.',
        });
      }
    } finally {
      clearTimeout(timer);
      if (practiceAbortRef.current === controller) {
        practiceAbortRef.current = null;
        setPracticeBusy(null);
      }
    }
  }

  async function handleSaveQuiz(answers: (number | null | undefined)[], graded: boolean, questions: QuizQuestion[]) {
    if (!parsed?.quizResult || parsed.quizResult.questions !== questions || (graded && parsed.quizResult.graded))
      return;
    const nextResult = {...parsed.quizResult, answers, graded};
    const misses = quizMissParts(
      parsed.language,
      parsed.entries,
      graded ? nextResult : parsed.quizResult,
      parsed.archive,
      Date.now(),
      !graded,
    );
    const updates: StudyPart[] = [...misses, ['practice:' + parsed.language + ':quiz', nextResult]];
    if (graded) {
      const correct = questions.filter((question, i) => answers[i] === question.correctIndex).length;
      const revision = await changeRevision(
        videoId,
        parsed.language,
        current => ({
          ...current,
          weakTopics: recordQuizWeakTopics(current.weakTopics, parsed.entries, nextResult),
        }),
        updates,
      );
      // After the write, so this quiz's own misses count as open weak topics for the fix quest.
      void recordStudy({
        type: 'quiz',
        videoId,
        language: parsed.language,
        key: quizKey(questions),
        correct,
        total: questions.length,
      });
      updates.push(['revision:' + parsed.language, revision]);
      setRecords(prev => {
        if (currentVideo.current !== videoId) return prev;
        const filtered = prev.filter(item => !updates.some(([part]) => item.part === part));
        return [...filtered, ...updates.map(([part, value]) => ({videoId, part, value}))];
      });
    } else {
      setRecords(prev => {
        if (currentVideo.current !== videoId) return prev;
        const filtered = prev.filter(item => !updates.some(([part]) => item.part === part));
        return [...filtered, ...updates.map(([part, value]) => ({videoId, part, value}))];
      });
      await writeHistory(videoId, updates);
    }
    notifyHistoryChange('study-updated', videoId);
  }

  async function updateRevision(update: (current: Revision) => Revision) {
    if (!parsed) return false;
    const part = 'revision:' + parsed.language;
    let changed = false;
    const value = await changeRevision(videoId, parsed.language, current => {
      const next = update(current);
      changed = next !== current;
      return next;
    });
    setRecords(prev =>
      prev.some(row => row.videoId === videoId)
        ? [...prev.filter(row => row.part !== part), {videoId, part, value}]
        : prev,
    );
    return changed;
  }

  async function handleReviewCard(card: Flashcard, rating: Rating) {
    const language = parsed?.language;
    let prior: Revision['cards'][string] | undefined;
    let resolved: ReturnType<typeof newlyResolvedTopics> = [];
    const examDay = await examDayFor(videoId).catch(() => undefined);
    const changed = await updateRevision(current => {
      const next = rateRevision(current, card, rating, Date.now(), examDay);
      prior = current.cards[card.id];
      resolved = next === current ? [] : newlyResolvedTopics(current.weakTopics, next.weakTopics);
      return next;
    });
    // Only a rating the revision accepted earns XP, so a refused rating cannot feed quests.
    if (!changed || !language) return changed;
    setExamRevision(current => (current?.videoId === videoId && !current.rated ? {...current, rated: true} : current));
    void noteReviewed(isNewCard({sourceType: card.sourceType, state: prior}));
    void recordStudy({
      type: 'card',
      cardId: (card.videoId ?? videoId) + ':' + card.id,
      rating,
      previous: prior
        ? {intervalDays: prior.intervalDays, reps: prior.reps, lastReviewedAt: prior.lastReviewedAt}
        : null,
    });
    for (const {topicKey, missedAt} of resolved)
      void recordStudy({type: 'weak-resolved', videoId, language, topicKey, missedAt});
    return changed;
  }

  function handleResolveWeak(key: string) {
    return updateRevision(current => resolveTopic(current, key));
  }

  function handleExportAnki() {
    if (!hasProductAccess('exports')) return;
    if (!parsed || !flashcards.length) return;
    const filename = 'lecture-notes-' + parsed.lecture.id.replace(/[^\w-]/g, '') + '-' + parsed.language + '-anki';
    downloadFile(
      exportAnkiTsv(flashcards, parsed.lecture.title),
      'text/tab-separated-values;charset=utf-8',
      'tsv',
      filename,
    );
  }

  const activePracticeResult = activeTab === 'quiz' ? parsed?.quizResult : parsed?.interviewResult;
  const readySections = parsed?.entries.filter(entry => entry.state === 'ready' && entry.topics?.length).length ?? 0;
  const noteTopics =
    parsed?.entries.reduce((sum, entry) => sum + (entry.state === 'ready' ? (entry.topics?.length ?? 0) : 0), 0) ?? 0;
  const sectionsText = (count: number) => `${count} ${count === 1 ? 'section' : 'sections'} of notes`;
  const usingBuiltIn = aiState?.engine === 'chrome' && aiState.chromeReady && (!geminiKey || aiState.mode === 'chrome');
  const aiReady = Boolean(geminiKey && aiState?.engine !== 'chrome') || Boolean(usingBuiltIn);
  /** Known (not still loading) to have no AI: Generate then opens settings, so it says so. */
  const needsAi = aiState !== null && !aiReady;
  const practiceBusyHere = practiceBusy !== null && practiceBusy === activeTab;
  const practiceErrorHere = practiceError?.kind === activeTab ? practiceError.message : '';

  async function handleSwitchAiMode(nextMode: AiMode) {
    await setAiMode(nextMode);
    setAiState(await getAiRuntimeState(geminiKey));
  }

  async function handleEnableChromeAi() {
    setChromeDownloadPct(0);
    try {
      await activateChromeAi(pct => setChromeDownloadPct(pct));
      setAiState(await getAiRuntimeState(geminiKey));
    } catch (error) {
      setConnectError(error instanceof Error ? error.message : 'Could not enable Chrome Built-in AI.');
    } finally {
      setChromeDownloadPct(null);
    }
  }

  const connectionFooter = (
    <div className="studio-connection-footer tw:mt-2 tw:flex tw:flex-wrap tw:items-center tw:gap-3 tw:rounded-2xl tw:border tw:border-dashed tw:border-line tw:bg-canvas/60 tw:p-2.5">
      <button
        type="button"
        onClick={() => settingsRef.current?.showModal()}
        className="studio-connect-button tw:group tw:inline-flex tw:min-h-9 tw:cursor-pointer tw:items-center tw:gap-2 tw:rounded-full tw:border-0 tw:bg-lavender tw:px-4 tw:text-sm tw:font-bold tw:text-accent tw:transition tw:duration-200 tw:hover:-translate-y-0.5 tw:hover:shadow-md tw:active:scale-95"
      >
        <span
          aria-hidden="true"
          className="tw:inline-flex tw:transition-transform tw:duration-500 tw:group-hover:rotate-[20deg] tw:group-hover:scale-125"
        >
          <StudioIcon name="sparkles" size={17} />
        </span>
        {geminiKey && aiState?.mode !== 'chrome'
          ? 'Gemini connected'
          : usingBuiltIn
            ? 'Built-in AI active'
            : 'Connect Gemini'}
      </button>
      <span
        className="studio-connection-status tw:inline-flex tw:items-center tw:gap-2 tw:text-sm tw:font-semibold tw:text-muted"
        role="status"
      >
        {aiReady ? (
          <>
            <span aria-hidden="true" className="tw:relative tw:flex tw:size-2.5">
              <span className="tw:absolute tw:inline-flex tw:size-full tw:rounded-full tw:bg-good tw:opacity-70 tw:anim:animate-ping" />
              <span className="tw:relative tw:inline-flex tw:size-2.5 tw:rounded-full tw:bg-good" />
            </span>{' '}
            Ready for your questions
          </>
        ) : (
          <>
            <span aria-hidden="true">🔌</span> Connect AI to ask questions
          </>
        )}
      </span>
    </div>
  );

  function handleTabKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    const index = allowedTabs.findIndex(tab => tab.id === activeTab);
    if (index === -1) return;
    let nextIndex = -1;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % allowedTabs.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + allowedTabs.length) % allowedTabs.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = allowedTabs.length - 1;
    if (nextIndex === -1) return;
    event.preventDefault();
    const nextTab = allowedTabs[nextIndex].id;
    selectTab(nextTab);
    event.currentTarget.querySelector<HTMLButtonElement>(`#study-tab-${nextTab}`)?.focus();
  }

  /** A local video has no web address to follow: open it in the player instead. */
  function resume(event: {preventDefault: () => void}, at: number) {
    if (!localLectureId(videoId)) return;
    event.preventDefault();
    void openLocalPlayerTab(videoId, at);
  }

  return (
    <>
      <header className="app-header" ref={headerRef}>
        <div className="brand">
          <BrandMark size={46} />
          <h1 className="ns-wordmark">
            Study <span className="ns-wordmark-accent">Studio</span>
          </h1>
        </div>
        <div className="header-actions">
          <XpBadge comfort={comfort} />
          <SignInButton />
          {canReview && (
            <button
              type="button"
              id="studio-review-button"
              className="export-button tw:transition tw:duration-200 tw:hover:-translate-y-0.5 tw:hover:shadow-md tw:active:scale-95"
              aria-pressed={reviewMode}
              onClick={() => (reviewMode ? setReviewMode(false) : openReview())}
              title={
                reviewSummary?.count ? `${reviewSummary.count} cards due across your lectures` : 'Review all lectures'
              }
            >
              <StudioIcon name="cards" size={18} /> <span className="studio-review-label">Review all</span>
              {!!reviewSummary?.count && (
                <span
                  className="study-tab-badge tw:rounded-full tw:bg-accent tw:px-2 tw:text-xs tw:font-extrabold tw:text-on-accent"
                  data-review-count=""
                >
                  {reviewSummary.count}
                </span>
              )}
            </button>
          )}
          {canUseExams && (
            <button
              type="button"
              id="studio-exam-button"
              className="export-button tw:transition tw:duration-200 tw:hover:-translate-y-0.5 tw:hover:shadow-md tw:active:scale-95"
              aria-pressed={examMode !== null}
              onClick={() =>
                examMode !== null ? setExamMode(null) : openExam(nextExam ? nextExam.id : exams?.length ? '' : 'new')
              }
              title={
                nextExam
                  ? `${nextExam.title} · ${formatExamDays(daysBetween(dayKey(new Date()), nextExam.examDay))}`
                  : 'Plan an exam'
              }
            >
              <StudioIcon name="calendar" size={18} /> <span className="studio-review-label">Exam</span>
              {nextExam && (
                <span className="study-tab-badge" data-exam-days="">
                  {formatExamDays(daysBetween(dayKey(new Date()), nextExam.examDay), true)}
                </span>
              )}
            </button>
          )}
          {/* Secondary tools sit together as one quiet icon group, so the two study actions stand out. */}
          <div className="header-tools" role="group" aria-label="Studio tools">
            <ThemeGallery comfort={comfort} />
            <ThemeCycleButton comfort={comfort} id="studio-theme-toggle" />
            <button
              type="button"
              id="studio-library-toggle"
              className="icon-button"
              aria-label="Library"
              title="Library"
              aria-expanded={libraryOpen}
              aria-controls="studio-library"
              onClick={() => setLibraryOpen(value => !value)}
            >
              <StudioIcon name="library" size={18} />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Study Studio settings"
              title="Study Studio settings"
              onClick={() => settingsRef.current?.showModal()}
            >
              <StudioIcon name="settings" />
            </button>
          </div>
        </div>
      </header>

      <dialog
        className="studio-settings"
        ref={settingsRef}
        aria-labelledby="studio-settings-title"
        onClose={() => {
          setApiInput('');
          setConnectError('');
        }}
      >
        {accountOrigin && (
          <details>
            <summary>NoteStream account</summary>
            <WorkspaceAccount />
          </details>
        )}
        <div className="studio-settings-heading">
          <div>
            <h2 id="studio-settings-title">Studio settings</h2>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close settings"
            onClick={() => settingsRef.current?.close()}
          >
            <StudioIcon name="close" />
          </button>
        </div>
        <form className="study-connect-bar" onSubmit={connectGemini} noValidate>
          <div className="study-connect-copy">
            <strong>{geminiKey ? 'Gemini is connected' : 'Connect Gemini'}</strong>
            <span>
              Ask questions and create quizzes with your Gemini API key. Saved notes and flashcards work without it.
            </span>
          </div>
          <div className="study-connect-inputs">
            <input
              type="password"
              value={apiInput}
              onChange={event => {
                setApiInput(event.currentTarget.value);
                if (connectError) setConnectError('');
              }}
              placeholder={geminiKey ? 'Paste a replacement API key' : 'Paste Gemini API key (AIza...)'}
              aria-label="Gemini API key"
              aria-invalid={connectError ? 'true' : 'false'}
              aria-describedby={connectError ? 'study-connect-error' : undefined}
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" className="primary" disabled={connecting}>
              {connecting ? 'Connecting…' : geminiKey ? 'Update key' : 'Connect'}
            </button>
          </div>
          {connectError && (
            <p id="study-connect-error" className="ask-error study-connect-error" role="status">
              {connectError}
            </p>
          )}
        </form>
        <p className="studio-settings-note">Your key is kept for this browser session.</p>
        <div className="studio-appearance">
          <div>
            <strong>AI Engine</strong>
            <p>Switch between Chrome Built-in AI (free, on-device) and Gemini Cloud API.</p>
          </div>
          <div className="reading-segmented" role="group" aria-label="AI engine mode">
            <button
              id="study-ai-auto"
              type="button"
              aria-pressed={(aiState?.mode ?? 'auto') === 'auto'}
              onClick={() => void handleSwitchAiMode('auto')}
            >
              Auto
            </button>
            <button
              id="study-ai-chrome"
              type="button"
              aria-pressed={aiState?.mode === 'chrome'}
              onClick={() => void handleSwitchAiMode('chrome')}
            >
              Built-in AI
            </button>
            <button
              id="study-ai-gemini"
              type="button"
              aria-pressed={aiState?.mode === 'gemini'}
              onClick={() => void handleSwitchAiMode('gemini')}
            >
              Gemini Key
            </button>
          </div>
        </div>
        {aiState?.needsDownload && (
          <div className="studio-appearance">
            <div>
              <strong>Chrome Built-in AI</strong>
              <p>Download Chrome’s on-device model once to run Ask and quizzes without an API key.</p>
            </div>
            <button
              id="study-enable-chrome-ai"
              type="button"
              className="primary"
              disabled={chromeDownloadPct !== null}
              onClick={() => void handleEnableChromeAi()}
            >
              {chromeDownloadPct !== null ? `Downloading (${chromeDownloadPct}%)…` : 'Enable Built-in AI'}
            </button>
          </div>
        )}
        <ReviewSettingsFields onSaved={() => setReviewVersion(value => value + 1)} />
        <ReminderSettingsFields />
      </dialog>

      <dialog
        className="studio-library-manager"
        ref={managerRef}
        aria-labelledby="studio-library-manager-title"
        onClose={() => {
          setManagerOpen(false);
          void refreshSavedData();
        }}
      >
        <div className="studio-manager-heading">
          <div>
            <h2 id="studio-library-manager-title">Manage library</h2>
          </div>
          <button type="button" aria-label="Close library manager" onClick={() => managerRef.current?.close()}>
            <StudioIcon name="close" />
          </button>
        </div>
        {managerOpen && (
          <LibraryManager
            onOpenLecture={lecture => {
              managerRef.current?.close();
              void selectLecture(lecture.videoId, 'notes');
            }}
          />
        )}
      </dialog>

      <div className={libraryOpen ? 'studio-shell' : 'studio-shell is-library-collapsed'}>
        {libraryOpen && (
          <div
            className="studio-library-backdrop tw:hidden tw:max-[980px]:fixed tw:max-[980px]:inset-0 tw:max-[980px]:z-40 tw:max-[980px]:block tw:max-[980px]:bg-black/40 tw:max-[980px]:backdrop-blur-sm tw:anim:animate-fade-in"
            aria-hidden="true"
            onClick={() => setLibraryOpen(false)}
          />
        )}
        {libraryOpen && (
          <LectureSidebar
            lectures={lectures}
            openedAt={openedAt}
            videoId={reviewMode || examMode !== null ? '' : videoId}
            onSelect={id => void selectLecture(id)}
            onManage={() => {
              setManagerOpen(true);
              if (isDrawerViewport()) setLibraryOpen(false);
            }}
            onClose={() => setLibraryOpen(false)}
            view={sidebarView}
            onChangeView={setSidebarView}
            playlists={playlists}
            activePlaylist={activePlaylist}
            watched={watched}
            onOpenPlaylist={openPlaylist}
            onClosePlaylist={() => setActivePlaylistId('')}
            onPlanExam={canUseExams ? playlist => openExam('new', playlist.id) : undefined}
            onPlayEntry={entry => void playPlaylistEntry(entry, activePlaylist)}
            review={
              canReview && lectures.length
                ? {
                    count: reviewSummary?.count ?? 0,
                    lectures: reviewSummary?.lectures ?? 0,
                    minutes: reviewSummary?.minutes ?? 0,
                    active: reviewMode,
                    onOpen: openReview,
                  }
                : undefined
            }
          />
        )}
        <main className="library-main studio-main">
          {loadError && (
            <div className="studio-load-error" role="alert">
              <p>{loadError}</p>
              <button type="button" onClick={() => void loadLecturesAndActive(videoId, language)}>
                Try again
              </button>
            </div>
          )}
          {loading ? (
            <div className="empty">
              <h3>Loading study workspace…</h3>
            </div>
          ) : !lectures.length && examMode === null ? (
            <div className="empty">
              <span className="empty-mark" aria-hidden="true">
                <i />
                <i />
              </span>
              <h3>No saved lectures yet</h3>
              <ol className="tw:mx-auto tw:my-5 tw:grid tw:max-w-2xl tw:list-none tw:gap-3 tw:p-0 tw:text-left tw:sm:grid-cols-3">
                {[
                  [
                    'Open a lecture',
                    'On YouTube or Udemy, any page with a captioned video, or a video file on your computer.',
                  ],
                  ['Start NoteStream', 'Click the NoteStream icon to open the side panel and take notes as you watch.'],
                  ['Study it here', 'Your notes, quizzes and flashcards appear in this Studio.'],
                ].map(([title, text], index) => (
                  <li
                    key={title}
                    className="tw:grid tw:content-start tw:gap-2 tw:rounded-2xl tw:border tw:border-line tw:bg-canvas tw:p-4"
                  >
                    <span
                      aria-hidden="true"
                      className="tw:grid tw:size-8 tw:place-items-center tw:rounded-full tw:bg-accent tw:text-sm tw:font-extrabold tw:text-on-accent"
                    >
                      {index + 1}
                    </span>
                    <strong className="tw:text-sm tw:text-ink">{title}</strong>
                    <span className="tw:text-sm tw:text-muted">{text}</span>
                  </li>
                ))}
              </ol>
              <p>
                You can also import a YouTube playlist from <strong>Library → Playlists</strong>.
              </p>
              {canUseExams && (
                <p>
                  Preparing for an exam?{' '}
                  <button
                    type="button"
                    id="studio-empty-exam"
                    className="pl-link-button"
                    onClick={() => openExam('new')}
                  >
                    Plan an exam or import an exam pack
                  </button>
                  .
                </p>
              )}
            </div>
          ) : examMode !== null ? (
            <ExamMode
              examId={examMode}
              lectures={lectures}
              playlists={playlists.playlists}
              presetPlaylistId={examPreset}
              onCreatePlaylist={playlists.create}
              reviewLeft={reviewSummary ? reviewSummary.count : null}
              onSelectExam={id => setExamMode(id)}
              onExit={() => setExamMode(null)}
              onOpenReview={openReview}
              onOpenLecture={(id, tab, revise) => {
                setExamRevision(revise ? {...revise, videoId: id, rated: false, status: 'active'} : null);
                void selectLecture(id, tab);
              }}
              onJump={(id, start) => jumpToLecture(id, start)}
            />
          ) : reviewMode ? (
            <GlobalReview
              version={reviewVersion}
              onExit={() => setReviewMode(false)}
              onJump={(id, start) => jumpToLecture(id, start)}
              onOpenLecture={(id, lang) => void selectLecture(id, 'flashcards', lang)}
            />
          ) : (
            <>
              <section
                ref={setContextBar}
                className="study-context-bar tw:relative tw:overflow-hidden tw:rounded-3xl tw:shadow-sm tw:anim:animate-rise-in"
                aria-label="Lecture and language selector"
              >
                <span
                  aria-hidden="true"
                  className="tw:absolute tw:inset-x-0 tw:top-0 tw:h-1 tw:bg-linear-to-r tw:from-accent tw:via-good tw:to-accent"
                />
                <div className="study-context-top">
                  <div className="study-select-group study-select-lecture">
                    <h2 className="studio-lecture-title">{currentLecture?.title || videoId}</h2>
                    <p className="studio-lecture-meta">
                      <span>
                        {noteTopics ? `${noteTopics} ${noteTopics === 1 ? 'topic' : 'topics'}` : 'No notes yet'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {parsed?.watchedThrough
                          ? `${timestamp(parsed.watchedThrough)}${currentLecture?.duration ? ' / ' + timestamp(currentLecture.duration) : ''} watched`
                          : 'Not started'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <button
                        id="study-lecture"
                        className="studio-change-lecture"
                        type="button"
                        value={videoId}
                        aria-controls="studio-library"
                        aria-expanded={libraryOpen}
                        onClick={() => {
                          setLibraryOpen(true);
                          requestAnimationFrame(() => document.getElementById('studio-library-search')?.focus());
                        }}
                      >
                        Change lecture
                      </button>
                    </p>
                    {!!parsed?.watchedThrough && !!currentLecture?.duration && (
                      <div className="tw:mt-1 tw:flex tw:max-w-md tw:items-center tw:gap-2" aria-hidden="true">
                        <span className="tw:h-2 tw:flex-1 tw:overflow-hidden tw:rounded-full tw:bg-line">
                          <span
                            className="tw:block tw:h-full tw:rounded-full tw:bg-linear-to-r tw:from-accent tw:to-good tw:transition-[width] tw:duration-1000 tw:ease-out"
                            style={{
                              width:
                                Math.min(100, Math.round((parsed.watchedThrough / currentLecture.duration) * 100)) +
                                '%',
                            }}
                          />
                        </span>
                        <span className="tw:text-xs tw:font-extrabold tw:tabular-nums tw:text-accent">
                          {Math.min(100, Math.round((parsed.watchedThrough / currentLecture.duration) * 100))}%
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="study-context-actions">
                    <div className="study-select-group study-select-lang">
                      <label htmlFor="study-lang">Language</label>
                      <select
                        id="study-lang"
                        value={language}
                        onChange={event => selectLang(event.currentTarget.value)}
                      >
                        {LANGUAGE_IDS.map(id => (
                          <option key={id} value={id}>
                            {LANGUAGES[id].label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <SaveToPlaylist
                      api={playlists}
                      className="pl-button studio-save-button"
                      entry={{
                        videoId,
                        title: currentLecture?.title || videoMeta.meta?.title || videoId,
                        duration: currentLecture?.duration || videoMeta.meta?.duration || 0,
                        channel: videoMeta.meta?.channel || undefined,
                        thumbnail: videoMeta.meta?.thumbnail || youtubeThumbnail(videoId) || undefined,
                      }}
                    />
                    {parsed && (
                      <a
                        className="library-link-button tw:group tw:relative tw:overflow-hidden tw:rounded-xl tw:border-0 tw:bg-linear-to-br tw:from-accent tw:to-accent-hover tw:font-extrabold tw:text-on-accent tw:shadow-lg tw:transition tw:duration-200 tw:hover:-translate-y-0.5 tw:hover:shadow-xl tw:active:scale-95"
                        href={resumeLink(parsed.watchedThrough)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={event => resume(event, parsed.watchedThrough)}
                      >
                        <span aria-hidden="true">▶</span>{' '}
                        {parsed.watchedThrough > 0 ? 'Resume at ' + timestamp(parsed.watchedThrough) : 'Open video'}
                        <span
                          aria-hidden="true"
                          className="tw:inline-flex tw:transition-transform tw:duration-200 tw:group-hover:translate-x-0.5 tw:group-hover:-translate-y-0.5"
                        >
                          <StudioIcon name="arrow" size={16} />
                        </span>
                      </a>
                    )}
                  </div>
                </div>
                {stepperPlaylist && (
                  <PlaylistStepper
                    playlist={stepperPlaylist}
                    currentId={videoId}
                    onPlay={entry => void playPlaylistEntry(entry, stepperPlaylist)}
                  />
                )}
                <VideoDescription
                  meta={videoMeta.meta}
                  status={videoMeta.status}
                  title={currentLecture?.title || videoId}
                  duration={currentLecture?.duration || 0}
                  onSeek={seconds => void jumpToVideo(seconds)}
                  onSave={videoMeta.saveDescription}
                  onReload={videoMeta.reload}
                />
              </section>

              <TodayStrip enabled={comfort.prefs.motivation} onOpen={openQuest} />
              <div className="tw:sticky tw:top-3 tw:z-20 tw:mb-5">
                <nav
                  role="tablist"
                  aria-label="Study tools"
                  onKeyDown={handleTabKeyDown}
                  className="study-tabs tw:flex tw:w-full tw:gap-1.5 tw:overflow-x-auto tw:rounded-2xl tw:border tw:border-line tw:bg-surface/85 tw:p-1.5 tw:shadow-lg tw:backdrop-blur-xl tw:[scrollbar-width:none]"
                >
                  {allowedTabs.map(tab => {
                    const active = activeTab === tab.id;
                    const badge =
                      tab.id === 'ask' && parsed?.chat.length
                        ? String(parsed.chat.length)
                        : tab.id === 'flashcards' && (dueCount > 0 || flashcards.length > 0)
                          ? dueCount > 0
                            ? dueCount + ' due'
                            : String(flashcards.length)
                          : '';
                    return (
                      <button
                        key={tab.id}
                        id={`study-tab-${tab.id}`}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        aria-controls="study-tool-panel"
                        tabIndex={active ? 0 : -1}
                        className={
                          'study-tab tw:group tw:relative tw:flex tw:min-h-12 tw:min-w-max tw:flex-1 tw:cursor-pointer tw:items-center tw:justify-center tw:gap-2 tw:rounded-xl tw:border-0 tw:px-4 tw:text-[15px] tw:font-bold tw:transition tw:duration-200 tw:after:hidden ' +
                          (active
                            ? 'is-active tw:bg-linear-to-br tw:from-accent tw:to-accent-hover tw:text-on-accent tw:shadow-md tw:anim:animate-tab-in'
                            : 'tw:bg-transparent tw:text-muted tw:hover:bg-lavender tw:hover:text-accent tw:active:scale-95')
                        }
                        onClick={() => selectTab(tab.id)}
                      >
                        <span
                          aria-hidden="true"
                          className={
                            'tw:grid tw:size-7 tw:place-items-center tw:rounded-lg tw:transition tw:duration-300 ' +
                            (active ? 'tw:bg-white/20' : 'tw:group-hover:-rotate-6 tw:group-hover:scale-110')
                          }
                        >
                          <StudioIcon name={tab.icon} size={17} />
                        </span>
                        <span>{tab.label}</span>
                        {badge && (
                          <span
                            className={
                              'study-tab-badge tw:m-0 tw:rounded-full tw:px-2 tw:py-0.5 tw:text-xs tw:font-extrabold tw:tabular-nums ' +
                              (active
                                ? 'tw:bg-white/25 tw:text-on-accent'
                                : 'tw:bg-accent tw:text-on-accent tw:shadow-sm')
                            }
                          >
                            {badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </nav>
                {/* Out of flow, so appearing never shifts the page under the reader. */}
                {contextHidden && (
                  <div
                    data-compact-context=""
                    className="tw:absolute tw:inset-x-2 tw:top-full tw:mt-1 tw:flex tw:items-center tw:gap-3 tw:rounded-xl tw:border tw:border-line tw:bg-surface tw:px-3 tw:py-1.5 tw:shadow-md"
                  >
                    <span className="tw:min-w-0 tw:flex-1 tw:truncate tw:text-sm tw:font-bold tw:text-ink">
                      {currentLecture?.title || videoId}
                    </span>
                    {!!parsed?.watchedThrough && !!currentLecture?.duration && (
                      <span className="tw:flex-none tw:text-xs tw:font-bold tw:tabular-nums tw:text-muted">
                        {Math.min(100, Math.round((parsed.watchedThrough / currentLecture.duration) * 100))}% watched
                      </span>
                    )}
                    {parsed && (
                      <a
                        className="tw:flex-none tw:rounded-lg tw:bg-accent tw:px-3 tw:py-1 tw:text-sm tw:font-bold tw:text-on-accent tw:no-underline"
                        href={resumeLink(parsed.watchedThrough)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={event => resume(event, parsed.watchedThrough)}
                      >
                        {parsed.watchedThrough > 0 ? 'Resume' : 'Open video'}
                      </a>
                    )}
                  </div>
                )}
              </div>

              <section
                id="study-tool-panel"
                className="study-stage practice-pane"
                role="tabpanel"
                tabIndex={0}
                aria-labelledby={`study-tab-${activeTab}`}
                data-script={getLanguage(language).script}
              >
                {(activeTab === 'notes' || languageNotes.status === 'confirm') && (
                  <LanguageNotesStatus
                    state={languageNotes}
                    language={language}
                    showing={parsed && parsed.language !== language ? parsed.language : undefined}
                    builtInAi={aiState?.engine === 'chrome'}
                    onConnect={() => settingsRef.current?.showModal()}
                    onRetry={() => setLanguageNotesRun(n => n + 1)}
                    onConfirm={() => {
                      awaitingLanguage.current.delete(videoId + ':' + language);
                      setLanguageNotesRun(n => n + 1);
                    }}
                  />
                )}
                {activeTab === 'notes' && parsed && (
                  <StudyNotes
                    key={videoId + language}
                    notes={parsed}
                    focusSection={focusSection}
                    onExplain={question => {
                      selectTab('ask');
                      setNoteQuestion(question);
                    }}
                    onPractice={selectTab}
                    onRefresh={refreshSavedData}
                    onExportAnki={canExport ? handleExportAnki : undefined}
                  />
                )}
                {activeTab === 'ask' && (
                  <AskLecture
                    key={videoId + language}
                    languageLabel={getLanguage(parsed?.language ?? language).label}
                    footer={connectionFooter}
                    initialQuestion={noteQuestion}
                    ask={{
                      turns: parsed?.chat ?? [],
                      pending: askPending,
                      error: askError,
                      suggestions,
                    }}
                    videoId={videoId}
                    onAsk={handleAsk}
                    onClear={handleClearChat}
                    onJumpTime={jumpToVideo}
                    onJumpNote={sectionId => {
                      selectTab('notes');
                      setFocusSection(sectionId);
                    }}
                  />
                )}

                {activeTab === 'flashcards' && examRevision?.videoId === videoId && (
                  <div
                    role="status"
                    data-exam-revision={examRevision.status}
                    className="tw:mb-3 tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-2 tw:rounded-lg tw:border tw:border-solid tw:border-accent tw:p-3 tw:text-sm"
                  >
                    <span>
                      <StudioIcon name="calendar" size={14} />{' '}
                      {examRevision.status === 'done' ? (
                        <>
                          <strong>Round {examRevision.round} done</strong> for {examRevision.title}.
                        </>
                      ) : examRevision.status === 'failed' ? (
                        <>Could not save round {examRevision.round}. Mark it from the exam plan.</>
                      ) : !examRevision.rated && dueCount === 0 ? (
                        <>
                          No cards are due here today. Read the notes, then mark round {examRevision.round} from the
                          exam plan.
                        </>
                      ) : (
                        <>
                          Revising for <strong>{examRevision.title}</strong>, round {examRevision.round}: finish today’s
                          cards to tick it off.
                        </>
                      )}
                    </span>
                    <button type="button" className="pl-button" onClick={() => openExam(examRevision.examId)}>
                      Back to exam plan
                    </button>
                  </div>
                )}
                {activeTab === 'flashcards' && (
                  <FlashcardsDeck
                    key={videoId + language}
                    states={parsed?.revision.cards}
                    cards={flashcards}
                    weakTopics={weakTopics}
                    videoId={videoId}
                    onReview={handleReviewCard}
                    onResolveWeak={handleResolveWeak}
                    recallHint={comfort.prefs.motivation}
                    onExportAnki={canExport ? handleExportAnki : undefined}
                    onJump={jumpToVideo}
                  />
                )}

                {(activeTab === 'interview' || activeTab === 'quiz') && (
                  <div className="study-practice-panel tw:anim:animate-rise-in" key={activeTab}>
                    <div className="study-practice-head tw:mb-2 tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-4 tw:border-0 tw:border-b tw:border-line tw:pb-5">
                      <div className="studio-practice-title tw:flex tw:min-w-0 tw:items-center tw:gap-4">
                        <span
                          aria-hidden="true"
                          className="tw:grid tw:size-14 tw:flex-none tw:place-items-center tw:rounded-2xl tw:bg-linear-to-br tw:from-accent tw:to-accent-hover tw:text-2xl tw:shadow-lg"
                        >
                          {activeTab === 'quiz' ? '🎯' : '🎤'}
                        </span>
                        <div className="tw:grid tw:min-w-0 tw:gap-1">
                          <h2 className="tw:m-0 tw:text-2xl tw:font-black tw:tracking-tight tw:text-ink">
                            {activeTab === 'quiz' ? 'Quiz challenge' : 'Interview practice'}
                          </h2>
                          <p
                            id="practice-status"
                            role="status"
                            className={
                              'tw:m-0 tw:text-sm ' +
                              (practiceErrorHere ? 'tw:font-semibold tw:text-bad-ink' : 'tw:text-muted')
                            }
                          >
                            {practiceBusyHere
                              ? `Preparing your ${activeTab === 'quiz' ? 'quiz' : 'interview questions'}…`
                              : practiceErrorHere
                                ? practiceErrorHere
                                : practiceBusy
                                  ? `${practiceBusy === 'quiz' ? 'Your quiz is' : 'Your interview questions are'} still being generated. You can generate here once that finishes.`
                                  : activePracticeResult
                                    ? `Based on ${sectionsText(activePracticeResult.sectionCount ?? readySections)}.`
                                    : readySections && needsAi
                                      ? `Connect Gemini or Chrome built-in AI to generate from ${sectionsText(readySections)}.`
                                      : readySections
                                        ? `Ready to generate from ${sectionsText(readySections)}.`
                                        : 'Generate lecture notes in the side panel first.'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={practiceBusy !== null || !readySections}
                        className={
                          (activePracticeResult
                            ? 'pl-button tw:bg-surface tw:text-accent tw:border-2 tw:border-line tw:hover:border-accent tw:hover:bg-lavender'
                            : 'primary tw:border-0 tw:bg-linear-to-br tw:from-accent tw:to-accent-hover tw:text-on-accent tw:shadow-lg tw:hover:shadow-xl') +
                          ' tw:group tw:inline-flex tw:min-h-11 tw:cursor-pointer tw:items-center tw:gap-2 tw:rounded-2xl tw:px-5 tw:text-[15px] tw:font-extrabold tw:transition tw:duration-200 tw:hover:-translate-y-0.5 tw:active:scale-95 tw:disabled:translate-y-0 tw:disabled:cursor-not-allowed tw:disabled:opacity-50'
                        }
                        onClick={() => void handleGeneratePractice(activeTab)}
                      >
                        <span
                          aria-hidden="true"
                          className={
                            'tw:inline-block tw:transition-transform tw:duration-500 ' +
                            (practiceBusyHere ? 'tw:animate-spin' : 'tw:group-hover:rotate-180')
                          }
                        >
                          {needsAi ? '🔌' : activePracticeResult ? '🔄' : '✨'}
                        </span>
                        {needsAi
                          ? `Connect AI to generate ${activeTab === 'quiz' ? 'quiz' : 'interview questions'}`
                          : activePracticeResult
                            ? 'Generate new set'
                            : `Generate ${activeTab === 'quiz' ? 'quiz' : 'interview questions'}`}
                      </button>
                    </div>
                    {practiceBusyHere && !activePracticeResult && (
                      <div className="tw:grid tw:gap-3" aria-hidden="true">
                        {[0, 1, 2].map(i => (
                          <div
                            key={i}
                            style={{animationDelay: i * 120 + 'ms'}}
                            className="tw:h-24 tw:animate-pulse tw:rounded-3xl tw:border-2 tw:border-line tw:bg-linear-to-r tw:from-surface-subtle tw:via-lavender tw:to-surface-subtle"
                          />
                        ))}
                      </div>
                    )}
                    {activeTab === 'quiz' && parsed?.quizResult && (
                      <Quiz
                        result={parsed.quizResult}
                        videoId={videoId}
                        onSaveQuiz={handleSaveQuiz}
                        onJump={jumpToVideo}
                      />
                    )}
                    {activeTab === 'interview' && parsed?.interviewResult && (
                      <InterviewQuestions
                        questions={parsed.interviewResult.questions}
                        videoId={videoId}
                        onJump={jumpToVideo}
                      />
                    )}
                    {connectionFooter}
                  </div>
                )}
              </section>
              <footer className="studio-page-footer">
                <span>
                  <span aria-hidden="true" className="tw:inline-flex tw:anim:animate-wiggle">
                    <StudioIcon name="sparkles" size={15} />
                  </span>{' '}
                  One concept at a time. You’ve got this.
                </span>
                <span>Made for your curious mind.</span>
              </footer>
            </>
          )}
        </main>
      </div>
    </>
  );
}

function mount() {
  let root = document.getElementById('root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'root';
    document.body.replaceChildren(root);
  }
  createRoot(root).render(
    <WorkspaceGate feature="studio" title="Study Studio">
      <StudyApp />
    </WorkspaceGate>,
  );
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount, {once: true});
} else {
  mount();
}
