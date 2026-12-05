import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {GEMINI_ORIGIN, askLecture, generatePractice} from '../../platform/gemini.ts';
import {changeRevision, HISTORY_CHANNEL, listLectures, notifyHistoryChange, readHistory, writeHistory} from '../../platform/storage/history.ts';
import {DEFAULT_LANGUAGE, LANGUAGES, LANGUAGE_IDS, getLanguage, isSupportedLanguage} from '../../domain/languages.ts';
import {cleanRows, timestamp, videoLink} from '../../domain/transcript.ts';
import {AskLecture} from './ask.tsx';
import {buildSuggestedQuestions, retrieveLectureContext} from './ask-retrieval.ts';
import {FlashcardsDeck, useReviewClock} from './flashcards.tsx';
import {buildLectureNotes} from '../library/library-data.ts';
import {InterviewQuestions, Quiz} from './practice.tsx';
import {
  buildFlashcards, exportAnkiTsv, dailyDeck, reviewedToday, listWeakTopics, quizMissParts, recordQuizWeakTopics, rateRevision, sortReviewDeck,
  resolveTopic,
} from './revision.ts';
import {useTheme} from '../../ui/theme.ts';
import {downloadFile} from '../../platform/download.ts';
import type {FormEvent} from 'react';
import type {Language} from '../../domain/languages.ts';
import type {AnswerSegment, AskTurn, Chapter, QuizQuestion, Revision} from '../../domain/lecture.ts';
import type {Rating} from '../../domain/review-schedule.ts';
import type {CaptionRow} from '../../domain/timeline.ts';
import {asList, asRecord} from '../../domain/validation.ts';
import {extensionApi} from '../../platform/extension-api.ts';
import type {HistoryRecord, LectureSummary} from '../../platform/storage/history.ts';
import {readCaption, readChapters} from '../../platform/storage/record-values.ts';
import type {Flashcard} from './revision.ts';

type StudyTab = 'ask' | 'interview' | 'quiz' | 'flashcards';
type PracticeTab = Extract<StudyTab, 'interview' | 'quiz'>;
type StudyTurn = AskTurn & {refusal?: string};
type StudyPart = [part: string, value: unknown];

function readTurn(value: unknown): StudyTurn | undefined {
  const turn = asRecord(value);
  if (typeof turn?.question !== 'string' || typeof turn.found !== 'boolean') return undefined;
  const segments = asList(turn.segments).flatMap(raw => {
    const segment = asRecord(raw);
    if (typeof segment?.text !== 'string') return [];
    const note = asRecord(segment.noteRef);
    return [{
      text: segment.text,
      cues: asList(segment.cues).map(readCaption).filter(cue => cue !== undefined),
      noteRef: typeof note?.sectionId === 'number' && typeof note.heading === 'string' && typeof note.start === 'number'
        ? {sectionId: note.sectionId, heading: note.heading, start: note.start} : undefined,
    } satisfies AnswerSegment];
  });
  return {
    question: turn.question, found: turn.found, segments,
    id: typeof turn.id === 'string' ? turn.id : undefined,
    refusal: typeof turn.refusal === 'string' ? turn.refusal : undefined,
    createdAt: typeof turn.createdAt === 'number' ? turn.createdAt : undefined,
  };
}


const MAX_CHAT_TURNS = 50;
const TABS: {id: StudyTab; label: string}[] = [
  {id: 'ask', label: 'Ask this lecture'},
  {id: 'interview', label: 'Interview questions'},
  {id: 'quiz', label: 'Quiz'},
  {id: 'flashcards', label: 'Flashcards'},
];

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
      rows.push(...asList(value).map(readCaption).filter(row => row !== undefined));
    } else if (kind === 'chat' && language === built.language) {
      chat = asList(value).slice(-MAX_CHAT_TURNS).map(readTurn).filter(turn => turn !== undefined);
    }
  }
  return {...built, scope, watchedThrough: built.lecture.watchedThrough, chapters, rows: cleanRows(rows), chat};
}

