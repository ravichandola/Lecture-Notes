import {useState} from 'react';
import type {ChangeEvent} from 'react';
import {createRoot} from 'react-dom/client';
import {createBackup, restoreBackup} from '../../../backend/database/backup.ts';
import {downloadFile} from '../../../backend/platform/download.ts';

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

function Backup() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setError('');
    setMessage('Working…');
    try {
      setMessage(await action());
    } catch (failure) {
      setMessage('');
      setError(failure instanceof Error ? failure.message : 'That did not work.');
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    run(async () => {
      const {file, lectures} = await createBackup();
      downloadFile(file, file.type, 'ndjson', `notestream-backup-${new Date().toISOString().slice(0, 10)}`);
      return `Backup downloaded with ${plural(lectures, 'lecture')}.`;
    });

  function restore(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    void run(async () => {
      const result = await restoreBackup(file);
      return (
        `Restored ${plural(result.lectures, 'lecture')} and ${plural(result.playlists, 'playlist')}.` +
        (result.skipped ? ` ${plural(result.skipped, 'lecture')} already here, left unchanged.` : '')
      );
    });
  }

  return (
    <main className="workspace">
      <section className="empty">
        <h1>Backup and restore</h1>
        <p>
          Move your lectures, screenshots, flashcards, playlists and progress to another install. Your Gemini key and
          sign-in are not included.
        </p>
        <p>
          <button className="ns-button primary" type="button" disabled={busy} onClick={() => void save()}>
            Download backup
          </button>
        </p>
        <p>
          <label className="ns-field">
            Restore from a backup file
            <input type="file" accept=".ndjson" disabled={busy} onChange={restore} />
          </label>
        </p>
        {message && <p role="status">{message}</p>}
        {error && <p role="alert">{error}</p>}
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Backup />);
