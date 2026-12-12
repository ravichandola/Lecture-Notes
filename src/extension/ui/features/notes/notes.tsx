import {memo, useEffect, useRef, useState} from 'react';
import {getLanguage} from '../../../backend/domain/languages.ts';
import {captionPassages, timestamp} from '../../../backend/domain/transcript.ts';
import {chapterGroups} from '../exports/notes-export.ts';

import {FormattedText, TimeLink} from './note-content.tsx';
import type {FormEvent, ReactNode} from 'react';
import type {
  DiagramStep as Step,
  Lecture,
  NoteEdits,
  NoteSection as Section,
  NoteTopic,
  Screenshot,
  UserNote,
} from '../../../backend/domain/lecture.ts';
import type {Language} from '../../../backend/domain/languages.ts';
import type {CaptionRow} from '../../../backend/domain/timeline.ts';
import type {TimeLinkProps} from './note-content.tsx';
import type {RewriteStyle, TextTransformAction} from '../../../backend/platform/chrome-ai/writing-tools.ts';
import {TRANSLATION_TARGETS} from '../../../backend/platform/chrome-ai/language.ts';
import type {TranslationTargetCode} from '../../../backend/platform/chrome-ai/language.ts';

type Link = Omit<TimeLinkProps, 'start' | 'title' | 'label'>;

interface NoteCallbacks {
  onRateTopic?: (sectionId: number, topicIndex: number, rating: 'good' | 'bad', reason?: string) => unknown;
  onSaveUserNote?: (sectionId: number, afterTopic: number, text: string, id?: string) => unknown;
  onDeleteUserNote?: (sectionId: number, id: string) => unknown;
  onExplainFrame?: (start: number) => Promise<string> | unknown;
  onTransformNote?: (text: string, action: TextTransformAction, sectionId?: number) => Promise<string>;
}

interface SectionProps extends Link, NoteCallbacks {
  entry: Section;
  exported?: boolean;
  print?: boolean;
  initialNew?: boolean;
  onRegenerate?: (sectionId: number, hint: string) => unknown;
  onRewriteSection?: (sectionId: number, style: RewriteStyle) => unknown;
  onTranslateSection?: (sectionId: number, targetLanguage: TranslationTargetCode) => unknown;
  onUndo?: (sectionId: number) => unknown;
  onDeleteSection?: (sectionId: number) => unknown;
}

function CaptionLink({row, ...link}: Link & {row: CaptionRow}) {
  return <TimeLink {...link} start={row.start} title={row.text} />;
}

function Disclosure({
  className,
  initiallyOpen = false,
  children,
}: {
  className: string;
  initiallyOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <details className={className} open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      {children}
    </details>
  );
}

function DiagramStep({
  step,
  index,
  flow,
  link,
  print,
  exported,
}: {
  step: Step;
  index: number;
  flow: boolean;
  link: Link;
  print: boolean;
  exported: boolean;
}) {
  const [open, setOpen] = useState(print);
  const labelContent = (
    <>
      <span className="diagram-step-index" aria-hidden="true">
        {flow ? index + 1 : '◆'}
      </span>
      <span className="diagram-step-label">{step.label}</span>
    </>
  );
  const detailContent = (
    <p className="diagram-detail">
      <FormattedText text={step.detail} /> <CaptionLink {...link} row={step.evidence} />
    </p>
  );
  if (exported || print) {
    return (
      <details className="diagram-step" open={print}>
        <summary className="diagram-node">{labelContent}</summary>
        {detailContent}
      </details>
    );
  }
  return (
    <div className={open ? 'diagram-step open' : 'diagram-step'}>
      <button type="button" className="diagram-node" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        {labelContent}
      </button>
      <div className={open ? 'diagram-wrap open' : 'diagram-wrap'}>
        <div className="diagram-inner">{detailContent}</div>
      </div>
    </div>
  );
}

