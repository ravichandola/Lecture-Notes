import {hasProductAccess} from '../../../backend/platform/cloud/workspace.ts';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {
  deleteLecture,
  listLectures,
  notifyHistoryChange,
  readHistory,
  storageEstimate,
} from '../../../backend/database/history.ts';
import {LANGUAGES, LANGUAGE_IDS, languageLabel} from '../../../backend/domain/languages.ts';
import {filterExportEntries} from '../exports/notes-export.ts';
import {timestamp, videoLink} from '../../../backend/domain/transcript.ts';
import {localLectureId} from '../../../backend/domain/lecture-source.ts';
import {openLocalPlayerTab} from '../../../backend/platform/local/player.ts';
import {SEARCH_MAX, cleanQuery, resultLabel} from '../../../../shared/design-system/search.js';
import {buildLibraryZipBlob} from '../exports/export-packages.ts';
import {TimeLink} from '../notes/note-content.tsx';
import {
  buildLectureNotes,
  filterAndSortLectures,
  formatBytes,
  totalTerms,
  totalTopics,
} from '../../../backend/study/library-data.ts';
import {buildAnkiCards, exportAnkiTsv} from '../../../backend/study/revision.ts';
import {downloadFile} from '../../../backend/platform/download.ts';
import type {FormEvent} from 'react';
import type {Language} from '../../../backend/domain/languages.ts';
import {extensionApi} from '../../../backend/platform/extension-api.ts';
import type {LectureSummary} from '../../../backend/database/history.ts';
import type {AnkiCard} from '../../../backend/study/revision.ts';

type LibraryItem = ReturnType<typeof filterAndSortLectures>[number];
function LanguageBadge({language}: {language: Language}) {
  return (
    <span className="library-lang-badge" data-lang={language}>
      {languageLabel(language)}
    </span>
  );
}

function MatchList({
  videoId,
  matches,
  totalMatches,
}: {
  videoId: string;
  matches: LibraryItem['matches'];
  totalMatches: number;
}) {
  if (!matches.length) return null;
  return (
    <div className="library-matches" aria-label="Matching notes and terms">
      <ul>
        {matches.map((match, index) => (
          <li key={index}>
            <div className="library-match-meta">
              <span className="library-match-kind">
                {match.kind === 'term' ? 'Term' : match.kind === 'chapter' ? 'Chapter' : 'Note'}
              </span>
              {match.kind !== 'chapter' && <LanguageBadge language={match.language} />}
              <TimeLink videoId={videoId} start={match.start} />
            </div>
            {match.kind === 'term' && (
              <p>
                <strong>{match.term}</strong> — {match.meaning}
              </p>
            )}
            {match.kind === 'chapter' && (
              <p>
                <strong>{match.title}</strong>
              </p>
            )}
            {match.kind === 'note' && (
              <p>
                {match.heading && <strong>{match.heading}: </strong>}
                {match.snippet}
              </p>
            )}
          </li>
        ))}
      </ul>
      {totalMatches > matches.length && (
        <p className="library-more-matches">
          +{totalMatches - matches.length} more {totalMatches - matches.length === 1 ? 'match' : 'matches'} inside notes
        </p>
      )}
    </div>
  );
}

