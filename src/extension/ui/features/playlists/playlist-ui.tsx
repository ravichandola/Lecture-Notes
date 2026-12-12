import {useEffect, useId, useMemo, useRef, useState} from 'react';
import type {FormEvent, ReactNode} from 'react';
import {
  linkifyDescription,
  playlistDuration,
  playlistHas,
  playlistNeighbours,
  playlistProgress,
  relativeDate,
  youtubeThumbnail,
} from '../../../backend/domain/playlist.ts';
import type {Playlist, PlaylistEntry, VideoMeta} from '../../../backend/domain/playlist.ts';
import {lectureSource} from '../../../backend/domain/lecture-source.ts';
import {timestamp} from '../../../backend/domain/transcript.ts';
import type {NewEntry, PlaylistsApi, SyncState} from './use-playlists.ts';
import {confirmDialog} from '../../../../shared/design-system/dialog.js';

export type WatchedMap = ReadonlyMap<string, {watchedThrough: number; duration: number}>;

type IconName =
  | 'playlist'
  | 'plus'
  | 'check'
  | 'sync'
  | 'trash'
  | 'up'
  | 'down'
  | 'play'
  | 'youtube'
  | 'edit'
  | 'close'
  | 'prev'
  | 'next'
  | 'folder';

export function PlaylistIcon({name, size = 16}: {name: IconName; size?: number}) {
  const paths: Record<IconName, ReactNode> = {
    playlist: (
      <>
        <path d="M4 6h12M4 11h12M4 16h7" />
        <path d="m15 14 6 3.5-6 3.5Z" fill="currentColor" />
      </>
    ),
    plus: <path d="M12 5v14M5 12h14" />,
    check: <path d="m5 12 4 4L19 6" />,
    sync: (
      <>
        <path d="M20 11a8 8 0 0 0-14.7-3.6L4 9" />
        <path d="M4 4v5h5M4 13a8 8 0 0 0 14.7 3.6L20 15" />
        <path d="M20 20v-5h-5" />
      </>
    ),
    trash: (
      <>
        <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
      </>
    ),
    up: <path d="m6 15 6-6 6 6" />,
    down: <path d="m6 9 6 6 6-6" />,
    play: <path d="M7 4.5v15l12.5-7.5Z" fill="currentColor" />,
    youtube: (
      <>
        <rect x="2.5" y="5" width="19" height="14" rx="4" />
        <path d="m10 9 5 3-5 3Z" fill="currentColor" />
      </>
    ),
    edit: (
      <>
        <path d="M4 20h4L19 9l-4-4L4 16Z" />
        <path d="m13.5 6.5 4 4" />
      </>
    ),
    close: <path d="m6 6 12 12M6 18 18 6" />,
    prev: (
      <>
        <path d="M6 5v14" />
        <path d="M19 5v14L8 12Z" fill="currentColor" />
      </>
    ),
    next: (
      <>
        <path d="M18 5v14" />
        <path d="M5 5v14l11-7Z" fill="currentColor" />
      </>
    ),
    folder: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />,
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

function sourceLabel(videoId: string) {
  const source = lectureSource(videoId);
  return source === 'local' ? 'Local file' : source === 'udemy' ? 'Udemy' : source === 'web' ? 'Website' : 'YouTube';
}

function watchedRatio(entry: PlaylistEntry, watched: WatchedMap) {
  const lecture = watched.get(entry.videoId);
  const total = lecture?.duration || entry.duration;
  return lecture && total > 0 ? Math.min(1, lecture.watchedThrough / total) : 0;
}

export function EntryThumb({
  entry,
  ratio = 0,
  size = 'md',
}: {
  entry: Pick<PlaylistEntry, 'videoId' | 'duration' | 'thumbnail'>;
  ratio?: number;
  size?: 'sm' | 'md';
}) {
  const src = entry.thumbnail || youtubeThumbnail(entry.videoId);
  const [failed, setFailed] = useState('');
  return (
    <span className={`pl-thumb is-${size}`} aria-hidden="true">
      {src && failed !== src ? (
        <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(src)} />
      ) : (
        <span className="pl-thumb-fallback">
          <PlaylistIcon
            name={lectureSource(entry.videoId) === 'local' ? 'folder' : 'play'}
            size={size === 'sm' ? 14 : 18}
          />
        </span>
      )}
      {entry.duration > 0 && <span className="pl-thumb-time">{timestamp(entry.duration)}</span>}
      {ratio > 0 && (
        <span className="pl-thumb-progress">
          <i style={{width: `${Math.round(ratio * 100)}%`}} />
        </span>
      )}
    </span>
  );
}

/** YouTube-style description card under the video: stats line, collapsed text with “…more”, clickable timestamps. */
export function VideoDescription({
  meta,
  status,
  title,
  duration,
  extra,
  onSeek,
  onSave,
  onReload,
}: {
  meta: VideoMeta | null;
  status: 'idle' | 'loading' | 'error';
  title: string;
  duration: number;
  extra?: ReactNode;
  onSeek?: (seconds: number) => void;
  onSave?: (description: string) => Promise<void> | void;
  onReload?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const description = meta?.description ?? '';
  const parts = useMemo(() => linkifyDescription(description), [description]);
  const long = description.length > 220 || description.split('\n').length > 3;
  const stats = [
    meta?.channel,
    meta?.publishedAt && relativeDate(meta.publishedAt),
    (meta?.duration || duration) > 0 && timestamp(meta?.duration || duration),
  ].filter(Boolean);

  useEffect(() => {
    setExpanded(false);
    setEditing(false);
  }, [meta?.videoId]);

  if (editing) {
    return (
      <section className="pl-description is-editing" aria-label="Edit description">
        <label className="pl-description-label" htmlFor="pl-description-input">
          Description for “{title}”
        </label>
        <textarea
          id="pl-description-input"
          value={draft}
          rows={6}
          maxLength={5000}
          autoFocus
          placeholder={'What is this lecture about? Add links and timestamps like 12:30 — they become clickable.'}
          onChange={event => setDraft(event.currentTarget.value)}
        />
        <div className="pl-row-actions">
          <button
            type="button"
            className="pl-button is-primary"
            onClick={() => {
              void Promise.resolve(onSave?.(draft.trim())).then(() => setEditing(false));
            }}
          >
            Save
          </button>
          <button type="button" className="pl-button" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </div>
      </section>
    );
  }

  const empty = !description.trim();
  return (
    <section
      id="video-description"
      className={expanded || !long ? 'pl-description is-expanded' : 'pl-description'}
      aria-label="Video description"
      onClick={() => {
        if (!expanded && long) setExpanded(true);
      }}
    >
      <div className="pl-description-stats">
        {stats.map((item, index) => (
          <span key={index}>{item}</span>
        ))}
        {extra}
        {status === 'loading' && <span className="pl-muted">Loading description…</span>}
      </div>
      {empty ? (
        <p className="pl-description-empty">
          {status === 'error'
            ? 'Could not load the description from YouTube.'
            : onSave
              ? 'No description yet.'
              : status === 'loading'
                ? ''
                : 'No description.'}
          {status === 'error' && onReload && (
            <button type="button" className="pl-link-button" onClick={onReload}>
              Try again
            </button>
          )}
        </p>
      ) : (
        <div className="pl-description-text">
          {parts.map((part, index) => {
            if (part.kind === 'link')
              return (
                <a
                  key={index}
                  href={part.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={event => event.stopPropagation()}
                >
                  {part.text}
                </a>
              );
            if (part.kind === 'time' && onSeek && (!duration || part.seconds <= duration + 1)) {
              return (
                <button
                  key={index}
                  type="button"
                  className="pl-time-link"
                  onClick={event => {
                    event.stopPropagation();
                    onSeek(part.seconds);
                  }}
                >
                  {part.text}
                </button>
              );
            }
            if (part.kind === 'hashtag')
              return (
                <span key={index} className="pl-hashtag">
                  {part.text}
                </span>
              );
            return <span key={index}>{part.text}</span>;
          })}
        </div>
      )}
      <div className="pl-description-footer">
        {long && !empty && (
          <button
            type="button"
            className="pl-link-button"
            aria-expanded={expanded}
            onClick={event => {
              event.stopPropagation();
              setExpanded(value => !value);
            }}
          >
            {expanded ? 'Show less' : '…more'}
          </button>
        )}
        {onSave && (
          <button
            type="button"
            className="pl-link-button"
            onClick={event => {
              event.stopPropagation();
              setDraft(description);
              setEditing(true);
            }}
          >
            <PlaylistIcon name="edit" size={13} /> {empty ? 'Add description' : 'Edit'}
          </button>
        )}
      </div>
    </section>
  );
}

/** The “Save” button on YouTube: tick the playlists this lecture belongs to, or make a new one. */
export function SaveToPlaylist({
  entry,
  api,
  className = 'pl-button',
}: {
  entry: NewEntry;
  api: PlaylistsApi;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const menuId = useId();
  const saved = api.playlists.filter(item => playlistHas(item, entry.videoId));

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function createWith(event: FormEvent) {
    event.preventDefault();
    if (!newTitle.trim()) return;
    await api.create(newTitle, [entry]);
    setNewTitle('');
  }

  return (
    <div className="pl-save" ref={wrapRef}>
      <button
        id="save-to-playlist"
        type="button"
        className={saved.length ? className + ' is-active' : className}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen(value => !value)}
      >
        <PlaylistIcon name={saved.length ? 'check' : 'playlist'} size={15} /> {saved.length ? 'Saved' : 'Save'}
      </button>
      {open && (
        <div id={menuId} className="pl-save-menu" role="dialog" aria-label="Save to playlist">
          <strong>Save to…</strong>
          <div className="pl-save-list">
            {api.playlists.map(playlist => {
              const checked = playlistHas(playlist, entry.videoId);
              return (
                <label key={playlist.id} className="pl-save-option">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      void (checked ? api.removeEntry(playlist.id, entry.videoId) : api.add(playlist.id, [entry]))
                    }
                  />
                  <span>{playlist.title}</span>
                  {playlist.source && (
                    <span className="pl-badge" title="Synced from YouTube">
                      <PlaylistIcon name="youtube" size={12} />
                    </span>
                  )}
                </label>
              );
            })}
            {!api.playlists.length && <p className="pl-muted">No playlists yet.</p>}
          </div>
          <form className="pl-inline-form" onSubmit={event => void createWith(event)}>
            <input
              type="text"
              value={newTitle}
              maxLength={120}
              placeholder="New playlist name"
              aria-label="New playlist name"
              onChange={event => setNewTitle(event.currentTarget.value)}
            />
            <button type="submit" className="pl-button is-primary" disabled={!newTitle.trim()}>
              <PlaylistIcon name="plus" size={14} /> Create
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export function SyncStatus({
  sync,
  onDismiss,
  onCancel,
}: {
  sync: SyncState;
  onDismiss: () => void;
  onCancel?: () => void;
}) {
  if (sync.status === 'idle') return null;
  return (
    <div className={`pl-sync-status is-${sync.status}`} role="status" aria-live="polite">
      {sync.status === 'syncing' && <span className="pl-spinner" aria-hidden="true" />}
      <span>{sync.message}</span>
      {sync.status === 'syncing' && onCancel && (
        <button type="button" className="pl-link-button" onClick={onCancel}>
          Cancel
        </button>
      )}
      {sync.status !== 'syncing' && (
        <button type="button" className="pl-icon-button" aria-label="Dismiss" onClick={onDismiss}>
          <PlaylistIcon name="close" size={13} />
        </button>
      )}
    </div>
  );
}

/** Paste a YouTube playlist link to import (or re-sync) it. */
export function ImportYouTubeForm({api}: {api: PlaylistsApi}) {
  const [value, setValue] = useState('');
  const busy = api.sync.status === 'syncing';
  return (
    <form
      className="pl-inline-form pl-import"
      onSubmit={event => {
        event.preventDefault();
        void api.importYouTube(value).then(result => {
          if (result) setValue('');
        });
      }}
    >
      <input
        type="url"
        value={value}
        placeholder="Paste YouTube playlist link"
        aria-label="YouTube playlist link"
        onChange={event => setValue(event.currentTarget.value)}
        disabled={busy}
      />
      <button type="submit" className="pl-button" disabled={busy || !value.trim()}>
        <PlaylistIcon name="youtube" size={15} /> Import
      </button>
    </form>
  );
}

/** YouTube's playlist panel beside the video: title, position, and every video with progress. */
export function PlaylistPanel({
  playlist,
  currentId,
  watched,
  api,
  onPlay,
  onClose,
  available,
}: {
  playlist: Playlist;
  currentId: string;
  watched: WatchedMap;
  api: PlaylistsApi;
  onPlay: (entry: PlaylistEntry) => void;
  onClose?: () => void;
  /** Ids this surface can play itself; others still show and open where they live. */
  available?: (entry: PlaylistEntry) => boolean;
}) {
  const {index} = playlistNeighbours(playlist, currentId);
  const progress = playlistProgress(playlist, watched);
  const total = playlistDuration(playlist);
  const listRef = useRef<HTMLOListElement | null>(null);
  const syncing = api.sync.status === 'syncing' && api.sync.playlistId === playlist.id;

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView({block: 'nearest'});
  }, [currentId, playlist.id]);

  return (
    <section className="pl-panel" aria-label={`Playlist ${playlist.title}`}>
      <header className="pl-panel-head">
        <div className="pl-panel-title">
          <strong title={playlist.title}>{playlist.title}</strong>
          <span>
            {playlist.source?.channel ? playlist.source.channel + ' · ' : ''}
            {index >= 0 ? `${index + 1} / ${playlist.items.length}` : `${playlist.items.length} videos`}
            {total > 0 ? ` · ${timestamp(total)}` : ''}
            {progress.done > 0 ? ` · ${progress.done} done` : ''}
          </span>
        </div>
        <div className="pl-panel-tools">
          {playlist.source && (
            <button
              type="button"
              className="pl-icon-button"
              disabled={syncing}
              title="Sync from YouTube"
              aria-label="Sync from YouTube"
              onClick={() => void api.syncPlaylist(playlist)}
            >
              <span className={syncing ? 'pl-spin' : undefined}>
                <PlaylistIcon name="sync" size={15} />
              </span>
            </button>
          )}
          {onClose && (
            <button type="button" className="pl-icon-button" aria-label="Close playlist" onClick={onClose}>
              <PlaylistIcon name="close" size={15} />
            </button>
          )}
        </div>
      </header>
      {api.sync.playlistId === playlist.id && (
        <SyncStatus sync={api.sync} onDismiss={api.clearSync} onCancel={api.cancelSync} />
      )}
      <ol className="pl-panel-list" ref={listRef}>
        {playlist.items.map((entry, position) => {
          const current = entry.videoId === currentId;
          const playable = available ? available(entry) : true;
          return (
            <li key={entry.videoId} className="pl-entry" aria-current={current ? 'true' : undefined}>
              <button
                type="button"
                className="pl-entry-main"
                onClick={() => onPlay(entry)}
                title={playable ? entry.title : `${entry.title} — opens ${sourceLabel(entry.videoId)}`}
              >
                <span className="pl-entry-index">
                  {current ? <PlaylistIcon name="play" size={10} /> : position + 1}
                </span>
                <EntryThumb entry={entry} ratio={watchedRatio(entry, watched)} size="sm" />
                <span className="pl-entry-copy">
                  <strong>{entry.title}</strong>
                  <small>
                    {entry.channel || sourceLabel(entry.videoId)}
                    {!playable ? ' · opens externally' : ''}
                  </small>
                </span>
              </button>
              <span className="pl-entry-tools">
                <button
                  type="button"
                  className="pl-icon-button"
                  aria-label={`Move ${entry.title} up`}
                  disabled={position === 0}
                  onClick={() => void api.move(playlist.id, entry.videoId, -1)}
                >
                  <PlaylistIcon name="up" size={13} />
                </button>
                <button
                  type="button"
                  className="pl-icon-button"
                  aria-label={`Move ${entry.title} down`}
                  disabled={position === playlist.items.length - 1}
                  onClick={() => void api.move(playlist.id, entry.videoId, 1)}
                >
                  <PlaylistIcon name="down" size={13} />
                </button>
                <button
                  type="button"
                  className="pl-icon-button"
                  aria-label={`Remove ${entry.title} from playlist`}
                  onClick={() => void api.removeEntry(playlist.id, entry.videoId)}
                >
                  <PlaylistIcon name="trash" size={13} />
                </button>
              </span>
            </li>
          );
        })}
        {!playlist.items.length && (
          <li className="pl-muted pl-empty">This playlist is empty. Use “Save” under a video to add it.</li>
        )}
      </ol>
    </section>
  );
}

/** Grid/list of playlists with create and YouTube import, used by both surfaces. */
export function PlaylistShelf({
  api,
  watched,
  onOpen,
  compact = false,
  youtube = true,
  show,
  emptyText,
}: {
  api: PlaylistsApi;
  watched: WatchedMap;
  onOpen: (playlist: Playlist) => void;
  compact?: boolean;
  /** Offer the YouTube import. Off where YouTube videos cannot play (the NoteStream Player). */
  youtube?: boolean;
  /** Only the playlists this surface can use; all of them when left out. */
  show?: (playlist: Playlist) => boolean;
  emptyText?: string;
}) {
  const shown = show ? api.playlists.filter(show) : api.playlists;
  const [title, setTitle] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  return (
    <div className={compact ? 'pl-shelf is-compact' : 'pl-shelf'}>
      <form
        className="pl-inline-form"
        onSubmit={event => {
          event.preventDefault();
          if (!title.trim()) return;
          void api.create(title).then(() => setTitle(''));
        }}
      >
        <input
          type="text"
          value={title}
          maxLength={120}
          placeholder="New playlist name"
          aria-label="New playlist name"
          onChange={event => setTitle(event.currentTarget.value)}
        />
        <button type="submit" className="pl-button" disabled={!title.trim()}>
          <PlaylistIcon name="plus" size={14} /> New
        </button>
      </form>
      {youtube && <ImportYouTubeForm api={api} />}
      {youtube && api.sync.playlistId === null && <SyncStatus sync={api.sync} onDismiss={api.clearSync} />}
      <ul className="pl-shelf-list">
        {shown.map(playlist => {
          const progress = playlistProgress(playlist, watched);
          const cover = playlist.items[0];
          const syncing = api.sync.status === 'syncing' && api.sync.playlistId === playlist.id;
          return (
            <li key={playlist.id} className="pl-card">
              {renaming === playlist.id ? (
                <form
                  className="pl-inline-form"
                  onSubmit={event => {
                    event.preventDefault();
                    void api.rename(playlist.id, renameValue).then(() => setRenaming(null));
                  }}
                >
                  <input
                    type="text"
                    value={renameValue}
                    autoFocus
                    maxLength={120}
                    aria-label="Playlist name"
                    onChange={event => setRenameValue(event.currentTarget.value)}
                  />
                  <button type="submit" className="pl-button is-primary">
                    Save
                  </button>
                  <button type="button" className="pl-button" onClick={() => setRenaming(null)}>
                    Cancel
                  </button>
                </form>
              ) : (
                <button type="button" className="pl-card-main" onClick={() => onOpen(playlist)}>
                  {cover ? (
                    <EntryThumb entry={{...cover, duration: 0}} />
                  ) : (
                    <span className="pl-thumb is-md">
                      <span className="pl-thumb-fallback">
                        <PlaylistIcon name="playlist" size={20} />
                      </span>
                    </span>
                  )}
                  <span className="pl-card-count">
                    {playlist.items.length}
                    <PlaylistIcon name="playlist" size={13} />
                  </span>
                  <span className="pl-entry-copy">
                    <strong>{playlist.title}</strong>
                    <small>
                      {playlist.source ? 'YouTube · ' : ''}
                      {playlist.items.length} {playlist.items.length === 1 ? 'video' : 'videos'}
                      {progress.done
                        ? ` · ${progress.done} watched`
                        : progress.started
                          ? ` · ${progress.started} started`
                          : ''}
                    </small>
                  </span>
                </button>
              )}
              {api.sync.playlistId === playlist.id && (
                <SyncStatus sync={api.sync} onDismiss={api.clearSync} onCancel={api.cancelSync} />
              )}
              <span className="pl-card-tools">
                {playlist.source && (
                  <button
                    type="button"
                    className="pl-icon-button"
                    title="Sync from YouTube"
                    aria-label={`Sync ${playlist.title} from YouTube`}
                    disabled={syncing}
                    onClick={() => void api.syncPlaylist(playlist)}
                  >
                    <span className={syncing ? 'pl-spin' : undefined}>
                      <PlaylistIcon name="sync" size={14} />
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  className="pl-icon-button"
                  aria-label={`Rename ${playlist.title}`}
                  onClick={() => {
                    setRenaming(playlist.id);
                    setRenameValue(playlist.title);
                  }}
                >
                  <PlaylistIcon name="edit" size={14} />
                </button>
                <button
                  type="button"
                  className="pl-icon-button"
                  aria-label={`Delete ${playlist.title}`}
                  onClick={async () => {
                    if (
                      await confirmDialog({
                        title: `Delete the playlist “${playlist.title}”?`,
                        message: 'Your lecture notes stay saved.',
                        confirmLabel: 'Delete playlist',
                        danger: true,
                      })
                    )
                      void api.remove(playlist.id);
                  }}
                >
                  <PlaylistIcon name="trash" size={14} />
                </button>
              </span>
            </li>
          );
        })}
        {api.loaded && !shown.length && (
          <li className="pl-muted pl-empty">
            {emptyText ?? 'No playlists yet. Create one, or import a YouTube playlist to study it in order.'}
          </li>
        )}
      </ul>
    </div>
  );
}

/** Previous / next buttons with the playlist position, shown in the lecture header. */
export function PlaylistStepper({
  playlist,
  currentId,
  onPlay,
}: {
  playlist: Playlist;
  currentId: string;
  onPlay: (entry: PlaylistEntry) => void;
}) {
  const {index, previous, next} = playlistNeighbours(playlist, currentId);
  if (index < 0) return null;
  return (
    <div className="pl-stepper" role="group" aria-label={`Playlist ${playlist.title}`}>
      <button
        type="button"
        className="pl-icon-button"
        disabled={!previous}
        aria-label="Previous in playlist"
        title={previous?.title}
        onClick={() => previous && onPlay(previous)}
      >
        <PlaylistIcon name="prev" size={14} />
      </button>
      <span>
        <PlaylistIcon name="playlist" size={13} /> {playlist.title} · {index + 1}/{playlist.items.length}
      </span>
      <button
        type="button"
        className="pl-icon-button"
        disabled={!next}
        aria-label="Next in playlist"
        title={next?.title}
        onClick={() => next && onPlay(next)}
      >
        <PlaylistIcon name="next" size={14} />
      </button>
    </div>
  );
}
