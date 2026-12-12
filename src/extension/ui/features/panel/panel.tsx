import {accountOrigin, hasProductAccess} from '../../../backend/platform/cloud/workspace.ts';
import {SignInButton, WorkspaceAccount, WorkspaceGate, useWorkspaceAccess} from '../../common/workspace-access.tsx';
import {ThemeGallery} from '../../common/theme-gallery.tsx';
import {HeroHeadline, HeroTicker} from './panel-hero.tsx';
import {ThemeCycleButton} from '../../common/theme-cycle-button.tsx';
import {useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore} from 'react';
import {createRoot} from 'react-dom/client';
import {LANGUAGES, LANGUAGE_IDS, getLanguage, isSupportedLanguage} from '../../../backend/domain/languages.ts';
import {chapterAt, timestamp} from '../../../backend/domain/transcript.ts';
import {NoteSection} from '../notes/notes.tsx';
import {TimeLink} from '../notes/note-content.tsx';
import {findPlaybackNote} from '../../../backend/domain/playback-notes.ts';
import {isManualNoteScroll, playbackScrollDelta} from '../../../backend/platform/note-scroll.ts';
import {SAMPLE_CHAPTERS, SAMPLE_LECTURE, buildSampleEntries} from '../notes/sample-lecture.ts';
import {FONT_SIZES, LINE_HEIGHTS, THEME_OPTIONS, isReducedMotion, useReadingComfort} from '../../common/theme.ts';
import {useThemeFx} from '../../common/fx/use-theme-fx.ts';
import {celebrateMilestone, useThemeMoments} from '../../common/fx/moments.ts';
import {MilestoneTracker} from '../../common/fx/milestones.ts';
import {XpBadge} from '../../common/xp-badge.tsx';
import {recordStudy} from '../../common/fx/xp-store.ts';
import {BrandMark} from '../../common/brand-icon.tsx';
import {
  clearAllNotes,
  connect,
  deleteSection,
  deleteUserNote,
  disconnect,
  enableBuiltInAi,
  explainFrame,
  exportNotes,
  formatSelfCheckReport,
  getExportRequest,
  getSnapshot,
  jumpTo,
  openLocalVideo,
  openStudy,
  rateTopic,
  regenerateSection,
  resumeNotes,
  retryNotes,
  rewriteSectionNotes,
  runSelfCheck,
  saveUserNote,
  selectChapter,
  selectLanguage,
  selectScope,
  setAutoFrames,
  startPanel,
  subscribe,
  switchAiMode,
  takeFrame,
  transformUserNote,
  translateSectionNotes,
  undoRegenerate,
  update,
} from './panel-store.ts';
import type {
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  RefObject,
  SyntheticEvent,
} from 'react';
import type {Language} from '../../../backend/domain/languages.ts';
import type {NoteEdits} from '../../../backend/domain/lecture.ts';
import type {ExportOptions, ExportRequest} from '../exports/note-export.ts';
import type {PanelView} from './panel-store.ts';

type DetailsRef = RefObject<HTMLDetailsElement | null>;
type ExportFormat = ExportRequest['format'];

