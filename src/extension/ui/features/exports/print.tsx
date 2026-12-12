import type {PrintDocument} from '../../../backend/domain/lecture.ts';
import {useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {readPrint} from '../../../backend/database/history.ts';
import {VisualNotes} from '../notes/notes.tsx';

function PrintPanel() {
  const [job, setJob] = useState<PrintDocument | null>(null);
  const [status, setStatus] = useState('Preparing your notes…');
  const [ready, setReady] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const id = new URL(location.href).searchParams.get('job');
    async function load() {
      try {
        const result = id && (await readPrint(id));
        if (!result) {
          setStatus('This export has expired. Open Export in the lecture panel to try again.');
          return;
        }
        if (result.filename) document.title = result.filename;
        setJob(result);
      } catch (error) {
        setStatus('Could not open the PDF preview. Try exporting again.');
        console.warn(error);
      }
    }
    void load();
  }, []);
  useEffect(() => {
    if (!job) return;
    let cancelled = false;
    async function prepare() {
      await Promise.all(
        [...(content.current?.querySelectorAll('img') ?? [])].map(image => image.decode().catch(() => {})),
      );
      if (cancelled) return;
      setStatus('Choose Save as PDF in the print dialog.');
      setReady(true);
      window.print();
    }
    void prepare();
    return () => {
      cancelled = true;
    };
  }, [job]);
  return (
    <>
      <div className="print-toolbar">
        <p id="print-status" role="status">
          {status}
        </p>
        <button id="print" className="primary" type="button" hidden={!ready} onClick={() => window.print()}>
          Print / Save as PDF
        </button>
      </div>
      <div id="print-content" ref={content}>
        {job && <VisualNotes lecture={job.lecture} entries={job.entries} print />}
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
  createRoot(root).render(<PrintPanel />);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount, {once: true});
} else {
  mount();
}
