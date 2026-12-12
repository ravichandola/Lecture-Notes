import {useEffect, useRef, useState} from 'react';
import type {FormEvent, ReactNode} from 'react';
import type {AskTurn} from '../../../backend/domain/lecture.ts';
import type {TimeLinkProps} from '../notes/note-content.tsx';
import {FormattedText, TimeLink} from '../notes/note-content.tsx';
import {StudioIcon} from './studio-art.tsx';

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
  languageLabel?: string;
  footer?: ReactNode;
  initialQuestion?: string;
}

export function AskLecture({
  ask,
  videoId,
  onAsk,
  onClear,
  onJumpTime,
  onJumpNote,
  languageLabel = 'Hinglish',
  footer,
  initialQuestion = '',
}: AskProps) {
  const [question, setQuestion] = useState(initialQuestion);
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

  return (
    <div className="ask-workspace">
      <div className="ask-header-row">
        <div className="studio-ask-heading">
          <h2>
            {turns.length ? (
              'Let’s make it click.'
            ) : (
              <>
                What would you like
                <br className="studio-heading-break" /> to{' '}
                <span>
                  understand?
                  <svg viewBox="0 0 260 12" fill="none" aria-hidden="true">
                    <path d="M3 8C70 1 173 1 257 7" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
                  </svg>
                </span>
              </>
            )}
          </h2>
          {turns.length === 0 && <p>Answers come from this lecture, with timestamps.</p>}
        </div>
        {turns.length > 0 && (
          <button type="button" className="ask-clear-btn" onClick={onClear} disabled={pending}>
            Clear chat
          </button>
        )}
      </div>

      {turns.length === 0 && (
        <>
          <div className="ask-suggestions studio-quick-prompts" aria-label="Quick questions">
            <button
              type="button"
              onClick={() => pickSuggestion('Summarize the key ideas covered so far in this lecture.')}
              disabled={pending}
            >
              <StudioIcon name="sparkles" /> Summarize so far
            </button>
            <button
              type="button"
              onClick={() =>
                pickSuggestion(`Explain the main ideas of this lecture in ${languageLabel}, with a simple example.`)
              }
              disabled={pending}
            >
              <StudioIcon name="chat" /> Explain in {languageLabel}
            </button>
          </div>
          {suggestions.length > 0 && (
            <details className="studio-more-questions">
              <summary>
                Or explore a question from your notes <span aria-hidden="true">↗</span>
              </summary>
              <div className="ask-suggestions" aria-label="Suggested questions">
                {suggestions.map((item, index) => (
                  <button key={index} type="button" onClick={() => pickSuggestion(item)} disabled={pending}>
                    {item}
                  </button>
                ))}
              </div>
            </details>
          )}
        </>
      )}

      {turns.length > 0 && (
        <div className="ask-thread" ref={listRef} aria-label="Lecture Q and A">
          {turns.map(turn => (
            <div key={turn.id} className="ask-turn">
              <div className="ask-question">
                <p>{turn.question}</p>
              </div>
              <div className={turn.found ? 'ask-answer' : 'ask-answer is-refusal'}>
                {turn.found ? (
                  <ul className="ask-segments">
                    {(turn.segments ?? []).map(({text, cues, noteRef}, index) => (
                      <li key={index}>
                        <p>
                          <FormattedText text={text} />
                        </p>
                        <div className="ask-citations">
                          {cues.map(cue => (
                            <TimeLink
                              key={cue.start}
                              videoId={videoId}
                              start={cue.start}
                              title={cue.text}
                              onJump={onJumpTime}
                            />
                          ))}
                          {noteRef && (
                            <button
                              type="button"
                              className="ask-note-link"
                              onClick={() => onJumpNote(noteRef.sectionId, noteRef.start)}
                            >
                              Go to this note →
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="ask-refusal-copy">{turn.refusal || 'Not found in this lecture.'}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {pending && (
        <div className="ask-pending" aria-live="polite">
          <span className="skeleton skeleton-title" />
          <span className="skeleton skeleton-line" />
        </div>
      )}

      {error && (
        <p className="ask-error" role="status">
          {error}
        </p>
      )}

      <form className="ask-form" onSubmit={submit} noValidate>
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about this lecture
        </label>
        <input
          id="ask-input"
          type="text"
          value={question}
          onChange={event => setQuestion(event.currentTarget.value)}
          placeholder="Ask about this lecture…"
          disabled={pending}
        />
        <button
          type="submit"
          className="primary"
          disabled={pending || !question.trim()}
          aria-label={pending ? 'Asking…' : 'Ask'}
          title="Send question"
        >
          <StudioIcon name="send" size={25} />
        </button>
      </form>
      {footer}
      {!privacySeen && (
        <div className="ask-privacy-note" role="note">
          <p>Your question and matching lecture excerpts are sent to Gemini. Screenshots stay local.</p>
          <button type="button" onClick={dismissPrivacy}>
            Got it
          </button>
        </div>
      )}
    </div>
  );
}
