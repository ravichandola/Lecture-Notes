import {useEffect, useRef, useState} from 'react';
import type {FormEvent} from 'react';
import type {AskTurn} from '../../domain/lecture.ts';
import type {TimeLinkProps} from '../notes/note-content.tsx';
import {FormattedText, TimeLink} from '../notes/note-content.tsx';

const PRIVACY_SEEN_KEY = 'lecture-notes-ask-privacy-seen';

function readPrivacySeen() {
  try {
    return localStorage.getItem(PRIVACY_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

interface AskProps {
  ask?: {turns?: (AskTurn & {refusal?: string})[]; pending?: boolean; error?: string; suggestions?: string[]};
  videoId: string;
  onAsk: (question: string) => void | Promise<unknown>;
  onClear: () => void | Promise<unknown>;
  onJumpTime?: TimeLinkProps['onJump'];
  onJumpNote: (sectionId: number, start: number) => void | Promise<unknown>;
}

export function AskLecture({ask, videoId, onAsk, onClear, onJumpTime, onJumpNote}: AskProps) {
  const [question, setQuestion] = useState('');
  const [privacySeen, setPrivacySeen] = useState(readPrivacySeen);
  const listRef = useRef<HTMLDivElement>(null);
  const turns = ask?.turns ?? [];
  const pending = Boolean(ask?.pending);
  const error = ask?.error || '';
  const suggestions = ask?.suggestions ?? [];

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns.length, pending]);

  function dismissPrivacy() {
    setPrivacySeen(true);
    try {
      localStorage.setItem(PRIVACY_SEEN_KEY, '1');
    } catch {
      // Ignore storage errors.
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = question.trim();
    if (!clean || pending) return;
    setQuestion('');
    void onAsk(clean);
  }

  function pickSuggestion(text: string) {
    if (pending) return;
    setQuestion('');
    void onAsk(text);
  }

  return <div className="ask-workspace">
    {!privacySeen && <div className="ask-privacy-note" role="note">
      <p>Your question and matching lecture excerpts are sent to Gemini to find timestamped answers. Screenshots stay local.</p>
      <button type="button" onClick={dismissPrivacy}>Got it</button>
    </div>}

    <div className="ask-header-row">
      <span className="ask-subtitle">Answers cite lecture captions with timestamps</span>
      {turns.length > 0 && <button type="button" className="ask-clear-btn" onClick={onClear} disabled={pending}>
        Clear chat
      </button>}
    </div>

    {turns.length === 0 && suggestions.length > 0 && <div className="ask-suggestions" aria-label="Suggested questions">
      {suggestions.map((item, index) => <button key={index} type="button" onClick={() => pickSuggestion(item)} disabled={pending}>
        {item}
      </button>)}
    </div>}

    {turns.length > 0 && <div className="ask-thread" ref={listRef} aria-label="Lecture Q and A">
      {turns.map(turn => <div key={turn.id} className="ask-turn">
        <div className="ask-question"><p>{turn.question}</p></div>
        <div className={turn.found ? 'ask-answer' : 'ask-answer is-refusal'}>
          {turn.found ? <ul className="ask-segments">
            {(turn.segments ?? []).map(({text, cues, noteRef}, index) => <li key={index}>
              <p><FormattedText text={text} /></p>
              <div className="ask-citations">
                {cues.map(cue => <TimeLink
                  key={cue.start}
                  videoId={videoId}
                  start={cue.start}
                  title={cue.text}
                  onJump={onJumpTime}
                />)}
                {noteRef && <button
                  type="button"
                  className="ask-note-link"
                  onClick={() => onJumpNote(noteRef.sectionId, noteRef.start)}
                >
                  Go to this note →
                </button>}
              </div>
            </li>)}
          </ul> : <p className="ask-refusal-copy">{turn.refusal || 'Not found in this lecture.'}</p>}
        </div>
      </div>)}
    </div>}

    {pending && <div className="ask-pending" aria-live="polite">
      <span className="skeleton skeleton-title" />
      <span className="skeleton skeleton-line" />
    </div>}

    {error && <p className="ask-error" role="status">{error}</p>}

    <form className="ask-form" onSubmit={submit}>
      <label htmlFor="ask-input" className="sr-only">Ask a question about this lecture</label>
      <input
        id="ask-input"
        type="text"
        value={question}
        onChange={event => setQuestion(event.currentTarget.value)}
        placeholder="Ask anything from this lecture…"
        disabled={pending}
        required
      />
      <button type="submit" className="primary" disabled={pending || !question.trim()}>
        {pending ? 'Asking…' : 'Ask'}
      </button>
    </form>
  </div>;
}