function Diagram({
  diagram,
  link,
  print,
  exported,
}: {
  diagram: NonNullable<NoteTopic['diagram']>;
  link: Link;
  print: boolean;
  exported: boolean;
}) {
  const flow = diagram.kind === 'flow';
  return (
    <figure className={'diagram ' + diagram.kind}>
      <figcaption>{flow ? 'Process flow' : 'Side-by-side comparison'}</figcaption>
      <ol className="diagram-labels">
        {diagram.steps.map((step, index) => (
          <li key={index} className="diagram-item" data-step={index + 1}>
            {flow && index > 0 && (
              <span className="diagram-arrow" aria-hidden="true">
                ↓
              </span>
            )}
            <DiagramStep step={step} index={index} flow={flow} link={link} print={print} exported={exported} />
          </li>
        ))}
      </ol>
    </figure>
  );
}

function CodeBlock({code, exported}: {code: NonNullable<NoteTopic['code']>; exported: boolean}) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard?.writeText(code.snippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard errors in restricted contexts.
    }
  }
  return (
    <div className="code-card">
      <div className="code-card-bar">
        <span>{code.label || 'Snippet'}</span>
        {!exported && (
          <button type="button" className="code-copy" onClick={copy}>
            {copied ? 'Copied!' : 'Copy'}
          </button>
        )}
      </div>
      <pre>
        <code>{code.snippet}</code>
      </pre>
    </div>
  );
}

const BAD_REASONS = [
  {id: 'explanation', label: 'Incorrect explanation'},
  {id: 'timestamp', label: 'Wrong timestamp'},
  {id: 'unclear', label: 'Unclear explanation'},
];

const REGEN_HINTS = [
  {label: 'Default', hint: ''},
  {label: 'Simpler', hint: 'Make the explanation simpler and easier for a beginner.'},
  {label: 'Add example', hint: 'Include a clear, concrete practical example.'},
  {label: 'Shorter', hint: 'Make the explanation and points shorter and more concise.'},
];

const REWRITE_STYLES: {label: string; style: RewriteStyle}[] = [
  {label: 'Shorter', style: 'shorter'},
  {label: 'Deeper', style: 'longer'},
  {label: 'Simpler', style: 'simpler'},
  {label: 'Formal', style: 'formal'},
];

function NoteTransformButtons({
  text,
  sectionId,
  onTransformNote,
  onResult,
}: {
  text: string;
  sectionId: number;
  onTransformNote?: (text: string, action: TextTransformAction, sectionId?: number) => Promise<string>;
  onResult: (nextText: string) => void;
}) {
  const [busy, setBusy] = useState<TextTransformAction | null>(null);
  const [error, setError] = useState('');
  if (!onTransformNote) return null;

  async function run(action: TextTransformAction) {
    if (!text.trim() || busy || !onTransformNote) return;
    setBusy(action);
    setError('');
    try {
      const next = await onTransformNote(text, action, sectionId);
      if (next.trim()) onResult(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not transform note.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <button type="button" disabled={Boolean(busy) || !text.trim()} onClick={() => void run('expand')}>
        {busy === 'expand' ? 'Expanding…' : '✨ Expand'}
      </button>
      <button type="button" disabled={Boolean(busy) || !text.trim()} onClick={() => void run('proofread')}>
        {busy === 'proofread' ? 'Checking…' : '✓ Proofread'}
      </button>
      <button type="button" disabled={Boolean(busy) || !text.trim()} onClick={() => void run('shorter')}>
        {busy === 'shorter' ? 'Shortening…' : 'Shorten'}
      </button>
      {error && (
        <span className="section-regen-error" role="status">
          {error}
        </span>
      )}
    </>
  );
}

function UserNoteCard({
  line,
  sectionId,
  exported,
  onSaveUserNote,
  onDeleteUserNote,
  onTransformNote,
}: NoteCallbacks & {line: UserNote; sectionId: number; exported: boolean}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(line.text);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim()) return;
    onSaveUserNote?.(sectionId, line.afterTopic ?? -1, draft, line.id);
    setEditing(false);
  }

  return (
    <div className="user-note-card">
      <div className="user-note-head">
        <span className="callout-badge user-note-badge">My note</span>
        {!exported && onSaveUserNote && (
          <div className="user-note-actions">
            <button
              type="button"
              onClick={() => {
                setDraft(line.text);
                setEditing(value => !value);
              }}
            >
              {editing ? 'Cancel' : 'Edit'}
            </button>
            <button type="button" onClick={() => onDeleteUserNote?.(sectionId, line.id)}>
              Delete
            </button>
          </div>
        )}
      </div>
      {editing ? (
        <form className="user-note-editor" onSubmit={submit}>
          <textarea rows={2} value={draft} onChange={event => setDraft(event.currentTarget.value)} required />
          <div className="user-note-editor-actions">
            <NoteTransformButtons
              text={draft}
              sectionId={sectionId}
              onTransformNote={onTransformNote}
              onResult={setDraft}
            />
            <button type="submit" className="primary">
              Save
            </button>
          </div>
        </form>
      ) : (
        <p>
          <FormattedText text={line.text} />
        </p>
      )}
    </div>
  );
}