function Settings({
  view,
  details,
  onOpenSelfCheck,
  comfort,
}: {
  view: PanelView;
  details: DetailsRef;
  onOpenSelfCheck: () => void;
  comfort: ReturnType<typeof useReadingComfort>;
}) {
  const setup = useRef<HTMLDetailsElement>(null);
  const {prefs, setThemeMode, setAutoMethod, stepFontSize, setLineSpacing, setReduceMotion, resetReading} = comfort;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const value = new FormData(form).get('key');
    if (typeof value !== 'string') return;
    if (!(await connect(value))) return;
    form.reset();
    if (setup.current) setup.current.open = false;
    if (details.current) details.current.open = false;
  }
  const engineLabel =
    view.aiEngine === 'gemini'
      ? 'Gemini Cloud'
      : view.aiEngine === 'chrome'
        ? view.chromeAiReady
          ? 'Built-in AI'
          : 'Built-in (Setup)'
        : 'Off';
  const caps = view.chromeAiCapabilities;
  return (
    <details id="settings" className="popover" ref={details}>
      <summary className="icon-button" aria-label="Note settings" title="Note settings">
        <span className="more-icon" aria-hidden="true" />
      </summary>
      <div className="popover-body settings-body">
        {accountOrigin && (
          <details className="setup reading-settings">
            <summary>NoteStream account</summary>
            <WorkspaceAccount />
          </details>
        )}
        {/* Appearance lives here, not in the header, so the 420px side panel header stays uncluttered. */}
        <div className="settings-appearance" role="group" aria-label="Appearance">
          <ThemeGallery comfort={comfort} />
          <ThemeCycleButton comfort={comfort} id="theme-toggle" />
        </div>
        <details id="ai-engine-section" className="setup reading-settings">
          <summary>
            <span>AI Engine</span>
            <span id="ai-engine-badge" className="connection" data-connected={view.aiReady || undefined}>
              {engineLabel}
            </span>
          </summary>
          <div className="reading-controls">
            <div className="reading-group">
              <div className="reading-label-row">
                <strong id="ai-mode-label">Mode</strong>
                <small>Switch between Chrome Built-in AI (no API key) and Gemini Cloud.</small>
              </div>
              <div className="reading-segmented" role="group" aria-labelledby="ai-mode-label">
                <button
                  id="ai-mode-auto"
                  type="button"
                  aria-pressed={view.aiMode === 'auto'}
                  onClick={() => void switchAiMode('auto')}
                >
                  Auto
                </button>
                <button
                  id="ai-mode-chrome"
                  type="button"
                  aria-pressed={view.aiMode === 'chrome'}
                  onClick={() => void switchAiMode('chrome')}
                >
                  Built-in AI
                </button>
                <button
                  id="ai-mode-gemini"
                  type="button"
                  aria-pressed={view.aiMode === 'gemini'}
                  onClick={() => void switchAiMode('gemini')}
                >
                  Gemini Key
                </button>
              </div>
            </div>
            {(view.chromeAiNeedsDownload || view.aiDownloadProgress) && (
              <div className="reading-group">
                <button
                  id="enable-chrome-ai"
                  type="button"
                  className="primary"
                  disabled={Boolean(view.aiDownloadProgress)}
                  onClick={() => void enableBuiltInAi()}
                >
                  {view.aiDownloadProgress
                    ? `${view.aiDownloadProgress.label} (${view.aiDownloadProgress.percent}%)`
                    : 'Enable Chrome Built-in AI'}
                </button>
              </div>
            )}
            <div className="reading-group">
              <div className="reading-label-row">
                <strong>On-device Chrome APIs</strong>
                <small>
                  Prompt: {caps.languageModel} · Summarizer: {caps.summarizer} · Writer: {caps.writer} · Rewriter:{' '}
                  {caps.rewriter} · Proofreader: {caps.proofreader} · Translator:{' '}
                  {caps.translator ? 'available' : 'unavailable'} · Vision: {caps.languageModelVision}
                </small>
              </div>
            </div>
            {view.aiEngine === 'chrome' && view.language !== 'english' && (
              <p className="player-hint">
                Chrome Built-in AI works best in English; connect a Gemini key for richer Hinglish/Hindi notes.
              </p>
            )}
          </div>
        </details>

        <details id="setup" className="setup" ref={setup}>
          <summary>
            <span>Gemini</span>
            <span id="setup-title" className="connection" data-connected={view.connected || undefined}>
              {view.connected ? 'Connected' : 'Connect'}
            </span>
          </summary>
          <form id="ai-form" hidden={view.connected} onSubmit={submit}>
            <label htmlFor="api-key">Gemini API key</label>
            <input
              id="api-key"
              name="key"
              type="password"
              required
              autoComplete="off"
              spellCheck={false}
              placeholder="Paste your API key"
            />
            <div className="actions">
              <button type="submit" className="primary" id="connect" disabled={view.connecting}>
                {view.connecting ? 'Connecting…' : 'Connect'}
              </button>
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">
                Get an API key ↗
              </a>
            </div>
          </form>
          <div id="ai-connected" hidden={!view.connected}>
            <button id="disconnect" type="button" onClick={disconnect}>
              Disconnect Gemini
            </button>
          </div>
        </details>

        <details id="reading-section" className="setup reading-settings">
          <summary>
            <span>Reading</span>
            <span className="connection">
              {prefs.theme === 'auto' ? 'Auto' : prefs.theme[0].toUpperCase() + prefs.theme.slice(1)} · {prefs.fontSize}
              px
            </span>
          </summary>
          <div className="reading-controls">
            <div className="reading-group">
              <div className="reading-label-row">
                <strong id="reading-theme-label">Theme</strong>
                <small>Paper, sepia, dark gray, ember, or automatic.</small>
              </div>
              <div className="reading-segmented" role="group" aria-labelledby="reading-theme-label">
                {THEME_OPTIONS.map(mode => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={prefs.theme === mode}
                    onClick={() => setThemeMode(mode)}
                  >
                    {mode[0].toUpperCase() + mode.slice(1)}
                  </button>
                ))}
              </div>
            </div>

            {prefs.theme === 'auto' && (
              <div className="reading-group">
                <div className="reading-label-row">
                  <strong id="reading-auto-label">Auto schedule</strong>
                  <small>Switch automatically by clock (7–17 Light, 17–20 Sepia) or Chrome system mode.</small>
                </div>
                <div className="reading-segmented" role="group" aria-labelledby="reading-auto-label">
                  <button
                    type="button"
                    aria-pressed={prefs.autoMethod === 'time'}
                    onClick={() => setAutoMethod('time')}
                  >
                    Time of day
                  </button>
                  <button
                    type="button"
                    aria-pressed={prefs.autoMethod === 'system'}
                    onClick={() => setAutoMethod('system')}
                  >
                    System
                  </button>
                </div>
              </div>
            )}

            <div className="reading-group">
              <div className="reading-label-row">
                <strong id="reading-size-label">Text size</strong>
                <small>Applies to notes, quizzes, Ask, and flashcards.</small>
              </div>
              <div className="reading-stepper" role="group" aria-labelledby="reading-size-label">
                <button
                  id="font-decrease"
                  type="button"
                  aria-label="Decrease text size"
                  disabled={prefs.fontSize <= FONT_SIZES[0]}
                  onClick={() => stepFontSize(-1)}
                >
                  A−
                </button>
                <span className="reading-value">{prefs.fontSize} px</span>
                <button
                  id="font-increase"
                  type="button"
                  aria-label="Increase text size"
                  disabled={prefs.fontSize >= (FONT_SIZES.at(-1) ?? prefs.fontSize)}
                  onClick={() => stepFontSize(1)}
                >
                  A+
                </button>
              </div>
            </div>

            <div className="reading-group">
              <div className="reading-label-row">
                <strong id="reading-spacing-label">Line spacing</strong>
                <small>Extra breathing room while reading (Indic stays at least 1.7).</small>
              </div>
              <div className="reading-segmented" role="group" aria-labelledby="reading-spacing-label">
                {LINE_HEIGHTS.map(spacing => (
                  <button
                    key={spacing}
                    type="button"
                    aria-pressed={prefs.lineHeight === spacing}
                    onClick={() => setLineSpacing(spacing)}
                  >
                    {spacing}
                  </button>
                ))}
              </div>
            </div>

            <div className="reading-group">
              <label className="reading-check">
                <input
                  id="reduce-motion-toggle"
                  type="checkbox"
                  checked={prefs.reduceMotion}
                  onChange={event => setReduceMotion(event.currentTarget.checked)}
                />
                <span>
                  <strong>Reduce motion</strong>
                  <small>Turn off transitions, shimmer, and smooth scrolling.</small>
                </span>
              </label>
            </div>

            <button id="reading-reset" type="button" className="reading-reset-btn" onClick={resetReading}>
              Reset to defaults
            </button>
          </div>
        </details>

        <div id="range-setting" className="setting-row" hidden={!view.sessionId || !view.fullTranscript}>
          <label htmlFor="scope">Notes range</label>
          <select
            id="scope"
            value={view.scope}
            onChange={event => selectScope(event.currentTarget.value === 'all' ? 'all' : 'follow')}
          >
            <option value="follow">Up to playback</option>
            <option value="all" disabled={!view.fullTranscript}>
              Full lecture
            </option>
          </select>
        </div>
        <div className="screenshot-settings" hidden={!view.sessionId}>
          {hasProductAccess('screenshots') && (
            <label className="check">
              <input
                id="auto-frames"
                type="checkbox"
                checked={view.autoFrames}
                onChange={event => setAutoFrames(event.currentTarget.checked)}
              />{' '}
              Auto screenshots
            </label>
          )}
        </div>
        <div className="setting-row setting-actions">
          <button
            id="open-self-check"
            type="button"
            hidden={view.udemy || view.local || view.web}
            onClick={() => {
              if (details.current) details.current.open = false;
              onOpenSelfCheck();
            }}
          >
            Self-check
          </button>
        </div>
      </div>
    </details>
  );
}

const STATUS_BADGES = {
  ok: {icon: '✓', text: 'OK'},
  warn: {icon: '⚠', text: 'Warning'},
  fail: {icon: '✕', text: 'Failed'},
  na: {icon: '—', text: 'Not applicable'},
};

