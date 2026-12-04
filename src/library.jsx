import {useCallback, useEffect, useMemo, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {
  deleteLecture, deleteLectureFrames, listLectures, preparePrint, readHistory, storageEstimate, writeHistory,
} from '../history.js';
import {LANGUAGES, LANGUAGE_IDS, getLanguage, languageLabel} from '../languages.js';
import {filterExportEntries, markdownNotes} from '../notes-export.js';
import {timestamp, videoLink} from '../transcript.js';
import {buildLibraryZipBlob, buildNotionZipBlob} from './export-packages.js';
import {FlashcardsDeck} from './flashcards.jsx';
import {TimeLink, VisualNotes} from './notes.jsx';
import {buildLectureNotes, filterAndSortLectures, formatBytes, totalTerms, totalTopics} from './library-data.js';
import {
  buildAnkiCards, buildFlashcards, exportAnkiTsv, listWeakTopics, scheduleCard, sortReviewDeck, updateWeakTopicOnReview,
} from './revision.js';
import {useTheme} from './theme.js';

const LIBRARY_CHANNEL = 'lecture-notes-library';

function broadcastChange(type, videoId) {
  try {
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(LIBRARY_CHANNEL) : null;
    channel?.postMessage({type, videoId});
    channel?.close();
  } catch {
    // Ignore channel errors outside extension contexts.
  }
}

function downloadFile(content, type, extension, filename) {
  const blob = content instanceof Blob ? content : new Blob([content], {type});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename + '.' + extension;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function LanguageBadge({language}) {
  return <span className="library-lang-badge" data-lang={language}>
    {languageLabel(language)}
  </span>;
}

function MatchList({videoId, matches, totalMatches}) {
  if (!matches.length) return null;
  return <div className="library-matches" aria-label="Matching notes and terms">
    <ul>
      {matches.map((match, index) => <li key={index}>
        <div className="library-match-meta">
          <span className="library-match-kind">{match.kind === 'term' ? 'Term' : match.kind === 'chapter' ? 'Chapter' : 'Note'}</span>
          {match.language && <LanguageBadge language={match.language} />}
          <TimeLink videoId={videoId} start={match.start} />
        </div>
        {match.kind === 'term' && <p><strong>{match.term}</strong> — {match.meaning}</p>}
        {match.kind === 'chapter' && <p><strong>{match.title}</strong></p>}
        {match.kind === 'note' && <p>{match.heading && <strong>{match.heading}: </strong>}{match.snippet}</p>}
      </li>)}
    </ul>
    {totalMatches > matches.length && <p className="library-more-matches">
      +{totalMatches - matches.length} more {totalMatches - matches.length === 1 ? 'match' : 'matches'} inside notes
    </p>}
  </div>;
}

function LectureCard({
  item, selected, confirmingDelete, busy, onToggleSelect, onRequestDelete, onCancelDelete, onConfirmDelete, onOpenReader,
}) {
  const {lecture, matches, totalMatches} = item;
  const {
    videoId, title, duration, watchedThrough, languages, frameCount, bytes, frameBytes, captionCount,
  } = lecture;
  const terms = totalTerms(lecture);
  const topics = totalTopics(lecture);
  const weakSum = LANGUAGE_IDS.reduce((sum, id) => sum + (languages[id]?.weakCount ?? 0), 0);
  const hasQuiz = LANGUAGE_IDS.some(id => languages[id]?.quiz);
  const hasInterview = LANGUAGE_IDS.some(id => languages[id]?.interview);
  const progressRatio = duration > 0 ? Math.min(100, Math.round(watchedThrough / duration * 100)) : 0;
  const resumeTime = watchedThrough > 0 ? timestamp(watchedThrough) : '';

  return <article className="library-card">
    <div className="library-card-top">
      <div className="library-card-heading">
        <div className="library-card-title-row">
          <input
            type="checkbox"
            className="library-select-check"
            checked={selected}
            aria-label={'Select ' + (title || videoId)}
            onChange={() => onToggleSelect(videoId)}
          />
          <h2>{title || 'Untitled YouTube lecture'}</h2>
        </div>
        <p className="library-card-sub">
          <span>ID: <code>{videoId}</code></span>
          {duration > 0 && <span>· {timestamp(watchedThrough)} / {timestamp(duration)} ({progressRatio}%)</span>}
          {!duration && watchedThrough > 0 && <span>· Watched to {resumeTime}</span>}
        </p>
      </div>
      <div className="library-storage-pill" title={frameBytes ? `Screenshots: ${formatBytes(frameBytes)}` : 'Notes & captions only'}>
        <strong>{formatBytes(bytes)}</strong>
        {frameCount > 0 && <small>{frameCount} {frameCount === 1 ? 'screenshot' : 'screenshots'}</small>}
      </div>
    </div>

    {duration > 0 && <progress className="library-progress" aria-label="Lecture progress" max={duration} value={Math.min(watchedThrough, duration)} />}

    <div className="library-badges">
      {LANGUAGE_IDS.map(id => {
        const count = languages[id]?.topics ?? 0;
        return count > 0 ? <span key={id} className="library-badge">
          {languageLabel(id)} · {count} {count === 1 ? 'topic' : 'topics'}
        </span> : null;
      })}
      {terms > 0 && <span className="library-badge">{terms} {terms === 1 ? 'term' : 'terms'}</span>}
      {hasQuiz && <span className="library-badge">Quiz saved</span>}
      {hasInterview && <span className="library-badge">Interview Qs</span>}
      {weakSum > 0 && <span className="library-badge warn">
        {weakSum} weak {weakSum === 1 ? 'topic' : 'topics'}
      </span>}
      {topics === 0 && captionCount > 0 && <span className="library-badge muted">Captions only ({captionCount})</span>}
    </div>

    <MatchList videoId={videoId} matches={matches} totalMatches={totalMatches} />

    <div className="library-card-actions">
      <button type="button" className="primary" onClick={() => onOpenReader(lecture)} disabled={busy}>
        Read notes
      </button>
      <a className="library-link-button"
        href={(globalThis.chrome?.runtime?.getURL?.('study.html') ?? 'study.html') + '?video=' + encodeURIComponent(videoId) + '&lang=' + encodeURIComponent(lecture.preferredLanguage || 'hinglish') + '&tab=ask'}
        target="_blank" rel="noopener noreferrer">
        Study Studio ↗
      </a>
      <a className="library-link-button" href={videoLink(videoId, watchedThrough)} target="_blank" rel="noopener noreferrer">
        {watchedThrough > 0 ? 'Resume on YouTube ↗' : 'Open on YouTube ↗'}
      </a>
      <div className="library-delete-slot">
        {confirmingDelete ? <>
          <span className="library-confirm-label">Delete all saved data?</span>
          <button type="button" className="danger" onClick={() => onConfirmDelete(videoId)} disabled={busy}>
            {busy ? 'Deleting…' : 'Confirm'}
          </button>
          <button type="button" onClick={onCancelDelete} disabled={busy}>Cancel</button>
        </> : <button type="button" className="danger-ghost" onClick={() => onRequestDelete(videoId)} disabled={busy}>
          Delete
        </button>}
      </div>
    </div>
  </article>;
}

function LectureReader({
  reader, busy, onBack, onSwitchLanguage, onExport, onExportAnki, onReviewCard, onResolveWeak, onClearFrames, onDelete,
}) {
  const {lecture, language, counts, entries, quizResult, revision, frameCount, bytes, frameBytes} = reader;
  const [confirmAction, setConfirmAction] = useState(null);
  const [mode, setMode] = useState('notes');
  const [status, setStatus] = useState('');

  const cards = useMemo(() => sortReviewDeck(buildFlashcards({
    videoId: lecture.id,
    entries,
    quizResult,
    revision,
    language,
  })), [lecture.id, entries, quizResult, revision, language]);
  const weakTopics = useMemo(() => listWeakTopics(revision), [revision]);

  async function handleExport(format) {
    setStatus('');
    try {
      await onExport(format);
    } catch {
      setStatus('Could not export this lecture. Try again.');
    }
  }

  return <section className="library-reader" aria-label="Saved lecture notes">
    <div className="library-reader-bar">
      <button type="button" onClick={onBack} disabled={busy}>← Back to library</button>
      <div className="library-reader-actions">
        <select aria-label="Notes language" value={language} onChange={event => onSwitchLanguage(event.currentTarget.value)}>
          {LANGUAGE_IDS.map(id => <option key={id} value={id}>
            {LANGUAGES[id].label}{counts[id] ? ` (${counts[id]})` : ''}
          </option>)}
        </select>
        <div className="library-export-group">
          <button type="button" className={mode === 'notes' ? 'primary' : undefined}
            onClick={() => setMode('notes')}>Notes</button>
          <button type="button" className={mode === 'flashcards' ? 'primary' : undefined}
            onClick={() => setMode('flashcards')}>Flashcards ({cards.length})</button>
        </div>
        <div className="library-export-group">
          <button type="button" onClick={() => handleExport('pdf')} disabled={!entries.length || busy}>PDF</button>
          <button type="button" onClick={() => handleExport('html')} disabled={!entries.length || busy}>HTML</button>
          <button type="button" onClick={() => handleExport('md')} disabled={!entries.length || busy}>Markdown</button>
          <button type="button" onClick={() => handleExport('notion')} disabled={!entries.length || busy}>Notion ZIP</button>
          <button type="button" onClick={() => onExportAnki(cards)} disabled={!cards.length || busy}>Anki</button>
        </div>
      </div>
    </div>

    <div className="library-reader-meta">
      <div>
        <span>Storage used: <strong>{formatBytes(bytes)}</strong></span>
        {frameCount > 0 && <span> · {frameCount} {frameCount === 1 ? 'screenshot' : 'screenshots'} ({formatBytes(frameBytes)})</span>}
      </div>
      <div className="library-reader-manage">
        <a href={videoLink(lecture.id, lecture.watchedThrough)} target="_blank" rel="noopener noreferrer">Open on YouTube ↗</a>
        {frameCount > 0 && (confirmAction === 'frames' ? <>
          <button type="button" className="danger" onClick={() => {setConfirmAction(null); onClearFrames();}} disabled={busy}>
            Confirm clear screenshots
          </button>
          <button type="button" onClick={() => setConfirmAction(null)} disabled={busy}>Cancel</button>
        </> : <button type="button" onClick={() => setConfirmAction('frames')} disabled={busy}>
          Clear screenshots
        </button>)}
        {confirmAction === 'lecture' ? <>
          <button type="button" className="danger" onClick={() => {setConfirmAction(null); onDelete();}} disabled={busy}>
            Confirm delete lecture
          </button>
          <button type="button" onClick={() => setConfirmAction(null)} disabled={busy}>Cancel</button>
        </> : <button type="button" className="danger-ghost" onClick={() => setConfirmAction('lecture')} disabled={busy}>
          Delete lecture
        </button>}
      </div>
    </div>

    {status && <p className="library-status" role="status">{status}</p>}

    {mode === 'flashcards' ? <div className="practice-pane" data-script={getLanguage(language).script}>
      <FlashcardsDeck
        cards={cards}
        weakTopics={weakTopics}
        videoId={lecture.id}
        onReview={onReviewCard}
        onResolveWeak={onResolveWeak}
        onExportAnki={() => onExportAnki(cards)}
      />
    </div> : entries.length > 0 ? <div className="export-page library-notes-body" data-script={getLanguage(language).script}>
      <VisualNotes lecture={lecture} entries={entries} />
    </div> : <div className="empty">
      <span className="empty-mark" aria-hidden="true"><i /><i /></span>
      <h3>No {languageLabel(language)} notes saved for this lecture</h3>
      <p>Switch languages above or open this video in the side panel to generate notes.</p>
    </div>}
  </section>;
}

function LibraryApp() {
  const [theme, toggleTheme] = useTheme();
  const [lectures, setLectures] = useState([]);
  const [storage, setStorage] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState('notes');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [reader, setReader] = useState(null);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [exportOpen, setExportOpen] = useState(false);
  const [exportScope, setExportScope] = useState('all');
  const [exportFormat, setExportFormat] = useState('zip');
  const [exportLanguages, setExportLanguages] = useState(() => new Set(LANGUAGE_IDS));
  const [includeScreenshots, setIncludeScreenshots] = useState(true);
  const [includeUserNotes, setIncludeUserNotes] = useState(true);
  const [excludeBad, setExcludeBad] = useState(false);
  const [quizStyle, setQuizStyle] = useState('basic');
  const [exportProgress, setExportProgress] = useState(null);
  const [exportController, setExportController] = useState(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [items, estimate] = await Promise.all([listLectures(), storageEstimate()]);
      setLectures(items);
      setStorage(estimate);
    } catch (loadError) {
      setError('Could not load your saved lecture library.');
      console.warn(loadError);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onFocus = () => {
      if (!reader) void refresh();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh, reader]);

  const filtered = useMemo(() => filterAndSortLectures(lectures, query, sortBy), [lectures, query, sortBy]);

  const stats = useMemo(() => {
    let bytes = 0;
    let frameBytes = 0;
    let frames = 0;
    let topics = 0;
    let terms = 0;
    for (const item of lectures) {
      bytes += item.bytes;
      frameBytes += item.frameBytes;
      frames += item.frameCount;
      topics += totalTopics(item);
      terms += totalTerms(item);
    }
    return {count: lectures.length, bytes, frameBytes, frames, topics, terms};
  }, [lectures]);

  async function openReader(summary, preferredLanguage) {
    setBusyId(summary.videoId);
    setError('');
    try {
      const records = await readHistory(summary.videoId);
      const built = buildLectureNotes(summary.videoId, records, preferredLanguage ?? summary.preferredLanguage);
      setReader({
        ...built,
        summary,
        records,
        frameCount: summary.frameCount,
        bytes: summary.bytes,
        frameBytes: summary.frameBytes,
      });
    } catch (readError) {
      setError('Could not open notes for this lecture.');
      console.warn(readError);
    } finally {
      setBusyId(null);
    }
  }

  function switchReaderLanguage(language) {
    if (!reader) return;
    const built = buildLectureNotes(reader.lecture.id, reader.records, language);
    setReader({...reader, ...built});
  }

  async function exportFromReader(format) {
    if (!reader) return;
    const {lecture, language, entries} = reader;
    const cleanEntries = entries.map(entry => ({
      ...entry,
      frames: (entry.frames ?? []).map(({start, image}) => ({start, image})),
    }));
    const filename = 'lecture-notes-' + lecture.id.replace(/[^\w-]/g, '') + '-' + language;
    if (format === 'md') {
      downloadFile(markdownNotes(lecture, cleanEntries), 'text/markdown;charset=utf-8', 'md', filename);
    } else if (format === 'notion') {
      downloadFile(buildNotionZipBlob(lecture, cleanEntries, filename), 'application/zip', 'zip', filename + '-notion');
    } else if (format === 'html') {
      const {renderHtmlExport} = await import('./html-export.jsx');
      const cssUrl = globalThis.chrome?.runtime?.getURL?.('panel.css') ?? 'panel.css';
      const css = await (await fetch(cssUrl)).text();
      downloadFile(renderHtmlExport(lecture, cleanEntries, css), 'text/html;charset=utf-8', 'html', filename);
    } else {
      const job = await preparePrint({lecture, entries: cleanEntries, filename});
      const previewUrl = (globalThis.chrome?.runtime?.getURL?.('pdf-preview.html') ?? 'pdf-preview.html') + '?job=' + job;
      if (globalThis.chrome?.tabs?.create) await chrome.tabs.create({url: previewUrl});
      else window.open(previewUrl, '_blank', 'noopener');
    }
  }

  async function handleReviewCard(card, rating) {
    if (!reader) return;
    const {lecture, language, revision} = reader;
    const nextRevision = {
      cards: {...(revision?.cards ?? {}), [card.id]: scheduleCard(revision?.cards?.[card.id], rating)},
      weakTopics: updateWeakTopicOnReview(revision?.weakTopics, card, rating),
    };
    const part = 'revision:' + language;
    const updatedRecords = [...reader.records.filter(item => item.part !== part), {videoId: lecture.id, part, value: nextRevision}];
    setReader({...reader, revision: nextRevision, records: updatedRecords});
    await writeHistory(lecture.id, [[part, nextRevision]]);
    broadcastChange('revision-updated', lecture.id);
  }

  async function handleResolveWeak(key) {
    if (!reader) return;
    const {lecture, language, revision} = reader;
    const existing = revision?.weakTopics?.[key];
    if (!existing) return;
    const nextRevision = {
      cards: {...(revision?.cards ?? {})},
      weakTopics: {...revision.weakTopics, [key]: {...existing, resolved: true}},
    };
    const part = 'revision:' + language;
    const updatedRecords = [...reader.records.filter(item => item.part !== part), {videoId: lecture.id, part, value: nextRevision}];
    setReader({...reader, revision: nextRevision, records: updatedRecords});
    await writeHistory(lecture.id, [[part, nextRevision]]);
    broadcastChange('revision-updated', lecture.id);
  }

  function exportSingleAnki(cards) {
    if (!reader || !cards.length) return;
    const filename = 'lecture-notes-' + reader.lecture.id.replace(/[^\w-]/g, '') + '-' + reader.language + '-anki';
    downloadFile(exportAnkiTsv(cards, reader.lecture.title), 'text/tab-separated-values;charset=utf-8', 'txt', filename);
  }

  function toggleSelectLecture(videoId) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(videoId)) next.delete(videoId);
      else next.add(videoId);
      return next;
    });
  }

  function toggleExportLanguage(id) {
    setExportLanguages(prev => {
      const next = new Set(prev);
      if (next.has(id) && next.size > 1) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function runLibraryExport(event) {
    event?.preventDefault();
    const targetLectures = exportScope === 'selected'
      ? lectures.filter(item => selectedIds.has(item.videoId))
      : lectures;
    const langs = LANGUAGE_IDS.filter(id => exportLanguages.has(id));
    if (!targetLectures.length || !langs.length || exportController) return;

    const controller = new AbortController();
    setExportController(controller);
    setError('');
    setExportProgress({current: 0, total: targetLectures.length, title: 'Starting…'});

    try {
      if (exportFormat === 'anki') {
        const allCards = [];
        for (let i = 0; i < targetLectures.length; i++) {
          if (controller.signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
          const summary = targetLectures[i];
          setExportProgress({current: i + 1, total: targetLectures.length, title: summary.title || summary.videoId});
          const records = await readHistory(summary.videoId);
          for (const lang of langs) {
            const built = buildLectureNotes(summary.videoId, records, lang);
            if (!built.counts[lang] && !built.quizResult?.questions?.length && !built.interviewResult?.questions?.length) continue;
            const filtered = filterExportEntries(built.entries, {includeUserNotes, includeScreenshots: false, excludeBad});
            allCards.push(...buildAnkiCards({
              videoId: summary.videoId,
              lectureTitle: summary.title || summary.videoId,
              entries: filtered,
              quizResult: built.quizResult,
              interviewResult: built.interviewResult,
              revision: built.revision,
              language: lang,
              quizStyle,
            }));
          }
          await new Promise(resolve => setTimeout(resolve, 0));
        }
        if (!allCards.length) {
          setError('No terms or practice cards matched your Anki export selection.');
          return;
        }
        downloadFile(exportAnkiTsv(allCards), 'text/tab-separated-values;charset=utf-8', 'txt', 'lecture-notes-library-anki');
      } else {
        const version = globalThis.chrome?.runtime?.getManifest?.().version ?? '2.0.2';
        const {blob, count} = await buildLibraryZipBlob({
          lectures: targetLectures,
          languages: langs,
          version,
          options: {includeScreenshots, includeUserNotes, excludeBad, quizStyle, includeAnki: true},
          readLectureRecords: readHistory,
          onProgress: setExportProgress,
          signal: controller.signal,
        });
        if (!count) {
          setError('No matching notes or cards found for this export.');
          return;
        }
        downloadFile(blob, 'application/zip', 'zip', 'lecture-notes-library');
      }
      setExportOpen(false);
    } catch (exportError) {
      if (exportError?.name !== 'AbortError') {
        setError('Could not complete library export.');
        console.warn(exportError);
      }
    } finally {
      setExportController(null);
      setExportProgress(null);
    }
  }

  async function handleDeleteLecture(videoId) {
    setBusyId(videoId);
    setError('');
    try {
      await deleteLecture(videoId);
      broadcastChange('deleted', videoId);
      setConfirmDeleteId(null);
      if (reader?.lecture.id === videoId) setReader(null);
      await refresh();
    } catch (deleteError) {
      setError('Could not delete lecture data.');
      console.warn(deleteError);
    } finally {
      setBusyId(null);
    }
  }

  async function handleClearFrames(videoId) {
    setBusyId(videoId);
    setError('');
    try {
      await deleteLectureFrames(videoId);
      broadcastChange('frames-cleared', videoId);
      const [items, estimate] = await Promise.all([listLectures(), storageEstimate()]);
      setLectures(items);
      setStorage(estimate);
      const updated = items.find(item => item.videoId === videoId);
      if (updated) await openReader(updated, reader?.language);
      else setReader(null);
    } catch (clearError) {
      setError('Could not clear screenshots for this lecture.');
      console.warn(clearError);
    } finally {
      setBusyId(null);
    }
  }

  async function openStudyPage() {
    const baseUrl = globalThis.chrome?.runtime?.getURL?.('study.html') ?? 'study.html';
    const params = new URLSearchParams();
    if (reader?.lecture?.id) {
      params.set('video', reader.lecture.id);
      params.set('lang', reader.language);
    }
    params.set('tab', 'ask');
    const url = baseUrl + '?' + params.toString();
    if (globalThis.chrome?.tabs?.create) await chrome.tabs.create({url});
    else window.open(url, '_blank', 'noopener');
  }

  const quotaRatio = storage.quota > 0 && Number.isFinite(storage.usage)
    ? Math.min(100, Math.round(storage.usage / storage.quota * 1000) / 10)
    : null;

  return <>
    <header className="app-header">
      <div className="brand">
        <img src="icons/lecture-48.png" width="34" height="34" alt="" />
        <h1>Lecture Library</h1>
      </div>
      <div className="library-header-actions header-actions">
        <button className="icon-button theme-button" type="button" onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Light mode' : 'Dark mode'}>
          <span aria-hidden="true">{theme === 'dark' ? '☀' : '☾'}</span>
        </button>
        <button type="button" className="export-button" onClick={() => void openStudyPage()}>Study Studio</button>
        {!reader && lectures.length > 0 && <button type="button" className={exportOpen ? 'primary' : undefined}
          onClick={() => setExportOpen(value => !value)}>
          Export library
        </button>}
        <button type="button" onClick={() => void refresh()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
    </header>

    <main className="library-main">
      {reader ? <LectureReader
        reader={reader}
        busy={busyId === reader.lecture.id}
        onBack={() => setReader(null)}
        onSwitchLanguage={switchReaderLanguage}
        onExport={exportFromReader}
        onExportAnki={exportSingleAnki}
        onReviewCard={(card, rating) => void handleReviewCard(card, rating)}
        onResolveWeak={key => void handleResolveWeak(key)}
        onClearFrames={() => void handleClearFrames(reader.lecture.id)}
        onDelete={() => void handleDeleteLecture(reader.lecture.id)}
      /> : <>
        <section className="library-summary" aria-label="Storage overview">
          <div className="library-summary-grid">
            <div className="library-stat">
              <span className="library-stat-label">Saved lectures</span>
              <strong>{stats.count}</strong>
              <small>{stats.topics} topics · {stats.terms} terms</small>
            </div>
            <div className="library-stat">
              <span className="library-stat-label">Library data</span>
              <strong>{formatBytes(stats.bytes)}</strong>
              <small>
                {stats.frames} {stats.frames === 1 ? 'screenshot' : 'screenshots'} ({formatBytes(stats.frameBytes)})
              </small>
            </div>
            <div className="library-stat">
              <span className="library-stat-label">Browser storage</span>
              <strong>{Number.isFinite(storage.usage) ? formatBytes(storage.usage) : formatBytes(stats.bytes)}</strong>
              <small>
                {storage.quota ? `of ${formatBytes(storage.quota)} (${quotaRatio}%)` : 'Stored locally in Chrome'}
              </small>
            </div>
          </div>
          {quotaRatio !== null && <progress className="library-quota-bar" aria-label="Storage quota used"
            max={storage.quota} value={storage.usage} />}
        </section>

        <section className="library-controls" aria-label="Search and sort lectures">
          <div className="library-search-wrap">
            <label htmlFor="library-search" className="sr-only">Search saved lectures, notes, and terms</label>
            <input
              id="library-search"
              type="search"
              value={query}
              onChange={event => setQuery(event.currentTarget.value)}
              placeholder="Search lecture titles, notes, and terms…"
            />
            {query && <button type="button" className="library-clear-search" aria-label="Clear search"
              onClick={() => setQuery('')}>Clear</button>}
          </div>
          <div className="library-sort-wrap">
            <label htmlFor="library-sort">Sort by</label>
            <select id="library-sort" value={sortBy} onChange={event => setSortBy(event.currentTarget.value)}>
              <option value="notes">Most notes</option>
              <option value="size">Largest size</option>
              <option value="watched">Furthest watched</option>
              <option value="title">Title (A–Z)</option>
            </select>
          </div>
        </section>

        {exportOpen && <form className="library-export-panel" onSubmit={runLibraryExport}>
          <div className="library-export-grid">
            <fieldset className="export-scope">
              <legend>Scope</legend>
              <label><input type="radio" name="lib-scope" checked={exportScope === 'all'}
                onChange={() => setExportScope('all')} /><span>Entire library ({lectures.length})</span></label>
              <label><input type="radio" name="lib-scope" checked={exportScope === 'selected'}
                disabled={!selectedIds.size} onChange={() => setExportScope('selected')} />
                <span>Selected lectures ({selectedIds.size})</span></label>
            </fieldset>
            <fieldset className="export-scope">
              <legend>Format</legend>
              <label><input type="radio" name="lib-fmt" checked={exportFormat === 'zip'}
                onChange={() => setExportFormat('zip')} /><span>Library ZIP (Markdown + images + Anki)</span></label>
              <label><input type="radio" name="lib-fmt" checked={exportFormat === 'anki'}
                onChange={() => setExportFormat('anki')} /><span>Anki deck (.txt TSV)</span></label>
            </fieldset>
            <fieldset className="export-scope">
              <legend>Languages</legend>
              {LANGUAGE_IDS.map(id => <label key={id}>
                <input type="checkbox" checked={exportLanguages.has(id)} onChange={() => toggleExportLanguage(id)} />
                <span>{LANGUAGES[id].label}</span>
              </label>)}
            </fieldset>
            <fieldset className="export-scope">
              <legend>Include</legend>
              {exportFormat === 'zip' && <label>
                <input type="checkbox" checked={includeScreenshots}
                  onChange={event => setIncludeScreenshots(event.currentTarget.checked)} />
                <span>Screenshots</span>
              </label>}
              <label>
                <input type="checkbox" checked={includeUserNotes}
                  onChange={event => setIncludeUserNotes(event.currentTarget.checked)} />
                <span>My notes</span>
              </label>
              <label>
                <input type="checkbox" checked={excludeBad}
                  onChange={event => setExcludeBad(event.currentTarget.checked)} />
                <span>Exclude topics flagged as “Needs work”</span>
              </label>
              <label>
                <input type="checkbox" checked={quizStyle === 'cloze'}
                  onChange={event => setQuizStyle(event.currentTarget.checked ? 'cloze' : 'basic')} />
                <span>Cloze quiz cards (Anki)</span>
              </label>
            </fieldset>
          </div>
          {exportProgress && <div className="library-export-progress" role="status">
            <progress max={exportProgress.total} value={exportProgress.current} />
            <span>Exporting {exportProgress.current} / {exportProgress.total} — {exportProgress.title}</span>
          </div>}
          <div className="library-export-footer">
            {exportController ? <button type="button" className="danger" onClick={() => exportController.abort()}>
              Cancel export
            </button> : <>
              <button type="button" onClick={() => setExportOpen(false)}>Close</button>
              <button type="submit" className="primary">
                {exportFormat === 'zip' ? 'Download Library ZIP' : 'Download Anki (.txt)'}
              </button>
            </>}
          </div>
        </form>}

        {error && <p className="library-status" role="status">{error}</p>}

        {loading && !lectures.length ? <div className="empty">
          <h3>Loading saved lectures…</h3>
        </div> : !lectures.length ? <div className="empty">
          <span className="empty-mark" aria-hidden="true"><i /><i /></span>
          <h3>No saved lectures yet</h3>
          <p>Open a YouTube lecture and launch Lecture Notes from the side panel to build your library.</p>
        </div> : !filtered.length ? <div className="empty">
          <span className="empty-mark" aria-hidden="true"><i /><i /></span>
          <h3>No matching lectures or terms</h3>
          <p>No saved notes matched “{query.trim()}”.</p>
          <button type="button" onClick={() => setQuery('')}>Show all lectures</button>
        </div> : <section className="library-list" aria-label="Saved lectures">
          <p className="library-count" role="status">
            Showing {filtered.length} of {lectures.length} {lectures.length === 1 ? 'lecture' : 'lectures'}
          </p>
          {filtered.map(item => <LectureCard
            key={item.lecture.videoId}
            item={item}
            selected={selectedIds.has(item.lecture.videoId)}
            confirmingDelete={confirmDeleteId === item.lecture.videoId}
            busy={busyId === item.lecture.videoId}
            onToggleSelect={toggleSelectLecture}
            onRequestDelete={setConfirmDeleteId}
            onCancelDelete={() => setConfirmDeleteId(null)}
            onConfirmDelete={id => void handleDeleteLecture(id)}
            onOpenReader={lecture => void openReader(lecture)}
          />)}
        </section>}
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
  createRoot(root).render(<LibraryApp />);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount, {once: true});
} else {
  mount();
}