function UserNoteComposer({
  sectionId,
  afterTopic,
  onSaveUserNote,
  onTransformNote,
  onClose,
}: {
  sectionId: number;
  afterTopic: number;
  onSaveUserNote: NonNullable<NoteCallbacks['onSaveUserNote']>;
  onTransformNote?: NoteCallbacks['onTransformNote'];
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!text.trim()) return;
    onSaveUserNote(sectionId, afterTopic, text);
    setText('');
    onClose();
  }
  return (
    <form className="user-note-editor" onSubmit={submit}>
      <label className="sr-only" htmlFor={'my-note-' + sectionId + '-' + afterTopic}>
        Add personal note
      </label>
      <textarea
        id={'my-note-' + sectionId + '-' + afterTopic}
        rows={2}
        value={text}
        onChange={event => setText(event.currentTarget.value)}
        placeholder="Write your note or clarification…"
        required
      />
      <div className="user-note-editor-actions">
        <NoteTransformButtons text={text} sectionId={sectionId} onTransformNote={onTransformNote} onResult={setText} />
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="primary">
          Save My note
        </button>
      </div>
    </form>
  );
}

function topicAnchorTime(topic: NoteTopic) {
  const times = [
    topic.caption.start,
    ...topic.points.map(point => point.evidence.start),
    ...(topic.diagram?.steps.map(step => step.evidence.start) ?? []),
  ].filter(Number.isFinite);
  if (!times.length) return topic.caption.start;
  return times.reduce((sum, t) => sum + t, 0) / times.length;
}

function assignFramesToTopics(topics: readonly NoteTopic[] | undefined, frames: readonly Screenshot[]): Screenshot[][] {
  if (!topics?.length || !frames.length) return [];
  const buckets: Screenshot[][] = topics.map(() => []);
  const anchors = topics.map(topicAnchorTime);
  for (const frame of frames) {
    let bestIndex = 0;
    let bestDistance = Infinity;
    for (let i = 0; i < anchors.length; i++) {
      const distance = Math.abs(frame.start - anchors[i]);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = i;
      }
    }
    buckets[bestIndex].push(frame);
  }
  return buckets;
}

