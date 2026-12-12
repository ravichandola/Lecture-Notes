import {useEffect, useRef, useState} from 'react';
import {NoteSection} from '../notes/notes.tsx';
import {markdownNotes} from '../exports/notes-export.ts';
import {buildNotionZipBlob} from '../exports/export-packages.ts';
import {preparePrint, deleteLectureFrames, notifyHistoryChange} from '../../../backend/database/history.ts';
import {downloadFile} from '../../../backend/platform/download.ts';
import {extensionApi} from '../../../backend/platform/extension-api.ts';
import {getLanguage} from '../../../backend/domain/languages.ts';
import {StudioIcon} from './studio-art.tsx';
import type {buildLectureNotes} from '../../../backend/study/library-data.ts';

type Notes = ReturnType<typeof buildLectureNotes>;

export function StudyNotes({
  notes,
  focusSection,
  onExplain,
  onPractice,
  onRefresh,
  onExportAnki,
}: {
  notes: Notes;
  focusSection: number | null;
  onExplain: (question: string) => void;
  onPractice: (tab: 'quiz' | 'flashcards') => void;
  onRefresh: () => Promise<void>;
  onExportAnki?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmFrames, setConfirmFrames] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const {lecture, entries, language} = notes;
  const hasFrames = entries.some(entry => entry.frames?.length);

  useEffect(() => {
    if (focusSection === null) return;
    const target = bodyRef.current?.querySelector<HTMLElement>(`[data-section-id="${focusSection}"]`);
    target?.scrollIntoView({block: 'center'});
    target?.focus({preventScroll: true});
  }, [focusSection]);

  async function exportNotes(format: 'md' | 'html' | 'pdf' | 'notion') {
    setBusy(true);
    setError('');
    try {
      const cleanEntries = entries.map(entry => ({
        ...entry,
        frames: (entry.frames ?? []).map(({start, image}) => ({start, image})),
      }));
      const filename = 'notestream-' + lecture.id.replace(/[^\w-]/g, '') + '-' + language;
      if (format === 'md')
        downloadFile(markdownNotes(lecture, cleanEntries), 'text/markdown;charset=utf-8', 'md', filename);
      else if (format === 'notion')
        downloadFile(
          buildNotionZipBlob(lecture, cleanEntries, filename),
          'application/zip',
          'zip',
          filename + '-notion',
        );
      else if (format === 'html') {
        const {readExportStyles, renderHtmlExport} = await import('../exports/html-export.tsx');
        downloadFile(
          renderHtmlExport(lecture, cleanEntries, await readExportStyles()),
          'text/html;charset=utf-8',
          'html',
          filename,
        );
      } else {
        const job = await preparePrint({lecture, entries: cleanEntries, filename});
        const url =
          (extensionApi()?.runtime?.getURL?.('extension/pages/pdf-preview.html') ??
            'extension/pages/pdf-preview.html') +
          '?job=' +
          job;
        if (extensionApi()?.tabs?.create) await extensionApi()!.tabs!.create!({url});
        else window.open(url, '_blank', 'noopener');
      }
    } catch {
      setError('Could not export these notes. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function clearFrames() {
    setBusy(true);
    setError('');
    try {
      await deleteLectureFrames(lecture.id);
      notifyHistoryChange('frames-cleared', lecture.id);
      setConfirmFrames(false);
      await onRefresh();
    } catch {
      setError('Could not clear screenshots. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="studio-notes" ref={bodyRef}>
      <div className="studio-notes-toolbar">
        <h2>Your lecture notes</h2>
        <details className="studio-notes-export">
          <summary>Export notes</summary>
          <div className="studio-export-options">
            {(['pdf', 'html', 'md', 'notion'] as const).map(format => (
              <button
                type="button"
                key={format}
                disabled={busy || !entries.length}
                onClick={() => void exportNotes(format)}
              >
                {{pdf: 'PDF', html: 'HTML', md: 'Markdown', notion: 'Notion ZIP'}[format]}
              </button>
            ))}
            {onExportAnki && (
              <button type="button" onClick={onExportAnki} disabled={busy || !entries.length}>
                Anki
              </button>
            )}
          </div>
        </details>
      </div>
      {error && (
        <p role="status" className="ask-error">
          {error}
        </p>
      )}
      {!entries.length ? (
        <div className="empty">
          <h3>No {getLanguage(language).label} notes saved yet</h3>
          <p>Open this lecture in the side panel to generate notes, or switch language above.</p>
        </div>
      ) : (
        <>
          <div className="studio-note-list">
            {entries.map(entry => (
              <section key={entry.id} className="studio-note-group" data-section-id={entry.id} tabIndex={-1}>
                <NoteSection entry={entry} videoId={lecture.id} exported />
                {!!entry.topics?.length && (
                  <div className="studio-note-actions">
                    <button
                      type="button"
                      onClick={() =>
                        onExplain(
                          `Explain ${entry.topics!.map(topic => topic.heading).join(', ')} in ${getLanguage(language).label}, using a simple example.`,
                        )
                      }
                    >
                      <StudioIcon name="sparkles" size={15} /> Explain this section
                    </button>
                    <button type="button" onClick={() => onPractice('quiz')}>
                      Practice quiz
                    </button>
                    <button type="button" onClick={() => onPractice('flashcards')}>
                      Review flashcards
                    </button>
                  </div>
                )}
              </section>
            ))}
          </div>
          {hasFrames && (
            <div className="studio-notes-manage">
              {confirmFrames ? (
                <>
                  <span>Remove saved screenshots from this lecture?</span>
                  <button type="button" className="danger" disabled={busy} onClick={() => void clearFrames()}>
                    Confirm clear screenshots
                  </button>
                  <button type="button" disabled={busy} onClick={() => setConfirmFrames(false)}>
                    Cancel
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => setConfirmFrames(true)}>
                  Clear screenshots
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
