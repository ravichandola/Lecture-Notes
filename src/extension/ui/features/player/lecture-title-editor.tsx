import {useRef, useState} from 'react';
import {PlayerIcon} from './player-icons.tsx';
import {splitLessonNumber, tidyLectureTitle} from './lecture-title.ts';

/**
 * The lecture title above the transcript tools: file-name junk tidied away, a leading number shown
 * as a "Lesson N" eyebrow, and a pencil to rename it in place (Enter saves, Escape cancels).
 */
export function LectureTitleEditor({title, onRename}: {title: string; onRename: (title: string) => void}) {
  const {lesson, text} = splitLessonNumber(tidyLectureTitle(title));
  const [draft, setDraft] = useState<string | null>(null);
  // Escape unmounts the input, which can still fire blur: this stops that blur from saving.
  const closing = useRef(false);

  function commit() {
    if (draft === null || closing.current) return;
    const next = draft.replace(/\s+/g, ' ').trim();
    setDraft(null);
    if (!next || next === text) return;
    // Keep the lesson number (it orders the queue) unless the new name brings its own.
    onRename(lesson !== null && !/^\d/.test(next) ? `${lesson} ${next}` : next);
  }

  return (
    <div className="player-title-block">
      {lesson !== null && <span className="player-lesson-eyebrow">Lesson {lesson}</span>}
      {draft === null ? (
        <div className="player-title-line">
          <h2 id="local-video-title" title={title}>
            {text}
          </h2>
          <button
            type="button"
            id="player-rename-btn"
            className="player-title-edit"
            aria-label="Rename video"
            title="Rename video"
            onClick={() => {
              closing.current = false;
              setDraft(text);
            }}
          >
            <PlayerIcon name="edit" size={15} />
          </button>
        </div>
      ) : (
        <form
          className="player-title-line"
          onSubmit={event => {
            event.preventDefault();
            commit();
          }}
        >
          <input
            id="player-title-input"
            className="player-title-input"
            type="text"
            value={draft}
            maxLength={160}
            autoFocus
            aria-label="Video title"
            onFocus={event => event.currentTarget.select()}
            onChange={event => setDraft(event.currentTarget.value)}
            onBlur={commit}
            onKeyDown={event => {
              if (event.key === 'Escape') {
                event.preventDefault();
                closing.current = true;
                setDraft(null);
              }
            }}
          />
          <button
            type="submit"
            className="player-title-edit is-save"
            aria-label="Save title"
            title="Save title"
            onMouseDown={event => event.preventDefault()}
          >
            <PlayerIcon name="check" size={15} />
          </button>
        </form>
      )}
    </div>
  );
}