function LectureCard({
  item,
  selected,
  confirmingDelete,
  busy,
  onToggleSelect,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
  onOpenReader,
}: {
  item: LibraryItem;
  selected: boolean;
  confirmingDelete: boolean;
  busy: boolean;
  onToggleSelect: (videoId: string) => void;
  onRequestDelete: (videoId: string) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (videoId: string) => void | Promise<unknown>;
  onOpenReader: (lecture: LectureSummary) => void | Promise<unknown>;
}) {
  const {lecture, matches, totalMatches} = item;
  const {videoId, title, duration, watchedThrough, languages, frameCount, bytes, frameBytes, captionCount} = lecture;
  const terms = totalTerms(lecture);
  const topics = totalTopics(lecture);
  const weakSum = LANGUAGE_IDS.reduce((sum, id) => sum + (languages[id]?.weakCount ?? 0), 0);
  const hasQuiz = LANGUAGE_IDS.some(id => languages[id]?.quiz);
  const hasInterview = LANGUAGE_IDS.some(id => languages[id]?.interview);
  const progressRatio = duration > 0 ? Math.min(100, Math.round((watchedThrough / duration) * 100)) : 0;
  const resumeTime = watchedThrough > 0 ? timestamp(watchedThrough) : '';

  return (
    <article className="library-card">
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
            <h2>{title || 'Untitled lecture'}</h2>
          </div>
          <p className="library-card-sub">
            {duration > 0 && (
              <span>
                {timestamp(watchedThrough)} / {timestamp(duration)} watched ({progressRatio}%)
              </span>
            )}
            {!duration && watchedThrough > 0 && <span>Watched to {resumeTime}</span>}
            {!duration && !watchedThrough && <span>Not started</span>}
          </p>
        </div>
        <div
          className="library-storage-pill"
          title={frameBytes ? `Screenshots: ${formatBytes(frameBytes)}` : 'Notes & captions only'}
        >
          <strong>{formatBytes(bytes)}</strong>
          {frameCount > 0 && (
            <small>
              {frameCount} {frameCount === 1 ? 'screenshot' : 'screenshots'}
            </small>
          )}
        </div>
      </div>

      {duration > 0 && (
        <progress
          className="library-progress"
          aria-label="Lecture progress"
          max={duration}
          value={Math.min(watchedThrough, duration)}
        />
      )}

      <div className="library-badges">
        {LANGUAGE_IDS.map(id => {
          const count = languages[id]?.topics ?? 0;
          return count > 0 ? (
            <span key={id} className="library-badge">
              {languageLabel(id)} · {count} {count === 1 ? 'topic' : 'topics'}
            </span>
          ) : null;
        })}
        {terms > 0 && (
          <span className="library-badge">
            {terms} {terms === 1 ? 'term' : 'terms'}
          </span>
        )}
        {hasQuiz && <span className="library-badge">Quiz saved</span>}
        {hasInterview && <span className="library-badge">Interview Qs</span>}
        {localLectureId(videoId) && <span className="library-badge">Local video</span>}
        {weakSum > 0 && (
          <span className="library-badge warn">
            {weakSum} weak {weakSum === 1 ? 'topic' : 'topics'}
          </span>
        )}
        {topics === 0 && captionCount > 0 && (
          <span className="library-badge muted">Captions only ({captionCount})</span>
        )}
      </div>

      <MatchList videoId={videoId} matches={matches} totalMatches={totalMatches} />

      <div className="library-card-actions">
        <button type="button" className="primary" onClick={() => onOpenReader(lecture)} disabled={busy}>
          Open notes
        </button>
        <a
          className="library-link-button"
          href={videoLink(videoId, watchedThrough)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={event => {
            if (!localLectureId(videoId)) return;
            event.preventDefault();
            void openLocalPlayerTab(videoId, watchedThrough);
          }}
        >
          {watchedThrough > 0 ? 'Resume lecture ↗' : 'Open lecture ↗'}
        </a>
        <div className="library-delete-slot">
          {confirmingDelete ? (
            <>
              <span className="library-confirm-label">Delete all saved data?</span>
              <button type="button" className="danger" onClick={() => onConfirmDelete(videoId)} disabled={busy}>
                {busy ? 'Deleting…' : 'Confirm'}
              </button>
              <button type="button" onClick={onCancelDelete} disabled={busy}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button" className="danger-ghost" onClick={() => onRequestDelete(videoId)} disabled={busy}>
              Delete
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

export function LibraryManager({onOpenLecture}: {onOpenLecture: (lecture: LectureSummary) => void}) {
  const [lectures, setLectures] = useState<LectureSummary[]>([]);
  const [storage, setStorage] = useState<StorageEstimate>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState('notes');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState(() => new Set<string>());
  const [exportOpen, setExportOpen] = useState(false);
  const [exportScope, setExportScope] = useState('all');
  const [exportFormat, setExportFormat] = useState('zip');
  const [exportLanguages, setExportLanguages] = useState(() => new Set(LANGUAGE_IDS));
  const [includeScreenshots, setIncludeScreenshots] = useState(true);
  const [includeUserNotes, setIncludeUserNotes] = useState(true);
  const [excludeBad, setExcludeBad] = useState(false);
  const [quizStyle, setQuizStyle] = useState<'basic' | 'cloze'>('basic');
  const [exportProgress, setExportProgress] = useState<{current: number; total: number; title: string} | null>(null);
  const [exportController, setExportController] = useState<AbortController | null>(null);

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
      void refresh();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);

  const filtered = useMemo(() => filterAndSortLectures(lectures, cleanQuery(query), sortBy), [lectures, query, sortBy]);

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

  function toggleSelectLecture(videoId: string) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(videoId)) next.delete(videoId);
      else next.add(videoId);
      return next;
    });
  }

  function toggleExportLanguage(id: Language) {
    setExportLanguages(prev => {
      const next = new Set(prev);
      if (next.has(id) && next.size > 1) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function runLibraryExport(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!hasProductAccess('export-packages')) return;
    const targetLectures =
      exportScope === 'selected' ? lectures.filter(item => selectedIds.has(item.videoId)) : lectures;
    const langs = LANGUAGE_IDS.filter(id => exportLanguages.has(id));
    if (!targetLectures.length || !langs.length || exportController) return;

    const controller = new AbortController();
    setExportController(controller);
    setError('');
    setExportProgress({current: 0, total: targetLectures.length, title: 'Starting…'});

    try {
      if (exportFormat === 'anki') {
        const allCards: AnkiCard[] = [];
        for (let i = 0; i < targetLectures.length; i++) {
          if (controller.signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
          const summary = targetLectures[i];
          setExportProgress({current: i + 1, total: targetLectures.length, title: summary.title || summary.videoId});
          const records = await readHistory(summary.videoId);
          for (const lang of langs) {
            const built = buildLectureNotes(summary.videoId, records, lang);
            if (
              !built.counts[lang] &&
              !built.quizResult?.questions?.length &&
              !built.interviewResult?.questions?.length
            )
              continue;
            const filtered = filterExportEntries(built.entries, {
              includeUserNotes,
              includeScreenshots: false,
              excludeBad,
            });
            allCards.push(
              ...buildAnkiCards({
                videoId: summary.videoId,
                lectureTitle: summary.title || summary.videoId,
                entries: filtered,
                quizResult: built.quizResult,
                interviewResult: built.interviewResult,
                revision: built.revision,
                language: lang,
                quizStyle,
              }),
            );
          }
          await new Promise(resolve => setTimeout(resolve, 0));
        }
        if (!allCards.length) {
          setError('No terms or practice cards matched your Anki export selection.');
          return;
        }
        downloadFile(
          exportAnkiTsv(allCards),
          'text/tab-separated-values;charset=utf-8',
          'tsv',
          'notestream-library-anki',
        );
      } else {
        const version = extensionApi()?.runtime?.getManifest?.().version ?? '2.0.2';
        const {blob, count} = await buildLibraryZipBlob({
          lectures: targetLectures,
          languages: langs,
          version,
          options: {
            includeScreenshots: includeScreenshots && hasProductAccess('screenshots'),
            includeUserNotes,
            excludeBad,
            quizStyle,
            includeAnki: true,
          },
          readLectureRecords: readHistory,
          onProgress: setExportProgress,
          signal: controller.signal,
        });
        if (!count) {
          setError('No matching notes or cards found for this export.');
          return;
        }
        downloadFile(blob, 'application/zip', 'zip', 'notestream-library');
      }
      setExportOpen(false);
    } catch (exportError) {
      if (!(exportError instanceof Error && exportError.name === 'AbortError')) {
        setError('Could not complete library export.');
        console.warn(exportError);
      }
    } finally {
      setExportController(null);
      setExportProgress(null);
    }
  }

  async function handleDeleteLecture(videoId: string) {
    setBusyId(videoId);
    setError('');
    try {
      await deleteLecture(videoId);
      notifyHistoryChange('deleted', videoId);
      setConfirmDeleteId(null);
      setSelectedIds(current => new Set([...current].filter(id => id !== videoId)));
      await refresh();
    } catch (deleteError) {
      setError('Could not delete lecture data.');
      console.warn(deleteError);
    } finally {
      setBusyId(null);
    }
  }

  const quotaRatio =
    typeof storage.quota === 'number' &&
    storage.quota > 0 &&
    typeof storage.usage === 'number' &&
    Number.isFinite(storage.usage)
      ? Math.min(100, Math.round((storage.usage / storage.quota) * 1000) / 10)
      : null;

  return (
    <>
      <div className="studio-manager-toolbar">
        <button
          type="button"
          hidden={!hasProductAccess('export-packages')}
          className={exportOpen ? 'primary' : undefined}
          disabled={!lectures.length}
          onClick={() => setExportOpen(value => !value)}
        >
          Export library
        </button>
        <button type="button" onClick={() => void refresh()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
        {/* Not tied to a plan: a learner can always take their own data with them. */}
        <button type="button" onClick={() => window.open(new URL('backup.html', location.href), '_blank', 'noopener')}>
          Backup &amp; restore
        </button>
      </div>
      <div className="studio-manager-content">
        <section className="library-summary" aria-label="Storage overview">
          <div className="library-summary-grid">
            <div className="library-stat">
              <span className="library-stat-label">Saved lectures</span>
              <strong>{stats.count}</strong>
              <small>
                {stats.topics} topics · {stats.terms} terms
              </small>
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
              <strong>
                {typeof storage.usage === 'number' && Number.isFinite(storage.usage)
                  ? formatBytes(storage.usage)
                  : formatBytes(stats.bytes)}
              </strong>
              <small>
                {storage.quota ? `of ${formatBytes(storage.quota)} (${quotaRatio}%)` : 'Stored locally in Chrome'}
              </small>
            </div>
          </div>
          {quotaRatio !== null && (
            <progress
              className="library-quota-bar"
              aria-label="Storage quota used"
              max={storage.quota}
              value={storage.usage}
            />
          )}
        </section>

        <section className="library-controls" aria-label="Search and sort lectures">
          <div className="library-search-wrap">
            <label htmlFor="library-search" className="sr-only">
              Search saved lectures, notes, and terms
            </label>
            <input
              id="library-search"
              type="search"
              value={query}
              maxLength={SEARCH_MAX}
              onChange={event => setQuery(event.currentTarget.value)}
              placeholder="Search lecture titles, notes, and terms…"
            />
            {query && (
              <button
                type="button"
                className="library-clear-search"
                aria-label="Clear search"
                onClick={() => setQuery('')}
              >
                Clear
              </button>
            )}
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

        {exportOpen && hasProductAccess('export-packages') && (
          <form className="library-export-panel" onSubmit={runLibraryExport}>
            <div className="library-export-grid">
              <fieldset className="export-scope">
                <legend>Scope</legend>
                <label>
                  <input
                    type="radio"
                    name="lib-scope"
                    checked={exportScope === 'all'}
                    onChange={() => setExportScope('all')}
                  />
                  <span>Entire library ({lectures.length})</span>
                </label>
                <label>
                  <input
                    type="radio"
                    name="lib-scope"
                    checked={exportScope === 'selected'}
                    disabled={!selectedIds.size}
                    onChange={() => setExportScope('selected')}
                  />
                  <span>Selected lectures ({selectedIds.size})</span>
                </label>
              </fieldset>
              <fieldset className="export-scope">
                <legend>Format</legend>
                <label>
                  <input
                    type="radio"
                    name="lib-fmt"
                    checked={exportFormat === 'zip'}
                    onChange={() => setExportFormat('zip')}
                  />
                  <span>Library ZIP (Markdown + images + Anki)</span>
                </label>
                <label>
                  <input
                    type="radio"
                    name="lib-fmt"
                    checked={exportFormat === 'anki'}
                    onChange={() => setExportFormat('anki')}
                  />
                  <span>Anki deck (.txt TSV)</span>
                </label>
              </fieldset>
              <fieldset className="export-scope">
                <legend>Languages</legend>
                {LANGUAGE_IDS.map(id => (
                  <label key={id}>
                    <input
                      type="checkbox"
                      checked={exportLanguages.has(id)}
                      onChange={() => toggleExportLanguage(id)}
                    />
                    <span>{LANGUAGES[id].label}</span>
                  </label>
                ))}
              </fieldset>
              <fieldset className="export-scope">
                <legend>Include</legend>
                {exportFormat === 'zip' && (
                  <label>
                    <input
                      type="checkbox"
                      checked={includeScreenshots}
                      onChange={event => setIncludeScreenshots(event.currentTarget.checked)}
                    />
                    <span>Screenshots</span>
                  </label>
                )}
                <label>
                  <input
                    type="checkbox"
                    checked={includeUserNotes}
                    onChange={event => setIncludeUserNotes(event.currentTarget.checked)}
                  />
                  <span>My notes</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={excludeBad}
                    onChange={event => setExcludeBad(event.currentTarget.checked)}
                  />
                  <span>Exclude topics flagged as “Needs work”</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={quizStyle === 'cloze'}
                    onChange={event => setQuizStyle(event.currentTarget.checked ? 'cloze' : 'basic')}
                  />
                  <span>Cloze quiz cards (Anki)</span>
                </label>
              </fieldset>
            </div>
            {exportProgress && (
              <div className="library-export-progress" role="status">
                <progress max={exportProgress.total} value={exportProgress.current} />
                <span>
                  Exporting {exportProgress.current} / {exportProgress.total} — {exportProgress.title}
                </span>
              </div>
            )}
            <div className="library-export-footer">
              {exportController ? (
                <button type="button" className="danger" onClick={() => exportController.abort()}>
                  Cancel export
                </button>
              ) : (
                <>
                  <button type="button" onClick={() => setExportOpen(false)}>
                    Close
                  </button>
                  <button type="submit" className="primary">
                    {exportFormat === 'zip' ? 'Download Library ZIP' : 'Download Anki (.tsv)'}
                  </button>
                </>
              )}
            </div>
          </form>
        )}

        {error && (
          <p className="library-status" role="status">
            {error}
          </p>
        )}

        {loading && !lectures.length ? (
          <div className="empty">
            <h3>Loading saved lectures…</h3>
          </div>
        ) : !lectures.length ? (
          <div className="empty">
            <span className="empty-mark" aria-hidden="true">
              <i />
              <i />
            </span>
            <h3>No saved lectures yet</h3>
            <p>Open a YouTube or Udemy lecture and launch NoteStream from the side panel to build your library.</p>
          </div>
        ) : !filtered.length ? (
          <div className="empty">
            <span className="empty-mark" aria-hidden="true">
              <i />
              <i />
            </span>
            <h3>No matching lectures or terms</h3>
            <p>No saved notes matched “{cleanQuery(query)}”.</p>
            <button type="button" onClick={() => setQuery('')}>
              Show all lectures
            </button>
          </div>
        ) : (
          <section className="library-list" aria-label="Saved lectures">
            <p className="library-count" role="status">
              {cleanQuery(query)
                ? resultLabel(filtered.length, 'lecture', true)
                : `Showing ${filtered.length} of ${resultLabel(lectures.length, 'lecture')}`}
            </p>
            {filtered.map(item => (
              <LectureCard
                key={item.lecture.videoId}
                item={item}
                selected={selectedIds.has(item.lecture.videoId)}
                confirmingDelete={confirmDeleteId === item.lecture.videoId}
                busy={busyId === item.lecture.videoId}
                onToggleSelect={toggleSelectLecture}
                onRequestDelete={setConfirmDeleteId}
                onCancelDelete={() => setConfirmDeleteId(null)}
                onConfirmDelete={id => void handleDeleteLecture(id)}
                onOpenReader={onOpenLecture}
              />
            ))}
          </section>
        )}
      </div>
    </>
  );
}