function Topic({
  topic,
  topicIndex,
  sectionId,
  language,
  link,
  print,
  exported,
  ratingEntry,
  userLines,
  topicFrames,
  onRateTopic,
  onSaveUserNote,
  onDeleteUserNote,
  onExplainFrame,
  onTransformNote,
}: NoteCallbacks & {
  topic: NoteTopic;
  topicIndex: number;
  sectionId: number;
  language?: Language;
  link: Link;
  print: boolean;
  exported: boolean;
  ratingEntry?: NonNullable<NoteEdits['ratings']>[string];
  userLines: UserNote[];
  topicFrames: Screenshot[];
}) {
  const [composing, setComposing] = useState(false);
  const currentRating = ratingEntry?.rating;
  const currentReason = ratingEntry?.reason || '';

  return (
    <article className="topic">
      <div className="topic-header">
        <h3>
          <FormattedText text={topic.heading} />
        </h3>
        <CaptionLink {...link} row={topic.caption} />
      </div>
      <p className="explanation">
        <FormattedText text={topic.explanation} />
      </p>
      {topic.takeaway && (
        <div className="takeaway-callout">
          <span className="callout-badge">Key takeaway</span>
          <p>
            <FormattedText text={topic.takeaway} />
          </p>
        </div>
      )}
      {topic.points.length > 0 && (
        <ul className="points">
          {topic.points.map((point, index) => (
            <li key={index}>
              <FormattedText text={point.text} /> <CaptionLink {...link} row={point.evidence} />
            </li>
          ))}
        </ul>
      )}
      {topic.code?.snippet && <CodeBlock code={topic.code} exported={exported} />}
      {!!topic.terms?.length && (
        <dl className="terms">
          {topic.terms.map(({term, meaning}, index) => (
            <div key={index} className="term-item">
              <dt>{term}</dt>
              <dd>
                <FormattedText text={meaning} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {topic.example && (
        <div className="example">
          <strong className="callout-badge example-badge">{getLanguage(language).exampleLabel}</strong>
          <p>
            <FormattedText text={topic.example} />
          </p>
        </div>
      )}
      {topic.diagram && <Diagram diagram={topic.diagram} link={link} print={print} exported={exported} />}
      {!exported && topicFrames.length > 0 && (
        <Screenshots
          frames={topicFrames}
          link={link}
          exported={false}
          label="Visual reference"
          onExplainFrame={onExplainFrame}
        />
      )}

      {userLines.map(line => (
        <UserNoteCard
          key={line.id}
          line={line}
          sectionId={sectionId}
          exported={exported}
          onSaveUserNote={onSaveUserNote}
          onDeleteUserNote={onDeleteUserNote}
          onTransformNote={onTransformNote}
        />
      ))}

      {!exported && (onRateTopic || onSaveUserNote) && (
        <div className={currentRating || composing ? 'topic-feedback-wrap has-active' : 'topic-feedback-wrap'}>
          <div className="topic-feedback-bar">
            {onRateTopic && (
              <>
                <button
                  type="button"
                  className={currentRating === 'good' ? 'topic-rate-btn is-good' : 'topic-rate-btn'}
                  aria-pressed={currentRating === 'good'}
                  onClick={() => onRateTopic(sectionId, topicIndex, 'good')}
                  title="Helpful — keep & lock section"
                >
                  👍 {currentRating === 'good' ? 'Helpful' : ''}
                </button>
                <button
                  type="button"
                  className={currentRating === 'bad' ? 'topic-rate-btn is-bad' : 'topic-rate-btn'}
                  aria-pressed={currentRating === 'bad'}
                  onClick={() => onRateTopic(sectionId, topicIndex, 'bad', currentReason)}
                  title="Incorrect — exclude from practice"
                >
                  👎 {currentRating === 'bad' ? 'Incorrect' : ''}
                </button>
              </>
            )}
            {onSaveUserNote && (
              <button type="button" className="topic-rate-btn" onClick={() => setComposing(value => !value)}>
                + My note
              </button>
            )}
          </div>
          {currentRating === 'bad' && onRateTopic && (
            <div className="bad-reasons" role="group" aria-label="Reason">
              {BAD_REASONS.map(reason => (
                <button
                  key={reason.id}
                  type="button"
                  className={currentReason === reason.id ? 'is-selected' : undefined}
                  onClick={() => onRateTopic(sectionId, topicIndex, 'bad', reason.id)}
                >
                  {reason.label}
                </button>
              ))}
            </div>
          )}
          {composing && onSaveUserNote && (
            <UserNoteComposer
              sectionId={sectionId}
              afterTopic={topicIndex}
              onSaveUserNote={onSaveUserNote}
              onTransformNote={onTransformNote}
              onClose={() => setComposing(false)}
            />
          )}
        </div>
      )}
    </article>
  );
}

function FrameImage({frame, exported, eager = exported}: {frame: Screenshot; exported: boolean; eager?: boolean}) {
  const [loaded, setLoaded] = useState(Boolean(exported));
  const imageRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (exported || imageRef.current?.complete) setLoaded(true);
  }, [exported, frame.image]);
  return (
    <div className={loaded ? 'frame-media is-loaded' : 'frame-media'}>
      <img
        ref={imageRef}
        src={frame.image}
        alt={'Lecture video frame at ' + timestamp(frame.start)}
        loading={eager ? 'eager' : 'lazy'}
        className={loaded ? 'loaded' : undefined}
        onLoad={() => setLoaded(true)}
      />
    </div>
  );
}

function Screenshots({
  frames,
  link,
  exported,
  label = 'Screenshot',
  onExplainFrame,
}: {
  frames: Screenshot[];
  link: Link;
  exported: boolean;
  label?: string;
  onExplainFrame?: (start: number) => Promise<string> | unknown;
}) {
  const [expanded, setExpanded] = useState<number | null>(() => frames[0]?.start ?? null);
  const [userClosed, setUserClosed] = useState(false);
  const [explainingAt, setExplainingAt] = useState<number | null>(null);
  useEffect(() => {
    if (!frames.length || userClosed) return;
    if (expanded === null || !frames.some(frame => frame.start === expanded)) {
      setExpanded(frames[0].start);
    }
  }, [frames, expanded, userClosed]);

  if (!frames.length) return null;
  if (exported) {
    return frames.map(frame => (
      <Disclosure key={frame.start} className="frame-preview" initiallyOpen>
        <summary>Screenshot at {timestamp(frame.start)}</summary>
        <figure className="frame">
          <FrameImage frame={frame} exported={exported} eager />
          <figcaption>
            <span>
              Jump to <TimeLink {...link} start={frame.start} />
            </span>
            {frame.explanation && (
              <p className="frame-explanation">
                <FormattedText text={frame.explanation} />
              </p>
            )}
          </figcaption>
        </figure>
      </Disclosure>
    ));
  }
  const activeFrame = frames.find(frame => frame.start === expanded) ?? null;
  const heading = frames.length === 1 ? label : `${label}s (${frames.length})`;

  async function handleExplain(frame: Screenshot) {
    if (!onExplainFrame || explainingAt !== null) return;
    setExplainingAt(frame.start);
    try {
      await onExplainFrame(frame.start);
    } finally {
      setExplainingAt(null);
    }
  }

  return (
    <Disclosure className="frame-strip" initiallyOpen>
      <summary>
        <span>{heading}</span>
        <span className="frame-strip-times">
          {frames
            .slice(0, 3)
            .map(frame => timestamp(frame.start))
            .join(', ')}
          {frames.length > 3 ? ` +${frames.length - 3}` : ''}
        </span>
      </summary>
      <div className="frame-strip-body">
        {activeFrame && (
          <figure className="frame frame-expanded">
            <FrameImage frame={activeFrame} exported={false} eager />
            <figcaption>
              <span>
                Captured at <TimeLink {...link} start={activeFrame.start} />
              </span>
              {onExplainFrame && (
                <button
                  type="button"
                  className="frame-explain-btn"
                  disabled={explainingAt === activeFrame.start}
                  onClick={() => void handleExplain(activeFrame)}
                >
                  {explainingAt === activeFrame.start
                    ? 'Reading slide…'
                    : activeFrame.explanation
                      ? 'Re-explain slide'
                      : 'Explain slide'}
                </button>
              )}
              {frames.length > 1 && (
                <button
                  type="button"
                  className="frame-close-btn"
                  onClick={() => {
                    setUserClosed(true);
                    setExpanded(null);
                  }}
                >
                  Hide preview
                </button>
              )}
            </figcaption>
            {activeFrame.explanation && (
              <p className="frame-explanation">
                <FormattedText text={activeFrame.explanation} />
              </p>
            )}
          </figure>
        )}
        {frames.length > 1 && (
          <div className="frame-thumb-grid">
            {frames.map(frame => (
              <div key={frame.start} className={expanded === frame.start ? 'frame-thumb is-active' : 'frame-thumb'}>
                <button
                  type="button"
                  className="frame-thumb-btn"
                  onClick={() => {
                    setUserClosed(false);
                    setExpanded(prev => (prev === frame.start ? null : frame.start));
                  }}
                  aria-label={'Preview screenshot at ' + timestamp(frame.start)}
                >
                  <FrameImage frame={frame} exported={false} eager />
                </button>
                <div className="frame-thumb-meta">
                  <TimeLink {...link} start={frame.start} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Disclosure>
  );
}

function Evidence({topics, link}: {topics: NoteTopic[]; link: Link}) {
  const cited = topics.flatMap(topic => [
    topic.caption,
    ...topic.points.map(point => point.evidence),
    ...(topic.diagram?.steps.map(step => step.evidence) ?? []),
  ]);
  const passages = [...new Set(cited)].sort((a, b) => a.start - b.start);
  return (
    <Disclosure className="evidence source-proof">
      <summary
        className="source-proof-summary"
        title="Every timestamp is verified against original video captions — click to view source"
      >
        <span className="source-proof-badge" aria-hidden="true">
          ✓
        </span>
        <span className="source-proof-label">View source</span>
        <span className="source-proof-count">
          {passages.length} verified {passages.length === 1 ? 'caption' : 'captions'}
        </span>
      </summary>
      <p className="source-proof-note">
        Verified from exact video captions — click any timestamp to jump to that moment:
      </p>
      <ul className="captions">
        {passages.map((row, index) => (
          <li key={index}>
            <CaptionLink {...link} row={row} /> <span>{row.text}</span>
          </li>
        ))}
      </ul>
    </Disclosure>
  );
}

export const NoteSection = memo(
  function NoteSection({
    entry,
    videoId,
    onJump,
    exported = false,
    print = false,
    initialNew = false,
    onRateTopic,
    onSaveUserNote,
    onDeleteUserNote,
    onRegenerate,
    onRewriteSection,
    onTranslateSection,
    onUndo,
    onDeleteSection,
    onExplainFrame,
    onTransformNote,
  }: SectionProps) {
    const {
      id: sectionId,
      start,
      end,
      rows,
      state,
      topics,
      frames,
      current,
      language,
      edits,
      canUndo,
      regenerating,
      regenError,
    } = entry;
    const [isNew, setIsNew] = useState(() => Boolean(initialNew && !exported && state === 'ready' && topics?.length));
    const [regenOpen, setRegenOpen] = useState(false);
    const [customHint, setCustomHint] = useState('');
    const previousReady = useRef(state === 'ready' && Boolean(topics?.length));
    useEffect(() => {
      const readyNow = state === 'ready' && Boolean(topics?.length);
      if (!exported && !previousReady.current && readyNow) setIsNew(true);
      previousReady.current = readyNow;
    }, [exported, state, topics]);
    const link = {videoId, onJump};
    const label = regenerating
      ? 'Regenerating…'
      : state === 'pending'
        ? topics?.length
          ? 'Updating…'
          : 'Writing notes…'
        : current && state === 'waiting' && !exported
          ? 'Live captions…'
          : state === 'captions'
            ? 'Caption highlights'
            : current && !exported
              ? 'Playing now'
              : '';
    const liveTail = current && !exported && !topics?.length && rows.length > 0 ? rows.slice(-2) : [];
    const classNames = ['note-section'];
    if (current && !exported) classNames.push('current');
    if (isNew) classNames.push('is-new');
    const userLines = edits?.userLines ?? [];
    const ratings = edits?.ratings ?? {};
    const maxTopic = (topics?.length ?? 0) - 1;
    const trailingUserLines = userLines.filter(
      line => (line.afterTopic ?? -1) < 0 || (line.afterTopic ?? -1) > maxTopic,
    );
    const topicFrameBuckets = assignFramesToTopics(topics, frames);
    const sectionLevelFrames = !exported && topics?.length ? [] : frames;

    function triggerRegen(hint: string) {
      setRegenOpen(false);
      setCustomHint('');
      onRegenerate?.(sectionId, hint);
    }

    return (
      <article
        className={classNames.join(' ')}
        data-section-id={sectionId}
        data-script={getLanguage(language).script}
        lang={language === 'hindi' ? 'hi' : 'en'}
        onAnimationEnd={event => {
          if (event.target === event.currentTarget && event.animationName === 'note-flash') setIsNew(false);
        }}
      >
        <div className="section-time">
          <TimeLink {...link} start={start} />
          {Math.floor(end) !== Math.floor(start) && <span>– {timestamp(end)}</span>}
          {!exported && isNew && <span className="section-new-pill">New</span>}
          {!exported && edits?.locked && (
            <span className="section-lock-pill" title="Protected from auto-overwrite">
              Locked
            </span>
          )}
          {label && (
            <span className="section-label" data-pending={state === 'pending' || regenerating || undefined}>
              {label}
            </span>
          )}
          {!exported && onDeleteSection && (
            <button
              type="button"
              className="section-delete-btn"
              onClick={() => void onDeleteSection(sectionId)}
              title="Delete this note"
              aria-label="Delete this note"
            >
              × Delete
            </button>
          )}
        </div>
        {(state === 'pending' || (current && state === 'waiting' && !exported)) && !topics?.length && (
          <div className="note-live-wait">
            {liveTail.length > 0 && (
              <div className="live-caption-preview">
                {liveTail.map((row, index) => (
                  <p key={index}>
                    <TimeLink {...link} start={row.start} /> {row.text}
                  </p>
                ))}
              </div>
            )}
            <div className="note-skeleton" aria-hidden="true">
              <span className="skeleton skeleton-title" />
              <span className="skeleton skeleton-line" />
              <span className="skeleton skeleton-line short" />
            </div>
          </div>
        )}
        {!!topics?.length &&
          topics.map((topic, index) => (
            <Topic
              key={index}
              topic={topic}
              topicIndex={index}
              sectionId={sectionId}
              language={language}
              link={link}
              print={print}
              exported={exported}
              ratingEntry={ratings[String(index)]}
              userLines={userLines.filter(line => line.afterTopic === index)}
              topicFrames={!exported ? (topicFrameBuckets[index] ?? []) : []}
              onRateTopic={onRateTopic}
              onSaveUserNote={onSaveUserNote}
              onDeleteUserNote={onDeleteUserNote}
              onExplainFrame={onExplainFrame}
              onTransformNote={onTransformNote}
            />
          ))}
        {trailingUserLines.map(line => (
          <UserNoteCard
            key={line.id}
            line={line}
            sectionId={sectionId}
            exported={exported}
            onSaveUserNote={onSaveUserNote}
            onDeleteUserNote={onDeleteUserNote}
            onTransformNote={onTransformNote}
          />
        ))}
        {state === 'captions' && rows.length > 0 && (
          <div className="caption-copy">
            {captionPassages(rows).map((passage, index) => (
              <p key={index}>
                {passage.text} {index > 0 && <CaptionLink {...link} row={passage} />}
              </p>
            ))}
          </div>
        )}
        {!exported && state === 'ready' && (onRegenerate || canUndo) && (
          <div className="section-edit-wrap">
            <div className="section-edit-bar">
              {onRegenerate && (
                <button type="button" onClick={() => setRegenOpen(value => !value)} disabled={regenerating}>
                  {regenerating ? 'Regenerating…' : 'Regenerate'}
                </button>
              )}
              {canUndo && onUndo && (
                <button type="button" onClick={() => void onUndo(sectionId)} disabled={regenerating}>
                  Undo
                </button>
              )}
            </div>
            {regenError && (
              <p className="section-regen-error" role="status">
                {regenError}
              </p>
            )}
            {regenOpen && onRegenerate && (
              <div className="regen-hints">
                <div className="regen-hint-pills">
                  {REGEN_HINTS.map(item => (
                    <button key={item.label} type="button" onClick={() => triggerRegen(item.hint)}>
                      {item.label}
                    </button>
                  ))}
                  {onRewriteSection &&
                    REWRITE_STYLES.map(item => (
                      <button
                        key={'rw-' + item.style}
                        type="button"
                        onClick={() => {
                          setRegenOpen(false);
                          void onRewriteSection(sectionId, item.style);
                        }}
                      >
                        Rewrite: {item.label}
                      </button>
                    ))}
                  {onTranslateSection &&
                    TRANSLATION_TARGETS.slice(0, 4).map(item => (
                      <button
                        key={'tr-' + item.code}
                        type="button"
                        onClick={() => {
                          setRegenOpen(false);
                          void onTranslateSection(sectionId, item.code);
                        }}
                      >
                        Translate: {item.code.toUpperCase()}
                      </button>
                    ))}
                </div>
                <form
                  className="regen-custom-form"
                  onSubmit={event => {
                    event.preventDefault();
                    triggerRegen(customHint);
                  }}
                >
                  <input
                    type="text"
                    value={customHint}
                    onChange={event => setCustomHint(event.currentTarget.value)}
                    placeholder="Custom hint (optional)…"
                  />
                  <button type="submit" className="primary">
                    Run
                  </button>
                </form>
              </div>
            )}
          </div>
        )}
        {!exported &&
          !topics?.length &&
          state !== 'pending' &&
          !(current && state === 'waiting') &&
          state !== 'captions' &&
          onRegenerate &&
          (rows.length > 0 || frames.length > 0) && (
            <div className="section-edit-wrap">
              <div className="section-edit-bar">
                <button type="button" onClick={() => onRegenerate(sectionId, '')} disabled={regenerating}>
                  {regenerating ? 'Generating…' : '✨ Generate notes'}
                </button>
              </div>
              {regenError && (
                <p className="section-regen-error" role="status">
                  {regenError}
                </p>
              )}
            </div>
          )}
        {!!topics?.length && <Evidence topics={topics} link={link} />}
        <Screenshots frames={sectionLevelFrames} link={link} exported={exported} onExplainFrame={onExplainFrame} />
      </article>
    );
  },
  (previous, next) => {
    const a = previous.entry;
    const b = next.entry;
    return (
      previous.videoId === next.videoId &&
      previous.onJump === next.onJump &&
      previous.exported === next.exported &&
      previous.print === next.print &&
      previous.onRegenerate === next.onRegenerate &&
      previous.onRewriteSection === next.onRewriteSection &&
      previous.onTranslateSection === next.onTranslateSection &&
      previous.onDeleteSection === next.onDeleteSection &&
      previous.onExplainFrame === next.onExplainFrame &&
      previous.onTransformNote === next.onTransformNote &&
      a.signature === b.signature &&
      a.start === b.start &&
      a.end === b.end &&
      a.state === b.state &&
      a.current === b.current &&
      a.language === b.language &&
      a.topics === b.topics &&
      a.edits === b.edits &&
      a.canUndo === b.canUndo &&
      a.regenerating === b.regenerating &&
      a.regenError === b.regenError &&
      a.frames.length === b.frames.length &&
      a.frames.every((frame, index) => frame === b.frames[index])
    );
  },
);

export function VisualNotes({
  lecture,
  entries,
  print = false,
}: {
  lecture: Lecture;
  entries: readonly Section[];
  print?: boolean;
}) {
  return (
    <main>
      <h1>{lecture.title}</h1>
      {[...chapterGroups(entries)].map(group => {
        const notices = group.entries.map(entry => (
          <NoteSection key={entry.id} entry={entry} videoId={lecture.id} exported print={print} />
        ));
        return group.chapter ? (
          <section className="export-chapter" key={group.chapter.start}>
            <h2>
              {group.chapter.title} <TimeLink videoId={lecture.id} start={group.chapter.start} />
            </h2>
            {notices}
          </section>
        ) : (
          <div key="before-chapters">{notices}</div>
        );
      })}
    </main>
  );
}
