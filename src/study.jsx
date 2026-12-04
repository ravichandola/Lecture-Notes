import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {GEMINI_ORIGIN, askLecture, generatePractice} from '../gemini.js';
import {changeRevision, listLectures, readHistory, writeHistory} from '../history.js';
import {DEFAULT_LANGUAGE, LANGUAGES, LANGUAGE_IDS, getLanguage, isSupportedLanguage} from '../languages.js';
import {cleanRows, timestamp, videoLink} from '../transcript.js';
import {AskLecture} from './ask.jsx';
import {buildSuggestedQuestions, retrieveLectureContext} from './ask-retrieval.js';
import {FlashcardsDeck, useReviewClock} from './flashcards.jsx';
import {buildLectureNotes} from './library-data.js';
import {InterviewQuestions, Quiz} from './practice.jsx';
import {
  buildFlashcards, exportAnkiTsv, dailyDeck, reviewedToday, listWeakTopics, quizMissParts, recordQuizWeakTopics, rateRevision, sortReviewDeck,
  resolveTopic,
} from './revision.js';
import {useTheme} from './theme.js';

const LIBRARY_CHANNEL = 'lecture-notes-library';
const MAX_CHAT_TURNS = 50;
const TABS = [
  {id: 'ask', label: 'Ask this lecture'},
  {id: 'interview', label: 'Interview questions'},
  {id: 'quiz', label: 'Quiz'},
  {id: 'flashcards', label: 'Flashcards'},
];

function broadcastStudyUpdate(type, videoId) {
  try {
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(LIBRARY_CHANNEL) : null;
    channel?.postMessage({type, videoId});
    channel?.close();
  } catch {
    // Ignore channel errors outside extension contexts.
  }
}