function SelfCheckDialog({
  open,
  report,
  busy,
  onRun,
  onClose,
}: {
  open: boolean;
  report: PanelView['selfCheck'];
  busy: boolean;
  onRun: () => Promise<unknown>;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [includeVideoId, setIncludeVideoId] = useState(false);
  if (!open) return null;
  const overallLabel =
    report?.overall === 'ok'
      ? 'All checks passed'
      : report?.overall === 'warn'
        ? 'Partial / warnings'
        : report?.overall === 'fail'
          ? 'Issue detected'
          : 'Ready to check';

  async function copyReport() {
    if (!report) return;
    try {
      const text = formatSelfCheckReport(report, {includeVideoId});
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures.
    }
  }

  return (
    <section id="self-check-panel" className="self-check-card" aria-label="Extension Self-check">
      <div className="self-check-head">
        <div>
          <span className="self-check-kicker">Self-check</span>
          <h3>{busy ? 'Running read-only checks…' : overallLabel}</h3>
        </div>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
      {!!report?.items.length && (
        <ul className="self-check-list">
          {report.items.map(item => {
            const badge = STATUS_BADGES[item.status] ?? STATUS_BADGES.na;
            return (
              <li key={item.id} className="self-check-item" data-status={item.status}>
                <div className="self-check-item-top">
                  <span className="self-check-icon" aria-hidden="true">
                    {badge.icon}
                  </span>
                  <strong>{item.label}</strong>
                  <span className="self-check-pill" data-status={item.status}>
                    <span aria-hidden="true">{badge.icon}</span> {badge.text}
                  </span>
                </div>
                <p>{item.message}</p>
                {item.nextStep && <p className="self-check-next">{item.nextStep}</p>}
                {item.technical && (
                  <details className="self-check-details">
                    <summary>Details</summary>
                    <code>
                      {item.errorCode ? `[${item.errorCode}] ` : ''}
                      {item.technical}
                    </code>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="self-check-footer">
        <label className="check">
          <input
            id="self-check-include-vid"
            type="checkbox"
            checked={includeVideoId}
            onChange={event => setIncludeVideoId(event.currentTarget.checked)}
          />
          <span>Include video ID in copied report</span>
        </label>
        <div className="self-check-actions">
          <button id="self-check-rerun" type="button" className="primary" onClick={() => void onRun()} disabled={busy}>
            {busy ? 'Checking…' : 'Re-run'}
          </button>
          {report && (
            <button id="self-check-copy" type="button" onClick={copyReport}>
              {copied ? 'Copied!' : 'Copy report'}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

function GeminiOnboarding({
  view,
  expanded,
  onToggle,
  onOpenSample,
  keyInputRef,
}: {
  view: PanelView;
  expanded: boolean;
  onToggle: (value: boolean) => void;
  onOpenSample: () => void;
  keyInputRef: RefObject<HTMLInputElement | null>;
}) {
  const [apiKey, setApiKey] = useState('');
  async function handleConnect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!apiKey.trim()) return;
    if (await connect(apiKey)) setApiKey('');
  }
  if (view.connected) return null;
  if (!expanded) return null;
  return (
    <section className="onboard-card" aria-labelledby="gemini-setup-title">
      <div className="onboard-head">
        <h3 id="gemini-setup-title">Connect Gemini</h3>
        <button type="button" className="onboard-close" onClick={() => onToggle(false)}>
          Hide
        </button>
      </div>
      <form className="onboard-form" onSubmit={handleConnect}>
        <label htmlFor="onboard-api-key">Gemini API key</label>
        <div className="onboard-form-row">
          <input
            ref={keyInputRef}
            id="onboard-api-key"
            type="password"
            value={apiKey}
            onChange={event => setApiKey(event.currentTarget.value)}
            placeholder="Paste your API key"
            aria-describedby="gemini-permission-help"
            required
            autoComplete="off"
            spellCheck={false}
          />
          <button type="submit" className="primary" disabled={view.connecting || !apiKey.trim()}>
            {view.connecting ? 'Connecting…' : 'Connect'}
          </button>
        </div>
        <p id="gemini-permission-help">If Chrome asks for permission, allow access to the Gemini API.</p>
      </form>
      <details className="onboard-key-help">
        <summary>How to get an API key</summary>
        <div className="onboard-key-steps">
          <a
            className="onboard-link-btn"
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noopener noreferrer"
          >
            Open Google AI Studio <span aria-hidden="true">↗</span>
          </a>
          <ol>
            <li>Sign in with your Google account.</li>
            <li>
              Copy an existing key, or choose <strong>Create API key</strong> and follow the prompts.
            </li>
            <li>
              Return to NoteStream, paste the key, and select <strong>Connect</strong>.
            </li>
          </ol>
        </div>
      </details>
      <div className="onboard-foot">
        <button type="button" onClick={onOpenSample}>
          Try Sample Lecture
        </button>
      </div>
    </section>
  );
}

function SampleNotesView({onClose, onSetup}: {onClose: () => void; onSetup: () => void}) {
  const [language, setLanguage] = useState<Language>('hinglish');
  const [selectedChapter, setSelectedChapter] = useState<number>();
  const [sampleEdits, setSampleEdits] = useState(() => new Map<number, Required<NoteEdits>>());
  const activeChapter = SAMPLE_CHAPTERS.find(ch => ch.start === selectedChapter) ?? SAMPLE_CHAPTERS[0];
  const entries = buildSampleEntries(language, selectedChapter, sampleEdits);

  function rateSampleTopic(sectionId: number, topicIndex: number, rating: 'good' | 'bad', reason = '') {
    setSampleEdits(prev => {
      const next = new Map(prev);
      const current = next.get(sectionId) ?? {userLines: [], ratings: {}, locked: false};
      const keyName = String(topicIndex);
      const prevRate = current.ratings[keyName];
      const ratings = {...current.ratings};
      if (prevRate?.rating === rating && (rating !== 'bad' || (prevRate.reason || '') === reason)) {
        delete ratings[keyName];
      } else {
        ratings[keyName] = rating === 'bad' && reason ? {rating, reason} : {rating};
      }
      next.set(sectionId, {...current, ratings});
      return next;
    });
  }

  function saveSampleNote(sectionId: number, afterTopic: number, text: string, noteId = '') {
    const clean = text.trim();
    if (!clean) return;
    setSampleEdits(prev => {
      const next = new Map(prev);
      const current = next.get(sectionId) ?? {userLines: [], ratings: {}, locked: false};
      const userLines = noteId
        ? current.userLines.map(line => (line.id === noteId ? {...line, text: clean} : line))
        : [...current.userLines, {id: crypto.randomUUID(), text: clean, afterTopic, createdAt: Date.now()}];
      next.set(sectionId, {...current, userLines});
      return next;
    });
  }

  function deleteSampleNote(sectionId: number, noteId: string) {
    setSampleEdits(prev => {
      const next = new Map(prev);
      const current = next.get(sectionId);
      if (!current) return prev;
      next.set(sectionId, {...current, userLines: current.userLines.filter(line => line.id !== noteId)});
      return next;
    });
  }

  return (
    <section className="sample-workspace" aria-label="Sample lecture notes preview">
      <div className="sample-banner">
        <div className="sample-banner-copy">
          <span className="sample-pill">Sample Lecture · No API key needed</span>
          <h3>{SAMPLE_LECTURE.title}</h3>
          <p>Preview AI notes, diagrams, code snippets, and English/Hinglish switching right away.</p>
        </div>
        <div className="sample-banner-actions">
          <button type="button" className="primary" onClick={onSetup}>
            Connect Gemini
          </button>
          <button type="button" onClick={onClose}>
            Close sample
          </button>
        </div>
      </div>
      <div className="controls-strip">
        <div className="language-picker-wrap">
          <select
            aria-label="Sample notes language"
            value={language}
            onChange={event => {
              const next = event.currentTarget.value;
              if (isSupportedLanguage(next)) setLanguage(next);
            }}
          >
            {LANGUAGE_IDS.map(id => (
              <option key={id} value={id}>
                {LANGUAGES[id].label}
              </option>
            ))}
          </select>
        </div>
        <div className="sample-chapter-pills">
          <button
            type="button"
            className={selectedChapter === undefined ? 'is-active' : undefined}
            onClick={() => setSelectedChapter(undefined)}
          >
            All ({SAMPLE_CHAPTERS.length})
          </button>
          {SAMPLE_CHAPTERS.map(ch => (
            <button
              key={ch.start}
              type="button"
              className={selectedChapter === ch.start ? 'is-active' : undefined}
              onClick={() => setSelectedChapter(ch.start)}
            >
              {ch.title}
            </button>
          ))}
        </div>
      </div>
      <div id="notes" data-script={getLanguage(language).script}>
        {entries.map(entry => (
          <NoteSection
            key={entry.id}
            entry={entry}
            videoId={SAMPLE_LECTURE.id}
            onRateTopic={rateSampleTopic}
            onSaveUserNote={saveSampleNote}
            onDeleteUserNote={deleteSampleNote}
          />
        ))}
      </div>
      <p className="sample-footnote">Currently browsing: {activeChapter.title}</p>
    </section>
  );
}

function LectureHeader({
  view,
  openGemini,
  onOpenSample,
  onOpenSelfCheck,
}: {
  view: PanelView;
  openGemini: (event?: ReactMouseEvent<HTMLElement>) => void;
  onOpenSample: () => void;
  onOpenSelfCheck: () => void;
}) {
  const {lecture, ready, sessionId, playbackError, requiresExtension} = view;
  const state = !sessionId
    ? 'idle'
    : lecture?.ad || !lecture || !ready
      ? 'waiting'
      : lecture.ended
        ? 'ended'
        : lecture.paused
          ? 'paused'
          : 'playing';
  const playback = lecture?.ad
    ? 'Ad break'
    : !lecture
      ? 'Loading'
      : lecture.ended
        ? 'Ended'
        : lecture.paused
          ? 'Paused'
          : ready
            ? 'Playing'
            : 'Waiting for CC';
  const compact = Boolean(sessionId && lecture && ready && view.aiReady && !playbackError);
  const status = requiresExtension
    ? 'Open any lecture video, then launch NoteStream from Chrome’s Extensions menu.'
    : playbackError ||
      (!sessionId
        ? 'Press play on any lecture and clean, timestamped notes write themselves. Have a recording instead? Bring it in and we’ll transcribe it.'
        : lecture && !ready && !lecture.ad
          ? view.udemy
            ? 'Turn on Udemy CC and play the lecture to collect captions.'
            : view.local
              ? 'Upload a .vtt / .srt transcript or click Transcribe in the local video player tab.'
              : view.web
                ? 'Turn on this video’s captions. NoteStream can only take notes when the page provides them.'
                : 'Turn on YouTube CC if captions are available.'
          : ready && !view.aiReady
            ? 'Live captions ready — connect a free Gemini key or enable Chrome Built-in AI for study notes.'
            : '');
  return (
    <section
      className={compact ? 'lecture is-compact' : !sessionId ? 'lecture is-idle' : 'lecture'}
      aria-label="Lecture playback"
    >
      <span className="lecture-art" aria-hidden="true" />
      {!sessionId && <span className="lecture-eyebrow">✦ Ready when you are</span>}
      <div className="lecture-top">
        <span id="playback-state" className="playback-state" data-state={state} role="status" hidden={!sessionId}>
          {playback}
        </span>
        {compact && lecture && (
          <div className="clock clock-inline">
            <span id="time">{timestamp(lecture.time)}</span>
            {lecture.duration > 0 && <span id="duration">/ {timestamp(lecture.duration)}</span>}
          </div>
        )}
      </div>
      {sessionId ? <h2 id="title">{lecture?.title || 'Loading lecture…'}</h2> : <HeroHeadline />}
      {!sessionId && !requiresExtension && <HeroTicker />}
      {lecture && (
        <div id="playback" className="playback">
          <progress
            id="progress"
            aria-label="Lecture playback position"
            max={lecture.duration || 1}
            value={lecture.time}
            hidden={!lecture.duration}
          />
          {!compact && (
            <div className="clock">
              <span id="time">{timestamp(lecture.time)}</span>
              <span id="duration">{lecture.duration ? timestamp(lecture.duration) : ''}</span>
            </div>
          )}
        </div>
      )}
      {status && (
        <p id="status" className="status" role="status">
          {status}
        </p>
      )}
      {!sessionId && !requiresExtension && (
        <div className="caption-actions">
          <button
            id="open-local-video-hero"
            type="button"
            className="hero-cta-primary"
            onClick={() => void openLocalVideo()}
          >
            Choose a video
          </button>
          <button type="button" onClick={onOpenSample}>
            See a sample
          </button>
          {!view.connected && (
            <button type="button" className="hero-cta-ghost" onClick={openGemini}>
              Connect Gemini →
            </button>
          )}
        </div>
      )}
      {sessionId && ready && !view.aiReady && (
        <div className="caption-actions">
          {view.chromeAiNeedsDownload && (
            <button
              id="hero-enable-chrome-ai"
              type="button"
              className="primary"
              onClick={() => void enableBuiltInAi()}
              disabled={Boolean(view.aiDownloadProgress)}
            >
              {view.aiDownloadProgress
                ? `Downloading AI (${view.aiDownloadProgress.percent}%)…`
                : 'Enable Chrome Built-in AI'}
            </button>
          )}
          <button type="button" onClick={openGemini}>
            Connect Gemini
          </button>
          <button type="button" onClick={onOpenSample}>
            See Sample Notes
          </button>
        </div>
      )}
      <div id="resume-action" className="caption-actions" hidden={!view.canResume}>
        <button id="resume" type="button" onClick={() => jumpTo(view.resumeAt, true)}>
          Resume at {timestamp(view.resumeAt)}
        </button>
      </div>
      <div
        id="load"
        className="caption-actions"
        hidden={(!lecture && !playbackError) || ready || lecture?.ad || view.local}
      >
        <button id="read" type="button" onClick={() => update(true)}>
          Retry captions
        </button>
      </div>
      {!view.udemy && !view.local && !view.web && (view.showSelfCheckHint || playbackError) && (
        <div className="caption-actions">
          <button id="self-check-auto-link" type="button" className="self-check-link-btn" onClick={onOpenSelfCheck}>
            Check what’s wrong
          </button>
        </div>
      )}
    </section>
  );
}

function LanguagePicker({
  language,
  counts,
  note,
}: {
  language: Language;
  counts: Record<Language, number>;
  note: string;
}) {
  if (LANGUAGE_IDS.length <= 2) {
    function navigate(event: ReactKeyboardEvent<HTMLDivElement>) {
      const [first, second] = LANGUAGE_IDS;
      const keys = {
        Home: first,
        End: second,
        ArrowLeft: language === first ? second : first,
        ArrowRight: language === first ? second : first,
      };
      if (!Object.hasOwn(keys, event.key)) return;
      event.preventDefault();
      const next = keys[event.key as keyof typeof keys];
      selectLanguage(next);
      event.currentTarget.querySelector<HTMLElement>('#' + next + '-tab')?.focus();
    }
    return (
      <div
        id="language-tabs"
        className="language-tabs"
        data-language={language}
        role="tablist"
        aria-label="Notes language"
        onKeyDown={navigate}
      >
        {LANGUAGE_IDS.map(id => (
          <button
            key={id}
            id={id + '-tab'}
            type="button"
            role="tab"
            aria-selected={id === language}
            aria-controls="language-panel"
            tabIndex={id === language ? 0 : -1}
            data-language={id}
            onClick={() => selectLanguage(id)}
          >
            {LANGUAGES[id].label}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="language-picker-wrap">
      <select
        id="language-select"
        aria-label="Notes language"
        title={note || 'Notes language'}
        value={language}
        onChange={event => selectLanguage(event.currentTarget.value)}
      >
        {LANGUAGE_IDS.map(id => {
          const count = counts?.[id] ?? 0;
          return (
            <option key={id} value={id}>
              {LANGUAGES[id].label}
              {count ? ` (${count})` : ''}
            </option>
          );
        })}
      </select>
    </div>
  );
}

function ChapterPicker({
  chapter,
  chapters,
  selectedChapter,
  lecture,
  videoId,
  detailsRef,
  onFollowPlayback,
}: Pick<PanelView, 'chapter' | 'chapters' | 'selectedChapter' | 'lecture' | 'videoId'> & {
  detailsRef?: DetailsRef;
  onFollowPlayback: () => void;
}) {
  const localDetails = useRef<HTMLDetailsElement>(null);
  const details = detailsRef ?? localDetails;
  const listing = useRef<HTMLOListElement>(null);
  const [open, setOpen] = useState(false);
  const [slider, setSlider] = useState({top: 0, height: 0, visible: false});
  const playing = lecture ? chapterAt(chapters, lecture.time) : undefined;
  function restoreFocus() {
    if (details.current) {
      details.current.open = false;
      details.current.querySelector('summary')?.focus();
    }
  }
  function browse(start: number) {
    selectChapter(start);
    restoreFocus();
  }
  useLayoutEffect(() => {
    const list = listing.current;
    if (!open || !list) return;
    const selected = list.querySelector<HTMLElement>('[data-selected]');
    if (!selected) {
      setSlider(prev => (prev.visible ? {...prev, visible: false} : prev));
      return;
    }
    setSlider({top: selected.offsetTop, height: selected.offsetHeight, visible: true});
  }, [open, chapter?.start, chapters.length]);
  function revealCurrent(event: SyntheticEvent<HTMLDetailsElement>) {
    const isOpen = event.currentTarget.open;
    setOpen(isOpen);
    const list = listing.current;
    if (!isOpen || !list) return;
    const selected = list.querySelector<HTMLElement>('[data-selected]');
    if (!selected) return;
    const view = list.getBoundingClientRect();
    const row = selected.getBoundingClientRect();
    if (row.top < view.top) list.scrollTop += row.top - view.top;
    else if (row.bottom > view.bottom) list.scrollTop += row.bottom - view.bottom;
  }
  if (!chapter) return null;
  return (
    <div id="chapter-picker" className="chapter-picker">
      <details id="chapter-index" className="popover chapter-popover" ref={details} onToggle={revealCurrent}>
        <summary className="chapter-trigger" title={chapter.title}>
          <span
            className="chapters-dot"
            data-following={selectedChapter === undefined || undefined}
            aria-hidden="true"
          />
          <span id="chapter-title" className="chapter-trigger-title">
            {chapter.title}
          </span>
          <span id="chapter-time" className="chapter-trigger-time">
            {timestamp(chapter.start)}
          </span>
        </summary>
        <div className="popover-body chapter-popover-body">
          <div className="chapter-popover-head">
            <span>Chapters ({chapters.length})</span>
            {selectedChapter !== undefined && (
              <button
                id="follow-chapter"
                className="follow-chapter"
                type="button"
                onClick={() => {
                  restoreFocus();
                  onFollowPlayback();
                }}
              >
                Follow playback
              </button>
            )}
          </div>
          <ol id="chapter-list" ref={listing} aria-label="Video chapters">
            {slider.visible && (
              <span
                className="chapter-slider"
                aria-hidden="true"
                style={{transform: 'translateY(' + slider.top + 'px)', height: slider.height + 'px'}}
              />
            )}
            {chapters.map(item => (
              <li
                key={item.start}
                data-selected={item.start === chapter.start ? '' : undefined}
                data-playing={playing && item.start === playing.start ? '' : undefined}
              >
                <button
                  className="chapter-select"
                  type="button"
                  aria-current={item.start === chapter.start ? 'true' : undefined}
                  onClick={() => browse(item.start)}
                >
                  {item.title}
                </button>
                {playing && item.start === playing.start && selectedChapter !== undefined && (
                  <span className="chapter-playing-pill">Playing</span>
                )}
                <TimeLink
                  videoId={videoId ?? ''}
                  start={item.start}
                  label={'Play ' + item.title + ' at ' + timestamp(item.start)}
                  onJump={start => {
                    restoreFocus();
                    return jumpTo(start, true);
                  }}
                />
              </li>
            ))}
          </ol>
        </div>
      </details>
    </div>
  );
}

const formats: Record<ExportFormat, string> = {
  pdf: 'PDF',
  html: 'HTML with visuals',
  md: 'Markdown',
  notion: 'Notion (ZIP + images)',
  anki: 'Anki (.tsv)',
};

function ExportMenu({
  details,
  canExport,
  onExport,
}: {
  details: DetailsRef;
  canExport: boolean;
  onExport: (format: ExportFormat) => void;
}) {
  useLayoutEffect(() => {
    if (!canExport && details.current) details.current.open = false;
  }, [canExport, details]);
  return (
    <details id="export-menu" className="popover export-menu" ref={details} hidden={!canExport}>
      <summary className="export-button">
        <span className="download-icon" aria-hidden="true" /> Export
      </summary>
      <div className="popover-body export-options">
        {(Object.entries(formats) as [ExportFormat, string][])
          .filter(([format]) => format !== 'notion' || hasProductAccess('export-packages'))
          .map(([format, label]) => (
            <button
              id={format === 'html' ? 'export' : 'export-' + format}
              key={format}
              type="button"
              disabled={!canExport}
              onClick={() => {
                if (details.current) details.current.open = false;
                onExport(format);
              }}
            >
              {label}
            </button>
          ))}
      </div>
    </details>
  );
}

function ExportDialog({
  request,
  onClose,
  exportMenu,
}: {
  request?: ExportRequest | null;
  onClose: () => void;
  exportMenu: DetailsRef;
}) {
  const details = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    const dialog = details.current;
    if (!dialog) return;
    if (request && !dialog.open) {
      form.current?.reset();
      dialog.showModal();
    } else if (!request && dialog.open) {
      dialog.close();
      if (!exportMenu.current?.hidden) exportMenu.current?.querySelector('summary')?.focus();
    }
  }, [request, exportMenu]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!request) return;
    const data = new FormData(event.currentTarget);
    const chapterOnly = data.get('export-scope') === 'chapter';
    const options: ExportOptions = {
      includeScreenshots: data.get('include-screenshots') === 'on',
      includeUserNotes: data.get('include-user-notes') === 'on',
      excludeBad: data.get('exclude-bad') === 'on',
      quizStyle: data.get('quiz-style') === 'cloze' ? 'cloze' : 'basic',
    };
    onClose();
    void exportNotes(request, chapterOnly, options);
  }
  return (
    <dialog
      id="export-dialog"
      className="export-dialog"
      ref={details}
      aria-labelledby="export-title"
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
    >
      <form id="export-form" ref={form} onSubmit={submit}>
        <h2 id="export-title">
          Export {request ? (request.format === 'html' ? 'HTML' : formats[request.format]) : 'notes'}
        </h2>
        <fieldset className="export-scope">
          <legend>Which notes do you want to export?</legend>
          <label>
            <input type="radio" name="export-scope" value="all" defaultChecked />
            <span>All lecture notes</span>
          </label>
          <label>
            <input
              type="radio"
              name="export-scope"
              value="chapter"
              id="export-current"
              disabled={!request?.current.length}
            />
            <span>
              Current chapter{' '}
              <small id="export-chapter-title">
                {request?.chapter
                  ? request.chapter.title + (request.current.length ? '' : ' · No notes yet')
                  : 'No chapters available'}
              </small>
            </span>
          </label>
        </fieldset>
        <fieldset className="export-scope export-filters">
          <legend>Include in export</legend>
          {request?.format !== 'anki' && (
            <label>
              <input type="checkbox" name="include-screenshots" defaultChecked />
              <span>Include screenshots</span>
            </label>
          )}
          <label>
            <input type="checkbox" name="include-user-notes" defaultChecked />
            <span>Include My notes</span>
          </label>
          <label>
            <input type="checkbox" name="exclude-bad" />
            <span>Exclude topics flagged as “Needs work”</span>
          </label>
        </fieldset>
        {request?.format === 'anki' && (
          <fieldset className="export-scope export-filters">
            <legend>Quiz card format</legend>
            <label>
              <input type="radio" name="quiz-style" value="basic" defaultChecked />
              <span>Basic (question + options → answer)</span>
            </label>
            <label>
              <input type="radio" name="quiz-style" value="cloze" />
              <span>Cloze (&#123;&#123;c1::answer&#125;&#125;)</span>
            </label>
          </fieldset>
        )}
        <div className="export-actions">
          <button type="button" id="export-cancel" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" id="export-confirm">
            Export
          </button>
        </div>
      </form>
    </dialog>
  );
}

function useMenus(settings: DetailsRef, exportMenu: DetailsRef, chapterMenu: DetailsRef, sessionId?: string) {
  useEffect(() => {
    const menus = () => [settings.current, exportMenu.current, chapterMenu.current].filter(menu => menu !== null);
    const closeOutside = (event: MouseEvent) => {
      if (!(event.target instanceof Node)) return;
      for (const menu of menus()) if (menu.open && !menu.contains(event.target)) menu.open = false;
    };
    const closeWithEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const menu = menus().find(
        item =>
          item.open &&
          (item.contains(document.activeElement) || (event.target instanceof Node && item.contains(event.target))),
      );
      if (!menu) return;
      event.preventDefault();
      menu.open = false;
      menu.querySelector('summary')?.focus();
    };
    document.addEventListener('click', closeOutside);
    document.addEventListener('keydown', closeWithEscape);
    return () => {
      document.removeEventListener('click', closeOutside);
      document.removeEventListener('keydown', closeWithEscape);
    };
  }, [settings, exportMenu, chapterMenu]);
  useLayoutEffect(() => {
    if (settings.current) settings.current.open = false;
    if (exportMenu.current) exportMenu.current.open = false;
    if (chapterMenu.current) chapterMenu.current.open = false;
  }, [settings, exportMenu, chapterMenu, sessionId]);
}

function Panel() {
  useWorkspaceAccess();
  const view = useSyncExternalStore(subscribe, getSnapshot);
  const comfort = useReadingComfort();
  useThemeFx('panel', {
    onDegrade: () => comfort.updatePrefs({effects: 'low'}, {message: 'Theme effects lowered to keep things smooth'}),
  });
  useThemeMoments(comfort.prefs);
  const milestones = useRef(new MilestoneTracker());
  const playback = view.lecture;
  const {time, duration, paused, ended, ad} = playback ?? {};
  useEffect(() => {
    // The panel polls the YouTube tab about once a second, so it celebrates the lecture's milestones too.
    if (time === undefined || duration === undefined || ad || !view.videoId) return;
    if (milestones.current.lectureId !== view.videoId) milestones.current = new MilestoneTracker(view.videoId);
    const milestone = milestones.current.update(time, duration, {
      playing: !paused,
      rate: 2,
      ended,
    });
    if (milestone) {
      celebrateMilestone(milestone, null);
      void recordStudy({type: 'milestone', videoId: view.videoId, milestone});
    }
  }, [view.videoId, time, duration, paused, ended, ad]);
  const [justConnected, setJustConnected] = useState(0);
  const settings = useRef<HTMLDetailsElement>(null);
  const exportMenu = useRef<HTMLDetailsElement>(null);
  const chapterMenu = useRef<HTMLDetailsElement>(null);
  const onboardInputRef = useRef<HTMLInputElement>(null);
  const [exportState, setExportState] = useState<{sessionId?: string; request: ExportRequest} | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [sampleOpen, setSampleOpen] = useState(false);
  const [onboardOpen, setOnboardOpen] = useState(false);
  const [selfCheckOpen, setSelfCheckOpen] = useState(false);
  const request = exportState?.sessionId === view.sessionId ? exportState?.request : null;
  useEffect(startPanel, []);
  useEffect(() => {
    if (typeof BroadcastChannel !== 'function') return;
    const channel = new BroadcastChannel('notestream-sidepanel');
    let currentWindowId: number | undefined;
    let active = true;
    const api = (globalThis as {chrome?: {windows?: {getCurrent?: () => Promise<{id?: number}>}}}).chrome;
    const post = (type: 'notestream:panel-opened' | 'notestream:panel-closed') => {
      channel.postMessage({type, windowId: currentWindowId});
    };
    channel.onmessage = ({data}) => {
      if (!data || (data.windowId !== undefined && currentWindowId !== undefined && data.windowId !== currentWindowId))
        return;
      if (data.type === 'notestream:panel-ping') post('notestream:panel-opened');
      if (data.type === 'notestream:panel-close') {
        post('notestream:panel-closed');
        window.close();
      }
    };
    void api?.windows
      ?.getCurrent?.()
      .then(win => {
        if (!active) return;
        currentWindowId = win?.id;
        post('notestream:panel-opened');
      })
      .catch(() => {
        if (active) post('notestream:panel-opened');
      });
    const onHide = () => post('notestream:panel-closed');
    window.addEventListener('pagehide', onHide);
    window.addEventListener('beforeunload', onHide);
    return () => {
      active = false;
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('beforeunload', onHide);
      onHide();
      channel.close();
    };
  }, []);
  useEffect(() => {
    setExportState(null);
    setConfirmClear(false);
  }, [view.sessionId]);
  function openSelfCheckPanel() {
    setSelfCheckOpen(true);
    void runSelfCheck();
  }
  useEffect(() => {
    if (!view.connectedPulse) {
      setJustConnected(0);
      return;
    }
    setJustConnected(view.connectedPulse);
    setOnboardOpen(false);
    setSampleOpen(false);
    const timer = setTimeout(() => setJustConnected(0), 3600);
    return () => clearTimeout(timer);
  }, [view.connectedPulse]);
  useMenus(settings, exportMenu, chapterMenu, view.sessionId);
  function chooseExport(format: ExportFormat) {
    const next = getExportRequest(format);
    if (next) setExportState({sessionId: view.sessionId, request: next});
  }
  function closeExport() {
    setExportState(null);
  }
  function openGemini(event?: ReactMouseEvent<HTMLElement>) {
    event?.stopPropagation?.();
    setOnboardOpen(true);
    setTimeout(() => {
      onboardInputRef.current?.scrollIntoView({
        behavior: isReducedMotion(comfort.prefs.reduceMotion) ? 'auto' : 'smooth',
        block: 'center',
      });
      onboardInputRef.current?.focus();
    }, 50);
  }
  const scene = [view.sessionId, view.language, view.chapter?.start].join(':');
  const [presented, setPresented] = useState(() => ({
    scene,
    sessionId: view.sessionId,
    entries: view.entries,
    chapter: view.chapter,
    emptyMessage: view.emptyMessage,
    leaving: false,
  }));
  const latestSceneRef = useRef({
    scene,
    sessionId: view.sessionId,
    entries: view.entries,
    chapter: view.chapter,
    emptyMessage: view.emptyMessage,
  });
  latestSceneRef.current = {
    scene,
    sessionId: view.sessionId,
    entries: view.entries,
    chapter: view.chapter,
    emptyMessage: view.emptyMessage,
  };

  useEffect(() => {
    if (presented.scene === scene && presented.sessionId === view.sessionId) return;
    if (presented.sessionId !== view.sessionId || isReducedMotion(comfort.prefs.reduceMotion)) {
      setPresented({...latestSceneRef.current, leaving: false});
      return;
    }
    setPresented(prev => (prev.leaving ? prev : {...prev, leaving: true}));
    const timer = setTimeout(() => {
      setPresented({...latestSceneRef.current, leaving: false});
    }, 120);
    return () => clearTimeout(timer);
  }, [scene, view.sessionId, presented.scene, presented.sessionId, comfort.prefs.reduceMotion]);

  const activeScene = presented.scene === scene ? latestSceneRef.current : presented;
  const settledSceneRef = useRef('');
  const animateNewNotes = !presented.leaving && settledSceneRef.current === activeScene.scene;
  useEffect(() => {
    if (!presented.leaving) settledSceneRef.current = activeScene.scene;
  }, [activeScene.scene, presented.leaving]);

  const notesContainerRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const [pausedSession, setPausedSession] = useState<string | null>(null);
  const pausedFollow = pausedSession === view.sessionId;
  const playing = view.lecture;
  const playbackNote = playing && findPlaybackNote(activeScene.entries, view.chapters, playing.time);
  const sectionId = playbackNote?.entry.id;
  const topicIndex = playbackNote?.topicIndex;
  const topics = playbackNote?.entry.topics;
  const showFollow = Boolean(view.sessionId && !sampleOpen);
  const canFollow = showFollow && view.selectedChapter === undefined && !pausedFollow;
  const notesCovered = Boolean(request || onboardOpen || selfCheckOpen);

  const hasEntries = activeScene.entries.length > 0;
  useEffect(() => {
    if (!canFollow || !hasEntries || notesCovered) return;
    function pauseForScroll(event: WheelEvent | TouchEvent | KeyboardEvent) {
      if (isManualNoteScroll(event)) setPausedSession(view.sessionId ?? null);
    }
    const causes = ['wheel', 'touchmove', 'keydown'] as const;
    for (const type of causes) window.addEventListener(type, pauseForScroll, {passive: true});
    return () => {
      for (const type of causes) window.removeEventListener(type, pauseForScroll);
    };
  }, [canFollow, view.sessionId, hasEntries, notesCovered]);

  useLayoutEffect(() => {
    if (
      !canFollow ||
      notesCovered ||
      presented.leaving ||
      activeScene.scene !== scene ||
      sectionId === undefined ||
      playing?.ad ||
      playing?.seeking
    )
      return;
    if (
      document.activeElement?.closest('input, textarea, select, [contenteditable]') ||
      [settings, chapterMenu, exportMenu].some(ref => ref.current?.open)
    )
      return;
    const section = notesContainerRef.current?.querySelector('[data-section-id="' + sectionId + '"]');
    if (!section) return;
    const heading =
      topicIndex === undefined
        ? section.querySelector('.section-time')
        : section.querySelectorAll('.topic-header')[topicIndex];
    const anchor = (heading ?? section) as HTMLElement;
    const visibleTop = (headerRef.current?.getBoundingClientRect().bottom ?? 0) + 12;
    const visibleBottom = window.innerHeight - 30;
    let docTop = 0;
    for (let node: HTMLElement | null = anchor; node; node = node.offsetParent as HTMLElement | null) {
      docTop += node.offsetTop;
    }
    const top = docTop - window.scrollY;
    const bottom = top + anchor.offsetHeight;
    let sectionDocTop = 0;
    for (let node: HTMLElement | null = section as HTMLElement; node; node = node.offsetParent as HTMLElement | null) {
      sectionDocTop += node.offsetTop;
    }
    const sectionBottom = sectionDocTop + (section as HTMLElement).offsetHeight - window.scrollY;
    const contentBottom = Math.min(sectionBottom, bottom + 72);
    const delta = playbackScrollDelta({top, bottom: contentBottom}, {visibleTop, visibleBottom});
    if (Math.abs(delta) > 1)
      window.scrollBy({
        top: delta,
        behavior: document.hidden || isReducedMotion(comfort.prefs.reduceMotion) ? 'instant' : 'smooth',
      });
  }, [
    canFollow,
    notesCovered,
    presented.leaving,
    activeScene.scene,
    scene,
    sectionId,
    topicIndex,
    topics,
    view.ready,
    view.connected,
    view.canClearNotes,
    view.canExport,
    view.playbackError,
    view.feedback,
    playing?.ad,
    playing?.seeking,
    comfort.prefs.reduceMotion,
  ]);

  function resumeFollow() {
    setPausedSession(null);
    if (view.selectedChapter !== undefined) selectChapter(undefined);
  }
  return (
    <>
      <p id="reading-announcement" className="sr-only" role="status" aria-live="polite">
        {comfort.announcement}
      </p>
      <header className="app-header" ref={headerRef}>
        <div className="brand">
          <BrandMark size={34} />
          <h1 className="ns-wordmark">
            Note<span className="ns-wordmark-accent">Stream</span>
          </h1>
        </div>
        <div className="header-actions">
          <XpBadge comfort={comfort} />
          <SignInButton />
          {hasProductAccess('studio') && (
            <button
              id="open-study"
              className="export-button study-nav-button"
              type="button"
              onClick={() => void openStudy('notes')}
            >
              Study Studio
              {(view.flashcards?.dueCount ?? 0) > 0 && (
                <span className="header-badge" title={`${view.flashcards.dueCount} flashcards due`}>
                  {view.flashcards.dueCount}
                </span>
              )}
            </button>
          )}
          {/* The player is a place to go, like Study Studio, so it sits next to it rather than inside Settings.
            Hidden while the lecture already plays in the player. */}
          {!view.local && hasProductAccess('player') && (
            <button
              id="open-player"
              className="icon-button"
              type="button"
              aria-label="Open video player"
              title="Video player: play a lecture file from your computer"
              onClick={() => void openLocalVideo()}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="3" y="5" width="18" height="14" rx="3" stroke="currentColor" strokeWidth="1.8" />
                <path
                  d="M10 9.2v5.6a.5.5 0 0 0 .76.43l4.5-2.8a.5.5 0 0 0 0-.86l-4.5-2.8a.5.5 0 0 0-.76.43Z"
                  fill="currentColor"
                />
              </svg>
            </button>
          )}
          <Settings view={view} details={settings} onOpenSelfCheck={openSelfCheckPanel} comfort={comfort} />
        </div>
      </header>
      <main className="workspace">
        {/* While previewing the sample with no lecture open, the sample banner is the hero; showing both doubled every action. */}
        {!(sampleOpen && !view.sessionId) && (
          <LectureHeader
            view={view}
            openGemini={openGemini}
            onOpenSample={() => setSampleOpen(true)}
            onOpenSelfCheck={openSelfCheckPanel}
          />
        )}
        <SelfCheckDialog
          open={selfCheckOpen}
          report={view.selfCheck}
          busy={view.selfCheckBusy}
          onRun={runSelfCheck}
          onClose={() => setSelfCheckOpen(false)}
        />
        {justConnected > 0 && (
          <div key={justConnected} className="gemini-connected-banner" role="status">
            <span className="gemini-check-badge" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
                <path
                  className="gemini-check-path"
                  d="M5 12.5L9.5 17L19 7.5"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <div className="gemini-connected-copy">
              <strong>Gemini connected</strong>
              <span>
                {view.feedback && view.feedback !== 'Gemini connected.'
                  ? view.feedback
                  : 'Study notes are ready to generate.'}
              </span>
            </div>
            <span className="gemini-sparkles" aria-hidden="true">
              ✦
            </span>
          </div>
        )}
        <GeminiOnboarding
          view={view}
          expanded={onboardOpen}
          onToggle={setOnboardOpen}
          onOpenSample={() => {
            setOnboardOpen(false);
            setSampleOpen(true);
          }}
          keyInputRef={onboardInputRef}
        />
        <div className="feedback-row">
          <p id="feedback" role="status" hidden={justConnected > 0}>
            {view.feedback}
          </p>
          <button id="retry-ai" type="button" hidden={!view.canRetry} onClick={retryNotes}>
            Retry Gemini
          </button>
        </div>
        <p id="frame-status" role="status">
          {view.frameStatus}
        </p>
        <p id="history-status" role="status">
          {view.historyStatus}
        </p>
        {sampleOpen && <SampleNotesView onClose={() => setSampleOpen(false)} onSetup={openGemini} />}
        <section id="journal" aria-labelledby="notes-title" hidden={!view.sessionId || sampleOpen}>
          <div className="notes-heading">
            <div className="notes-title-group">
              <h2 id="notes-title">Notes</h2>
              {!view.chapters.length && !view.chapter && (
                <LanguagePicker language={view.language} counts={view.languageCounts} note={view.languageNote} />
              )}
            </div>
            <div className="note-actions">
              {canFollow && (
                <button
                  id="pause-note-follow"
                  className="export-button"
                  type="button"
                  onClick={() => setPausedSession(view.sessionId ?? null)}
                  title="Pause automatic scrolling in notes"
                >
                  Pause follow
                </button>
              )}
              {hasProductAccess('screenshots') && (
                <button
                  id="capture"
                  className="export-button"
                  type="button"
                  aria-label="Take screenshot"
                  disabled={!view.lecture || view.lecture.ad || view.lecture.seeking || view.capturing}
                  onClick={() => takeFrame(true)}
                >
                  <span className="camera-icon" aria-hidden="true" />
                  <span id="capture-label">{view.capturing ? 'Saving…' : 'Screenshot'}</span>
                </button>
              )}
              {view.canClearNotes &&
                (confirmClear ? (
                  <span className="clear-confirm-group">
                    <button
                      id="clear-notes-confirm"
                      className="danger"
                      type="button"
                      onClick={() => {
                        setConfirmClear(false);
                        void clearAllNotes();
                      }}
                    >
                      Clear all
                    </button>
                    <button id="clear-notes-cancel" type="button" onClick={() => setConfirmClear(false)}>
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button
                    id="clear-notes"
                    className="export-button danger-ghost"
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    title="Delete all saved notes for this lecture"
                  >
                    Clear notes
                  </button>
                ))}
              <ExportMenu
                details={exportMenu}
                canExport={view.canExport && hasProductAccess('exports')}
                onExport={chooseExport}
              />
            </div>
          </div>
          {(view.chapters.length > 0 || Boolean(view.chapter)) && (
            <div className="controls-strip">
              <LanguagePicker language={view.language} counts={view.languageCounts} note={view.languageNote} />
              <ChapterPicker key={view.sessionId} detailsRef={chapterMenu} {...view} onFollowPlayback={resumeFollow} />
            </div>
          )}
          <div id="language-panel" role="tabpanel" data-script={getLanguage(view.language).script}>
            {view.ready && !view.aiReady && (
              <div className="caption-preview-callout" role="note">
                <div className="caption-preview-text">
                  <span className="preview-badge">Caption Preview</span>
                  <strong>This is a live caption preview</strong>
                  <p>
                    Connect your free Gemini key or enable Chrome Built-in AI for summaries, key takeaways, and study
                    notes.
                  </p>
                </div>
                <div className="caption-preview-actions">
                  {view.chromeAiNeedsDownload && (
                    <button
                      type="button"
                      className="primary"
                      onClick={() => void enableBuiltInAi()}
                      disabled={Boolean(view.aiDownloadProgress)}
                    >
                      {view.aiDownloadProgress
                        ? `Downloading (${view.aiDownloadProgress.percent}%)…`
                        : 'Enable Chrome AI (Free)'}
                    </button>
                  )}
                  <button type="button" className={view.chromeAiNeedsDownload ? '' : 'primary'} onClick={openGemini}>
                    Connect Gemini (3 steps)
                  </button>
                  <button type="button" onClick={() => setSampleOpen(true)}>
                    Sample notes
                  </button>
                </div>
              </div>
            )}
            <div className={presented.leaving ? 'notes-view is-leaving' : 'notes-view'} key={activeScene.scene}>
              <div id="empty" className="empty" hidden={activeScene.entries.length > 0}>
                <span className="empty-mark" aria-hidden="true">
                  <i />
                  <i />
                </span>
                <h3 id="empty-title">{activeScene.emptyMessage}</h3>
                {view.canResumeNotes && (
                  <button type="button" className="primary empty-resume-btn" onClick={() => void resumeNotes()}>
                    Generate notes
                  </button>
                )}
              </div>
              {view.canResumeNotes && activeScene.entries.length > 0 && (
                <div className="caption-preview-callout" role="note">
                  <div className="caption-preview-text">
                    <strong>Notes were cleared for earlier sections</strong>
                    <p>Resume AI note generation whenever you’re ready.</p>
                  </div>
                  <div className="caption-preview-actions">
                    <button type="button" className="primary" onClick={() => void resumeNotes()}>
                      Generate notes
                    </button>
                  </div>
                </div>
              )}
              <div id="notes" ref={notesContainerRef} className={activeScene.chapter ? 'chapter-notes' : undefined}>
                {activeScene.entries.map(entry => (
                  <NoteSection
                    key={entry.id}
                    entry={entry}
                    videoId={view.videoId ?? ''}
                    onJump={jumpTo}
                    initialNew={animateNewNotes}
                    onRateTopic={rateTopic}
                    onSaveUserNote={saveUserNote}
                    onDeleteUserNote={deleteUserNote}
                    onRegenerate={view.aiReady ? regenerateSection : undefined}
                    onRewriteSection={view.aiReady ? rewriteSectionNotes : undefined}
                    onTranslateSection={view.aiReady ? translateSectionNotes : undefined}
                    onUndo={undoRegenerate}
                    onDeleteSection={deleteSection}
                    onExplainFrame={view.aiReady ? explainFrame : undefined}
                    onTransformNote={view.aiReady ? transformUserNote : undefined}
                  />
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>
      {showFollow && !canFollow && !notesCovered && (
        <button id="resume-note-follow" type="button" className="sync-playback-fab primary" onClick={resumeFollow}>
          <span aria-hidden="true">↓</span>
          <span>Follow playback</span>
          {playing && <span className="sync-fab-time">{timestamp(playing.time)}</span>}
        </button>
      )}
      <ExportDialog
        request={
          hasProductAccess('exports') && (request?.format !== 'notion' || hasProductAccess('export-packages'))
            ? request
            : null
        }
        onClose={closeExport}
        exportMenu={exportMenu}
      />
    </>
  );
}

const root = document.getElementById('root');
if (root)
  createRoot(root).render(
    <WorkspaceGate feature="capture" title="Lecture capture">
      <Panel />
    </WorkspaceGate>,
  );