function StudyApp() {
  const [theme, toggleTheme] = useTheme();
  const initialParams = useMemo(() => new URLSearchParams(location.search), []);
  const initialTab = TABS.find(t => t.id === initialParams.get('tab'))?.id ?? 'ask';
  const requestedLanguage = initialParams.get('lang');
  const initialLang = isSupportedLanguage(requestedLanguage) ? requestedLanguage : undefined;
  const initialVideo = initialParams.get('video') || '';

  const [lectures, setLectures] = useState<LectureSummary[]>([]);
  const [videoId, setVideoId] = useState(initialVideo);
  const [language, setLanguage] = useState(initialLang || DEFAULT_LANGUAGE);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [geminiKey, setGeminiKey] = useState('');
  const [apiInput, setApiInput] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState('');
  const [practiceBusy, setPracticeBusy] = useState(false);
  const [practiceError, setPracticeError] = useState('');
  const [askPending, setAskPending] = useState(false);
  const [askError, setAskError] = useState('');

  const askAbortRef = useRef<AbortController | null>(null);
  const practiceAbortRef = useRef<AbortController | null>(null);

  const loadKey = useCallback(async () => {
    try {
      const stored = await extensionApi()?.storage?.session?.get?.('geminiKey');
      if (typeof stored?.geminiKey === 'string') setGeminiKey(stored.geminiKey);
    } catch {
      // Ignore unavailable session storage.
    }
  }, []);

  const loadLecturesAndActive = useCallback(async (targetVideoId: string, targetLang?: Language) => {
    setLoading(true);
    try {
      const items = await listLectures();
      setLectures(items);
      const chosenId = (targetVideoId && items.some(item => item.videoId === targetVideoId))
        ? targetVideoId
        : items[0]?.videoId || '';
      setVideoId(chosenId);
      if (chosenId) {
        const recs = await readHistory(chosenId);
        setRecords(recs);
        if (!targetLang) {
          const viewRec = asRecord(recs.find(r => r.part === 'view')?.value);
          const summaryPreferred = items.find(i => i.videoId === chosenId)?.preferredLanguage;
          const resolved = isSupportedLanguage(viewRec?.language) ? viewRec.language : (summaryPreferred || DEFAULT_LANGUAGE);
          setLanguage(resolved);
        }
      } else {
        setRecords([]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadKey();
    void loadLecturesAndActive(initialVideo, initialLang);
  }, [loadKey, loadLecturesAndActive, initialVideo, initialLang]);

  useEffect(() => {
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(HISTORY_CHANNEL) : null;
    if (!channel) return;
    channel.onmessage = ({data}) => {
      if (!data?.videoId) return;
      if (data.type === 'deleted') {
        void loadLecturesAndActive(data.videoId === videoId ? '' : videoId, language);
      } else if (data.videoId === videoId) {
        void readHistory(videoId).then(setRecords);
      }
    };
    return () => channel.close();
  }, [videoId, language, loadLecturesAndActive]);

  useEffect(() => {
    askAbortRef.current?.abort();
    practiceAbortRef.current?.abort();
    setAskPending(false);
    setAskError('');
    setPracticeBusy(false);
    setPracticeError('');
  }, [videoId, language]);

  const parsed = useMemo(() => {
    if (!videoId || !records.length) return null;
    return parseStudyRecords(videoId, records, language);
  }, [videoId, records, language]);

  const flashcards = useMemo(() => {
    if (!parsed) return [];
    return sortReviewDeck(buildFlashcards({
      videoId: parsed.lecture.id,
      entries: parsed.entries,
      archive: parsed.archive,
      quizResult: parsed.quizResult,
      revision: parsed.revision,
      language: parsed.language,
    }));
  }, [parsed]);

  const now = useReviewClock();
  const dueCount = dailyDeck(flashcards, reviewedToday(parsed?.revision.cards, now), now).length;
  const weakTopics = useMemo(() => (parsed ? listWeakTopics(parsed.revision) : []), [parsed]);
  const suggestions = useMemo(() => (parsed ? buildSuggestedQuestions({
    chapter: parsed.chapters[0],
    entries: parsed.entries,
    language: parsed.language,
  }) : []), [parsed]);

  async function selectLecture(nextId: string) {
    setVideoId(nextId);
    if (!nextId) {
      setRecords([]);
      return;
    }
    const recs = await readHistory(nextId);
    setRecords(recs);
    const url = new URL(location.href);
    url.searchParams.set('video', nextId);
    history.replaceState(null, '', url);
  }

  function selectLang(nextLang: string) {
    if (!isSupportedLanguage(nextLang)) return;
    setLanguage(nextLang);
    const url = new URL(location.href);
    url.searchParams.set('lang', nextLang);
    history.replaceState(null, '', url);
  }

  function selectTab(nextTab: StudyTab) {
    setActiveTab(nextTab);
    const url = new URL(location.href);
    url.searchParams.set('tab', nextTab);
    history.replaceState(null, '', url);
  }

  async function connectGemini(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = apiInput.trim();
    if (!trimmed || connecting) return;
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
      setApiInput('');
    } catch {
      setConnectError('Could not connect Gemini. Try again.');
    } finally {
      setConnecting(false);
    }
  }

  async function jumpToVideo(start: number) {
    const url = videoLink(videoId, start);
    const tabs = extensionApi()?.tabs;
    if (tabs?.create) await tabs.create({url});
    else window.open(url, '_blank', 'noopener');
  }

  async function persistPart(part: string, value: unknown) {
    const misses = parsed && part === 'practice:' + parsed.language + ':quiz'
      ? quizMissParts(parsed.language, parsed.entries, parsed.quizResult, parsed.archive, Date.now(), true) : [];
    const updates: StudyPart[] = [...misses, [part, value]];
    await writeHistory(videoId, updates);
    setRecords(prev => [...prev.filter(row => !updates.some(([key]) => key === row.part)),
      ...updates.map(([part, value]) => ({videoId, part, value}))]);
    notifyHistoryChange('study-updated', videoId);
  }

  async function handleAsk(question: string) {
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

    if (!geminiKey) {
      setAskError('Connect Gemini above to ask questions.');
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
      const result = await askLecture(
        geminiKey,
        question,
        {
          language: parsed.language,
          history: parsed.chat.slice(-4),
          captions: retrieved.rows,
          notes: retrieved.notes,
          chapterTitle: parsed.chapters[0]?.title || '',
        },
        controller.signal,
      );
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
        setAskError(timedOut ? 'Gemini timed out. Try again.' :
          error instanceof TypeError ? 'Could not reach Gemini. Try again.' : error instanceof Error ? error.message : 'Could not finish the request. Try again.');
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
    if (!parsed || practiceBusy) return;
    if (!geminiKey) {
      setPracticeError('Connect Gemini above to generate ' + (kind === 'quiz' ? 'a quiz.' : 'interview questions.'));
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
      setPracticeError('Generate study notes first (and make sure not all topics are marked “Needs work”).');
      return;
    }

    const controller = new AbortController();
    practiceAbortRef.current = controller;
    setPracticeBusy(true);
    setPracticeError('');
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 45000);

    try {
      const questions = await generatePractice(geminiKey, kind, parsed.language, topics, controller.signal);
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
        setPracticeError(timedOut ? 'Gemini timed out. Try again.' :
          error instanceof TypeError ? 'Could not reach Gemini. Try again.' : error instanceof Error ? error.message : 'Could not finish the request. Try again.');
      }
    } finally {
      clearTimeout(timer);
      if (practiceAbortRef.current === controller) {
        practiceAbortRef.current = null;
        setPracticeBusy(false);
      }
    }
  }

  async function handleSaveQuiz(answers: (number | null | undefined)[], graded: boolean, questions: QuizQuestion[]) {
    if (!parsed?.quizResult || parsed.quizResult.questions !== questions || (graded && parsed.quizResult.graded)) return;
    const nextResult = {...parsed.quizResult, answers, graded};
    const misses = quizMissParts(parsed.language, parsed.entries, graded ? nextResult : parsed.quizResult,
      parsed.archive, Date.now(), !graded);
    const updates: StudyPart[] = [...misses, ['practice:' + parsed.language + ':quiz', nextResult]];
    if (graded) {
      const revision = await changeRevision(videoId, parsed.language, current => ({...current,
        weakTopics: recordQuizWeakTopics(current.weakTopics, parsed.entries, nextResult)}), updates);
      updates.push(['revision:' + parsed.language, revision]);
    } else {
      await writeHistory(videoId, updates);
    }
    setRecords(prev => {
      const filtered = prev.filter(item => !updates.some(([part]) => item.part === part));
      return [...filtered, ...updates.map(([part, value]) => ({videoId, part, value}))];
    });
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
    setRecords(prev => prev.some(row => row.videoId === videoId)
      ? [...prev.filter(row => row.part !== part), {videoId, part, value}] : prev);
    return changed;
  }

  function handleReviewCard(card: Flashcard, rating: Rating) {
    return updateRevision(current => rateRevision(current, card, rating));
  }

  function handleResolveWeak(key: string) {
    return updateRevision(current => resolveTopic(current, key));
  }

  function handleExportAnki() {
    if (!parsed || !flashcards.length) return;
    const filename = 'lecture-notes-' + parsed.lecture.id.replace(/[^\w-]/g, '') + '-' + parsed.language + '-anki';
    downloadFile(exportAnkiTsv(flashcards, parsed.lecture.title), 'text/tab-separated-values;charset=utf-8', 'tsv', filename);
  }

  async function openLibraryPage() {
    const url = extensionApi()?.runtime?.getURL?.('library.html') ?? 'library.html';
    const tabs = extensionApi()?.tabs;
    if (tabs?.create) await tabs.create({url});
    else window.open(url, '_blank', 'noopener');
  }

  const activePracticeResult = activeTab === 'quiz' ? parsed?.quizResult : parsed?.interviewResult;
  const readySections = parsed?.entries.filter(entry => entry.state === 'ready' && entry.topics?.length).length ?? 0;

  return <>
    <header className="app-header">
      <div className="brand">
        <img src="icons/lecture-48.png" width="34" height="34" alt="" />
        <h1>Study Studio</h1>
      </div>
      <div className="header-actions">
        <button className="icon-button theme-button" type="button" onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Light mode' : 'Dark mode'}>
          <span aria-hidden="true">{theme === 'dark' ? '☀' : '☾'}</span>
        </button>
        <button type="button" className="export-button" onClick={() => void openLibraryPage()}>Library</button>
      </div>
    </header>

    <main className="library-main">
      {!geminiKey && <form className="study-connect-bar" onSubmit={connectGemini}>
        <div>
          <strong>Connect Gemini</strong>
          <span>Needed for Ask, Quiz, and Interview generation (stored for this Chrome session).</span>
        </div>
        <div className="study-connect-inputs">
          <input type="password" value={apiInput} onChange={event => setApiInput(event.currentTarget.value)}
            placeholder="Paste Gemini API key" required autoComplete="off" spellCheck={false} />
          <button type="submit" className="primary" disabled={connecting}>{connecting ? 'Connecting…' : 'Connect'}</button>
        </div>
        {connectError && <p className="ask-error" role="status">{connectError}</p>}
      </form>}

      {loading ? <div className="empty"><h3>Loading study workspace…</h3></div> : !lectures.length ? <div className="empty">
        <span className="empty-mark" aria-hidden="true"><i /><i /></span>
        <h3>No saved lectures yet</h3>
        <p>Open a YouTube or Udemy lecture and launch Lecture Notes in the side panel first.</p>
      </div> : <>
        <section className="study-context-bar" aria-label="Lecture and language selector">
          <div className="study-select-group">
            <label htmlFor="study-lecture">Lecture</label>
            <select id="study-lecture" value={videoId} onChange={event => void selectLecture(event.currentTarget.value)}>
              {lectures.map(item => <option key={item.videoId} value={item.videoId}>
                {item.title || item.videoId}
              </option>)}
            </select>
          </div>
          <div className="study-select-group">
            <label htmlFor="study-lang">Language</label>
            <select id="study-lang" value={language} onChange={event => selectLang(event.currentTarget.value)}>
              {LANGUAGE_IDS.map(id => <option key={id} value={id}>
                {LANGUAGES[id].label}{parsed?.counts?.[id] ? ` (${parsed.counts[id]})` : ''}
              </option>)}
            </select>
          </div>
          {parsed && <a className="library-link-button" href={videoLink(videoId, parsed.watchedThrough)}
            target="_blank" rel="noopener noreferrer">
            {parsed.watchedThrough > 0 ? 'Resume at ' + timestamp(parsed.watchedThrough) + ' ↗' : 'Open video ↗'}
          </a>}
        </section>

        <nav className="study-tabs" role="tablist" aria-label="Study tools">
          {TABS.map(tab => <button key={tab.id} type="button" role="tab" aria-selected={activeTab === tab.id}
            className={activeTab === tab.id ? 'primary' : undefined}
            onClick={() => selectTab(tab.id)}>
            <span>{tab.label}</span>
            {tab.id === 'ask' && !!parsed?.chat.length && <span className="study-tab-badge">{parsed.chat.length}</span>}
            {tab.id === 'flashcards' && (dueCount > 0 || flashcards.length > 0) &&
              <span className="study-tab-badge">{dueCount > 0 ? dueCount + ' due' : flashcards.length}</span>}
          </button>)}
        </nav>

        <section className="study-stage practice-pane" data-script={getLanguage(language).script}>
          {activeTab === 'ask' && <AskLecture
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
            onJumpNote={(sectionId, start) => void jumpToVideo(start)}
          />}

          {activeTab === 'flashcards' && <FlashcardsDeck
            key={videoId + language} states={parsed?.revision.cards} cards={flashcards}
            weakTopics={weakTopics}
            videoId={videoId}
            onReview={handleReviewCard}
            onResolveWeak={handleResolveWeak}
            onExportAnki={handleExportAnki}
            onJump={jumpToVideo}
          />}

          {(activeTab === 'interview' || activeTab === 'quiz') && <div className="study-practice-panel">
            <div className="study-practice-head">
              <p id="practice-status" role="status">
                {practiceBusy ? `Gemini is preparing your ${activeTab === 'quiz' ? 'quiz' : 'interview questions'}…` :
                  practiceError ? practiceError :
                  activePracticeResult ? `Based on ${activePracticeResult.sectionCount ?? readySections} sections of notes.` :
                  readySections ? `Ready to generate from ${readySections} sections of notes.` :
                  'Generate lecture notes in the side panel first.'}
              </p>
              <button type="button" className="primary" disabled={practiceBusy || !readySections || !geminiKey}
                onClick={() => void handleGeneratePractice(activeTab)}>
                {activePracticeResult ? `Generate new ${activeTab === 'quiz' ? 'quiz' : 'interview questions'}` :
                  `Generate ${activeTab === 'quiz' ? 'quiz' : 'interview questions'}`}
              </button>
            </div>
            {activeTab === 'quiz' && parsed?.quizResult &&
              <Quiz result={parsed.quizResult} videoId={videoId} onSaveQuiz={handleSaveQuiz} onJump={jumpToVideo} />}
            {activeTab === 'interview' && parsed?.interviewResult &&
              <InterviewQuestions questions={parsed.interviewResult.questions} videoId={videoId} onJump={jumpToVideo} />}
          </div>}
        </section>
      </>}
    </main>
  </>;
}

function mount() {
  let root = document.getElementById('root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'root';
    document.body.replaceChildren(root);
  }
  createRoot(root).render(<StudyApp />);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount, {once: true});
} else {
  mount();
}