function downloadFile(content, type, extension, filename) {
  const url = URL.createObjectURL(new Blob([content], {type}));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename + '.' + extension;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function parseStudyRecords(videoId, records, preferredLanguage) {
  const built = buildLectureNotes(videoId, records, preferredLanguage);
  const lang = built.language;
  let scope = 'follow';
  let watchedThrough = built.lecture.watchedThrough ?? 0;
  let chapters = [];
  const rows = [];
  let interviewResult;
  let chat = [];

  for (const {part, value} of records) {
    const [kind, pLang, pId] = part.split(':');
    if (kind === 'progress' && value) {
      watchedThrough = value.watchedThrough ?? watchedThrough;
      chapters = Array.isArray(value.chapters) ? value.chapters : [];
    } else if (kind === 'view' && value) {
      scope = value.scope ?? scope;
    } else if (kind === 'rows' && Array.isArray(value)) {
      rows.push(...value);
    } else if (kind === 'practice' && pLang === lang && pId === 'interview') {
      interviewResult = value;
    } else if (kind === 'chat' && pLang === lang && Array.isArray(value)) {
      chat = value.slice(-MAX_CHAT_TURNS);
    }
  }

  return {
    ...built,
    scope,
    watchedThrough,
    chapters,
    rows: cleanRows(rows),
    interviewResult,
    chat,
  };
}

function StudyApp() {
  const [theme, toggleTheme] = useTheme();
  const initialParams = useMemo(() => new URLSearchParams(location.search), []);
  const initialTab = TABS.some(t => t.id === initialParams.get('tab')) ? initialParams.get('tab') : 'ask';
  const initialLang = isSupportedLanguage(initialParams.get('lang')) ? initialParams.get('lang') : undefined;
  const initialVideo = initialParams.get('video') || '';

  const [lectures, setLectures] = useState([]);
  const [videoId, setVideoId] = useState(initialVideo);
  const [language, setLanguage] = useState(initialLang || DEFAULT_LANGUAGE);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [geminiKey, setGeminiKey] = useState('');
  const [apiInput, setApiInput] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState('');
  const [practiceBusy, setPracticeBusy] = useState(false);
  const [practiceError, setPracticeError] = useState('');
  const [askPending, setAskPending] = useState(false);
  const [askError, setAskError] = useState('');

  const askAbortRef = useRef(null);
  const practiceAbortRef = useRef(null);

  const loadKey = useCallback(async () => {
    try {
      const stored = await globalThis.chrome?.storage?.session?.get?.('geminiKey');
      if (stored?.geminiKey) setGeminiKey(stored.geminiKey);
    } catch {
      // Ignore unavailable session storage.
    }
  }, []);

  const loadLecturesAndActive = useCallback(async (targetVideoId, targetLang) => {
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
          const viewRec = recs.find(r => r.part === 'view')?.value;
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
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(LIBRARY_CHANNEL) : null;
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

  async function selectLecture(nextId) {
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

  function selectLang(nextLang) {
    setLanguage(nextLang);
    const url = new URL(location.href);
    url.searchParams.set('lang', nextLang);
    history.replaceState(null, '', url);
  }

  function selectTab(nextTab) {
    setActiveTab(nextTab);
    const url = new URL(location.href);
    url.searchParams.set('tab', nextTab);
    history.replaceState(null, '', url);
  }

  async function connectGemini(event) {
    event.preventDefault();
    const trimmed = apiInput.trim();
    if (!trimmed || connecting) return;
    setConnecting(true);
    setConnectError('');
    try {
      const granted = await globalThis.chrome?.permissions?.request?.({origins: [GEMINI_ORIGIN]});
      if (granted === false) {
        setConnectError('Allow Gemini access to connect.');
        return;
      }
      await globalThis.chrome?.storage?.session?.set?.({geminiKey: trimmed});
      setGeminiKey(trimmed);
      setApiInput('');
    } catch {
      setConnectError('Could not connect Gemini. Try again.');
    } finally {
      setConnecting(false);
    }
  }

  async function jumpToVideo(start) {
    const url = videoLink(videoId, start);
    if (globalThis.chrome?.tabs?.create) await chrome.tabs.create({url});
    else window.open(url, '_blank', 'noopener');
  }

  async function persistPart(part, value) {
    const misses = part === 'practice:' + parsed?.language + ':quiz'
      ? quizMissParts(parsed.language, parsed.entries, parsed.quizResult, parsed.archive, Date.now(), true) : [];
    const updates = [...misses, [part, value]];
    await writeHistory(videoId, updates);
    setRecords(prev => [...prev.filter(row => !updates.some(([key]) => key === row.part)),
      ...updates.map(([part, value]) => ({videoId, part, value}))]);
    broadcastStudyUpdate('study-updated', videoId);
  }

  async function handleAsk(question) {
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
          error instanceof TypeError ? 'Could not reach Gemini. Try again.' : error.message);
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

  async function handleGeneratePractice(kind) {
    if (!parsed || practiceBusy) return;
    if (!geminiKey) {
      setPracticeError('Connect Gemini above to generate ' + (kind === 'quiz' ? 'a quiz.' : 'interview questions.'));
      return;
    }
    const readyEntries = parsed.entries.filter(entry => entry.state === 'ready' && entry.topics?.length);
    const topics = readyEntries.flatMap(entry => {
      const ratings = entry.edits?.ratings ?? {};
      return entry.topics.flatMap((topic, index) => {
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
          error instanceof TypeError ? 'Could not reach Gemini. Try again.' : error.message);
      }
    } finally {
      clearTimeout(timer);
      if (practiceAbortRef.current === controller) {
        practiceAbortRef.current = null;
        setPracticeBusy(false);
      }
    }
  }

  async function handleSaveQuiz(answers, graded, questions) {
    if (!parsed?.quizResult || parsed.quizResult.questions !== questions || (graded && parsed.quizResult.graded)) return;
    const nextResult = {...parsed.quizResult, answers, graded};
    const misses = quizMissParts(parsed.language, parsed.entries, graded ? nextResult : parsed.quizResult,
      parsed.archive, Date.now(), !graded);
    const updates = [...misses, ['practice:' + parsed.language + ':quiz', nextResult]];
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
    broadcastStudyUpdate('study-updated', videoId);
  }

  async function updateRevision(update) {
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

  function handleReviewCard(card, rating) {
    return updateRevision(current => rateRevision(current, card, rating));
  }

  function handleResolveWeak(key) {
    return updateRevision(current => resolveTopic(current, key));
  }

  function handleExportAnki() {
    if (!parsed || !flashcards.length) return;
    const filename = 'lecture-notes-' + parsed.lecture.id.replace(/[^\w-]/g, '') + '-' + parsed.language + '-anki';
    downloadFile(exportAnkiTsv(flashcards, parsed.lecture.title), 'text/tab-separated-values;charset=utf-8', 'tsv', filename);
  }

  async function openLibraryPage() {
    const url = globalThis.chrome?.runtime?.getURL?.('library.html') ?? 'library.html';
    if (globalThis.chrome?.tabs?.create) await chrome.tabs.create({url});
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
        <p>Open a YouTube lecture and launch Lecture Notes in the side panel first.</p>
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
            {tab.id === 'ask' && (parsed?.chat?.length ?? 0) > 0 && <span className="study-tab-badge">{parsed.chat.length}</span>}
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
            {activePracticeResult && (activeTab === 'quiz'
              ? <Quiz result={activePracticeResult} videoId={videoId} onSaveQuiz={handleSaveQuiz} onJump={jumpToVideo} />
              : <InterviewQuestions questions={activePracticeResult.questions} videoId={videoId} onJump={jumpToVideo} />)}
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
