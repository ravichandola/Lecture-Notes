import {useMemo, useState} from 'react';
import type {CSSProperties} from 'react';
import {filterAndSortLectures, formatBytes, totalTopics} from '../../../backend/study/library-data.ts';
import {timestamp} from '../../../backend/domain/transcript.ts';
import {StudioIcon} from './studio-art.tsx';
import {SEARCH_MAX, cleanQuery, resultLabel} from '../../../../shared/design-system/search.js';
import type {LectureSummary} from '../../../backend/database/history.ts';
import type {Playlist, PlaylistEntry} from '../../../backend/domain/playlist.ts';
import type {PlaylistsApi} from '../playlists/use-playlists.ts';
import {PlaylistIcon, PlaylistPanel, PlaylistShelf} from '../playlists/playlist-ui.tsx';
import type {WatchedMap} from '../playlists/playlist-ui.tsx';

export type SidebarView = 'lectures' | 'playlists';

type Progress = 'all' | 'progress' | 'new' | 'done';

const PROGRESS_FILTERS: {id: Progress; label: string}[] = [
  {id: 'all', label: 'All'},
  {id: 'progress', label: 'In progress'},
  {id: 'new', label: 'New'},
  {id: 'done', label: 'Watched'},
];

/** Soft gradient tiles that tell lectures apart at a glance; picked by a hash of the id so each keeps its colour. */
const TILES = [
  'tw:from-violet-500 tw:to-fuchsia-500',
  'tw:from-sky-500 tw:to-indigo-500',
  'tw:from-emerald-500 tw:to-teal-500',
  'tw:from-amber-500 tw:to-orange-500',
  'tw:from-rose-500 tw:to-pink-500',
  'tw:from-cyan-500 tw:to-blue-500',
];

function tileFor(id: string) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return TILES[Math.abs(hash) % TILES.length];
}

/** A short label for the tile: a leading number ("0008_…", "1. Intro") or the first letter. */
function tileLabel(title: string) {
  const number = /^\s*0*(\d{1,3})(?!\d)/.exec(title);
  if (number) return number[1];
  const letter = /\p{L}|\p{N}/u.exec(title);
  return letter ? letter[0].toUpperCase() : '•';
}

function progressOf(lecture: LectureSummary) {
  const ratio = lecture.duration > 0 ? Math.min(1, lecture.watchedThrough / lecture.duration) : 0;
  const state: Progress = ratio >= 0.98 ? 'done' : lecture.watchedThrough > 0 ? 'progress' : 'new';
  return {ratio, state};
}

const ICON_BUTTON =
  'tw:grid tw:h-9 tw:w-9 tw:min-h-0 tw:cursor-pointer tw:place-items-center tw:rounded-xl tw:border-0 tw:bg-transparent tw:p-0 tw:text-muted tw:transition tw:hover:bg-surface-subtle tw:hover:text-ink tw:active:scale-90';

export function LectureSidebar({
  lectures,
  openedAt,
  videoId,
  onSelect,
  onManage,
  onClose,
  view,
  onChangeView,
  playlists,
  activePlaylist,
  watched,
  onOpenPlaylist,
  onClosePlaylist,
  onPlayEntry,
  onPlanExam,
  review,
}: {
  lectures: LectureSummary[];
  /** When each lecture was last opened in the Studio (videoId → ms), for the "Recently opened" sort. */
  openedAt?: Readonly<Record<string, number>>;
  videoId: string;
  onSelect: (id: string) => void;
  onManage: () => void;
  onClose: () => void;
  view: SidebarView;
  onChangeView: (view: SidebarView) => void;
  playlists: PlaylistsApi;
  activePlaylist: Playlist | null;
  watched: WatchedMap;
  onOpenPlaylist: (playlist: Playlist) => void;
  onClosePlaylist: () => void;
  onPlayEntry: (entry: PlaylistEntry) => void;
  /** Starts an exam plan with this playlist as the syllabus. */
  onPlanExam?: (playlist: Playlist) => void;
  /** Today's global review, listed above the lectures. */
  review?: {count: number; lectures: number; minutes: number; active: boolean; onOpen: () => void};
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('recent');
  const [progress, setProgress] = useState<Progress>('all');
  const searched = useMemo(
    () => filterAndSortLectures(lectures, cleanQuery(query), sort, openedAt),
    [lectures, query, sort, openedAt],
  );
  const counts = useMemo(() => {
    const result: Record<Progress, number> = {all: searched.length, progress: 0, new: 0, done: 0};
    for (const {lecture} of searched) result[progressOf(lecture).state]++;
    return result;
  }, [searched]);
  const filtered =
    progress === 'all' ? searched : searched.filter(({lecture}) => progressOf(lecture).state === progress);
  const stored = lectures.reduce((sum, item) => sum + item.bytes, 0);

  return (
    <aside
      id="studio-library"
      aria-label="Lecture Library"
      className={
        'studio-library tw:sticky tw:top-0 tw:flex tw:h-[calc(100dvh-var(--studio-header-h,71px))] tw:min-w-0 tw:flex-col tw:gap-3 tw:overflow-hidden tw:px-4 tw:pt-5 tw:pb-4 ' +
        'tw:max-[980px]:fixed tw:max-[980px]:h-dvh tw:max-[980px]:inset-y-0 tw:max-[980px]:left-0 tw:max-[980px]:z-41 tw:max-[980px]:w-[min(360px,90vw)] ' +
        'tw:max-[980px]:border-r tw:max-[980px]:border-line tw:max-[980px]:bg-surface tw:max-[980px]:shadow-2xl tw:max-[980px]:anim:animate-drawer-in'
      }
    >
      {/* Header */}
      <div className="tw:flex tw:shrink-0 tw:items-center tw:justify-between tw:gap-2">
        <h2 className="tw:m-0 tw:flex tw:items-center tw:gap-2 tw:text-xl tw:font-extrabold tw:tracking-tight tw:text-ink">
          {view === 'lectures' ? 'Lecture Library' : 'Playlists'}
          <span className="tw:rounded-full tw:bg-lavender tw:px-2 tw:py-0.5 tw:text-xs tw:font-bold tw:text-accent tw:tabular-nums">
            {view === 'lectures' ? lectures.length : playlists.playlists.length}
          </span>
        </h2>
        <button
          type="button"
          className={'studio-library-close ' + ICON_BUTTON}
          aria-label="Close lecture library"
          onClick={onClose}
        >
          <StudioIcon name="close" size={17} />
        </button>
      </div>

      {/* Lectures / Playlists switch */}
      <div
        className="tw:relative tw:grid tw:shrink-0 tw:grid-cols-2 tw:rounded-2xl tw:bg-surface-subtle tw:p-1"
        role="tablist"
        aria-label="Library view"
      >
        <span
          aria-hidden="true"
          className={
            'tw:absolute tw:inset-y-1 tw:left-1 tw:w-[calc(50%-4px)] tw:rounded-xl tw:bg-surface tw:shadow-sm tw:transition-transform tw:duration-300 tw:ease-out ' +
            (view === 'playlists' ? 'tw:translate-x-full' : '')
          }
        />
        {(['lectures', 'playlists'] as const).map(id => (
          <button
            key={id}
            id={'studio-view-' + id}
            type="button"
            role="tab"
            aria-selected={view === id}
            onClick={() => onChangeView(id)}
            className={
              'tw:relative tw:z-10 tw:inline-flex tw:min-h-9 tw:cursor-pointer tw:items-center tw:justify-center tw:gap-2 tw:rounded-xl tw:border-0 tw:bg-transparent tw:text-sm tw:font-bold tw:transition-colors ' +
              (view === id ? 'tw:text-ink' : 'tw:text-muted tw:hover:text-ink')
            }
          >
            {id === 'lectures' ? (
              <>
                <StudioIcon name="library" size={14} /> Lectures
              </>
            ) : (
              <>
                <PlaylistIcon name="playlist" size={14} /> Playlists
              </>
            )}
          </button>
        ))}
      </div>

      {view === 'playlists' ? (
        <div className="studio-playlists tw:grid tw:min-h-0 tw:flex-1 tw:content-start tw:gap-2 tw:overflow-y-auto tw:pr-1 tw:anim:animate-rise-in">
          {activePlaylist ? (
            <>
              <button type="button" className="pl-link-button pl-back" onClick={onClosePlaylist}>
                ← All playlists
              </button>
              <PlaylistPanel
                playlist={activePlaylist}
                currentId={videoId}
                watched={watched}
                api={playlists}
                onPlay={onPlayEntry}
              />
              {onPlanExam && activePlaylist.items.length > 0 && (
                <button
                  type="button"
                  id="studio-plan-exam"
                  className="pl-button"
                  onClick={() => onPlanExam(activePlaylist)}
                >
                  <StudioIcon name="calendar" size={14} /> Plan an exam from this playlist
                </button>
              )}
            </>
          ) : (
            <PlaylistShelf api={playlists} watched={watched} onOpen={onOpenPlaylist} compact />
          )}
        </div>
      ) : (
        <>
          {/* Search */}
          <div className="tw:relative tw:shrink-0">
            <label className="sr-only" htmlFor="studio-library-search">
              Search lectures, notes and terms
            </label>
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              className="tw:pointer-events-none tw:absolute tw:top-1/2 tw:left-3.5 tw:-translate-y-1/2 tw:text-muted"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              id="studio-library-search"
              type="search"
              value={query}
              maxLength={SEARCH_MAX}
              placeholder="Search lectures & notes…"
              onChange={event => setQuery(event.currentTarget.value)}
              className="tw:h-11 tw:w-full tw:rounded-2xl tw:border-2 tw:border-line tw:bg-canvas tw:pr-10 tw:pl-10 tw:text-sm tw:text-ink tw:outline-none tw:transition tw:placeholder:text-muted tw:focus:border-accent tw:focus:bg-surface tw:focus:shadow-[0_0_0_4px_color-mix(in_srgb,var(--purple)_16%,transparent)] tw:[&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery('')}
                className="tw:absolute tw:top-1/2 tw:right-1.5 tw:grid tw:h-8 tw:w-8 tw:min-h-0 tw:-translate-y-1/2 tw:cursor-pointer tw:place-items-center tw:rounded-lg tw:border-0 tw:bg-transparent tw:p-0 tw:text-muted tw:transition tw:hover:bg-surface-subtle tw:hover:text-ink"
              >
                <StudioIcon name="close" size={14} />
              </button>
            )}
          </div>

          {/* Progress filter + sort */}
          <div
            className="tw:-mx-1 tw:flex tw:shrink-0 tw:items-center tw:gap-1.5 tw:overflow-x-auto tw:px-1 tw:py-0.5 tw:[scrollbar-width:none]"
            role="group"
            aria-label="Filter lectures by progress"
          >
            {PROGRESS_FILTERS.map(item => (
              <button
                key={item.id}
                type="button"
                aria-pressed={progress === item.id}
                onClick={() => setProgress(item.id)}
                disabled={item.id !== 'all' && !counts[item.id] && progress !== item.id}
                className={
                  'tw:inline-flex tw:min-h-0 tw:shrink-0 tw:cursor-pointer tw:items-center tw:gap-1 tw:whitespace-nowrap tw:rounded-full tw:border tw:px-2.5 tw:py-1 tw:text-xs tw:font-bold tw:transition tw:disabled:cursor-default tw:disabled:opacity-40 ' +
                  (progress === item.id
                    ? 'tw:border-accent tw:bg-accent tw:text-on-accent tw:shadow-[0_4px_12px_-4px_var(--purple)]'
                    : 'tw:border-line tw:bg-surface tw:text-body tw:enabled:hover:border-line-strong')
                }
              >
                {item.label}
                <span className="tw:tabular-nums tw:opacity-75">{counts[item.id]}</span>
              </button>
            ))}
          </div>
          <div className="studio-library-sort tw:flex tw:shrink-0 tw:items-center tw:justify-between tw:gap-2 tw:text-xs tw:font-semibold tw:text-muted">
            <span role="status">
              {resultLabel(filtered.length, 'lecture', cleanQuery(query) || progress !== 'all')}
            </span>
            <select
              aria-label="Sort lectures"
              value={sort}
              onChange={event => setSort(event.currentTarget.value)}
              className="tw:min-h-0 tw:cursor-pointer tw:rounded-lg tw:border tw:border-transparent tw:bg-transparent tw:py-1 tw:pr-6 tw:pl-2 tw:text-xs tw:font-semibold tw:text-muted tw:hover:border-line tw:focus:border-accent"
            >
              <option value="recent">Recently opened</option>
              <option value="title">Title A–Z</option>
              <option value="notes">Most notes</option>
              <option value="watched">Furthest watched</option>
              <option value="size">Largest size</option>
            </select>
          </div>

          {/* The list: the only part that scrolls. Rows never shrink, so long titles cannot overlap. */}
          <div className="studio-library-list tw:-mx-1 tw:flex tw:min-h-0 tw:flex-1 tw:flex-col tw:gap-1.5 tw:overflow-y-auto tw:overscroll-contain tw:px-1 tw:pt-0.5 tw:pb-2 tw:[scrollbar-width:thin]">
            {review && (
              <button
                type="button"
                id="studio-review-row"
                aria-current={review.active ? 'true' : undefined}
                onClick={review.onOpen}
                className={
                  'studio-review-row tw:group tw:relative tw:flex tw:w-full tw:shrink-0 tw:cursor-pointer tw:items-center tw:gap-3 tw:overflow-hidden tw:rounded-2xl tw:border tw:p-3 tw:text-left tw:transition tw:duration-200 tw:hover:-translate-y-0.5 tw:hover:shadow-[0_10px_24px_-14px_var(--purple)] tw:anim:animate-rise-in ' +
                  (review.active
                    ? 'tw:border-accent tw:bg-lavender'
                    : 'tw:border-line tw:bg-[linear-gradient(135deg,color-mix(in_srgb,var(--purple)_12%,var(--surface)),var(--surface))]')
                }
              >
                <span className="tw:grid tw:h-10 tw:w-10 tw:flex-none tw:place-items-center tw:rounded-xl tw:bg-accent tw:text-on-accent tw:shadow-[0_6px_14px_-6px_var(--purple)]">
                  <StudioIcon name="cards" size={18} />
                </span>
                <span className="tw:grid tw:min-w-0 tw:flex-1 tw:gap-0.5">
                  <strong className="tw:text-sm tw:font-extrabold tw:text-accent">Today’s review</strong>
                  <small className="tw:text-xs tw:text-muted">
                    {review.count
                      ? `${review.count} ${review.count === 1 ? 'card' : 'cards'} · ${review.lectures} ${review.lectures === 1 ? 'lecture' : 'lectures'} · ~${review.minutes} min`
                      : 'All caught up'}
                  </small>
                </span>
                {review.count > 0 && (
                  <span className="tw:rounded-full tw:bg-accent tw:px-2 tw:py-0.5 tw:text-xs tw:font-extrabold tw:text-on-accent tw:tabular-nums">
                    {review.count}
                  </span>
                )}
                <span
                  aria-hidden="true"
                  className="tw:text-muted tw:transition-transform tw:group-hover:translate-x-0.5"
                >
                  ›
                </span>
              </button>
            )}

            {filtered.map(({lecture, totalMatches, matches}, index) => {
              const topics = totalTopics(lecture);
              const {ratio, state} = progressOf(lecture);
              const current = lecture.videoId === videoId;
              const title = lecture.title || lecture.videoId;
              return (
                <button
                  key={lecture.videoId}
                  type="button"
                  aria-current={current ? 'true' : undefined}
                  onClick={() => onSelect(lecture.videoId)}
                  title={title}
                  style={{'--d': Math.min(index, 12) * 28 + 'ms'} as CSSProperties}
                  className={
                    'studio-library-item tw:group tw:relative tw:flex tw:w-full tw:shrink-0 tw:cursor-pointer tw:items-start tw:gap-3 tw:rounded-2xl tw:border tw:p-2.5 tw:text-left tw:transition tw:duration-200 ' +
                    'tw:anim:animate-[rise-in_320ms_cubic-bezier(.2,.8,.2,1)_var(--d)_both] ' +
                    (current
                      ? 'tw:border-accent tw:bg-lavender tw:shadow-[0_8px_20px_-14px_var(--purple)]'
                      : 'tw:border-transparent tw:bg-transparent tw:hover:border-line tw:hover:bg-surface tw:hover:shadow-sm')
                  }
                >
                  {current && (
                    <span
                      aria-hidden="true"
                      className="tw:absolute tw:inset-y-3 tw:left-0 tw:w-1 tw:rounded-r-full tw:bg-accent"
                    />
                  )}
                  <span
                    aria-hidden="true"
                    className={
                      'tw:grid tw:h-10 tw:w-10 tw:flex-none tw:place-items-center tw:rounded-xl tw:bg-linear-to-br tw:text-sm tw:font-extrabold tw:text-white tw:shadow-sm tw:transition-transform tw:group-hover:scale-105 ' +
                      tileFor(lecture.videoId)
                    }
                  >
                    {state === 'done' ? '✓' : tileLabel(title)}
                  </span>
                  <span className="tw:grid tw:min-w-0 tw:flex-1 tw:gap-1">
                    <strong
                      className={
                        'tw:line-clamp-2 tw:text-sm tw:leading-snug tw:font-bold tw:break-words ' +
                        (current ? 'tw:text-accent' : 'tw:text-ink')
                      }
                    >
                      {title}
                    </strong>
                    <small className="tw:flex tw:flex-wrap tw:items-center tw:gap-x-2 tw:gap-y-1 tw:text-[11px] tw:font-semibold tw:text-muted">
                      <span>
                        {topics} {topics === 1 ? 'topic' : 'topics'}
                      </span>
                      <span
                        className={
                          'tw:rounded-full tw:px-1.5 tw:py-px ' +
                          (state === 'done'
                            ? 'tw:bg-good-bg tw:text-good-ink'
                            : state === 'progress'
                              ? 'tw:bg-lavender tw:text-accent'
                              : 'tw:bg-surface-subtle tw:text-muted')
                        }
                      >
                        {state === 'done'
                          ? 'Watched'
                          : state === 'progress'
                            ? `${timestamp(lecture.watchedThrough)} watched`
                            : 'Not started'}
                      </span>
                    </small>
                    {ratio > 0 && (
                      <span
                        className="tw:block tw:h-1 tw:overflow-hidden tw:rounded-full tw:bg-line"
                        aria-hidden="true"
                      >
                        <i
                          className={
                            'tw:block tw:h-full tw:rounded-full tw:transition-[width] tw:duration-700 ' +
                            (state === 'done' ? 'tw:bg-good' : 'tw:bg-accent')
                          }
                          style={{width: `${Math.round(ratio * 100)}%`}}
                        />
                      </span>
                    )}
                    {query && totalMatches > 0 && (
                      <small className="studio-search-match tw:truncate tw:text-[11px] tw:font-bold tw:text-accent">
                        🔎 {totalMatches} {totalMatches === 1 ? 'match' : 'matches'} ·{' '}
                        {matches[0]?.kind === 'term'
                          ? matches[0].term
                          : matches[0]?.kind === 'note'
                            ? matches[0].heading
                            : 'Chapter'}
                      </small>
                    )}
                  </span>
                </button>
              );
            })}

            {!filtered.length && (
              <div className="studio-library-empty tw:grid tw:shrink-0 tw:justify-items-center tw:gap-2 tw:rounded-2xl tw:border tw:border-dashed tw:border-line tw:px-4 tw:py-8 tw:text-center tw:text-sm tw:text-muted tw:anim:animate-pop-in">
                <span aria-hidden="true" className="tw:text-3xl">
                  {lectures.length ? '🔍' : '📚'}
                </span>
                <p className="tw:m-0">
                  {lectures.length ? 'No matching lectures or notes.' : 'Your saved lectures will appear here.'}
                </p>
                {(query || progress !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setProgress('all');
                    }}
                    className="tw:cursor-pointer tw:rounded-xl tw:border tw:border-line tw:bg-surface tw:px-3 tw:py-1.5 tw:text-xs tw:font-bold tw:text-accent tw:hover:bg-lavender"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* Footer */}
      <div className="tw:grid tw:shrink-0 tw:gap-2 tw:border-t tw:border-line tw:pt-3">
        <button
          type="button"
          onClick={onManage}
          className="tw:flex tw:min-h-10 tw:cursor-pointer tw:items-center tw:justify-center tw:gap-2 tw:rounded-xl tw:border tw:border-line tw:bg-surface tw:text-sm tw:font-bold tw:text-accent tw:transition tw:hover:-translate-y-0.5 tw:hover:bg-lavender tw:active:scale-95"
        >
          <StudioIcon name="settings" size={16} /> Manage library
        </button>
        <span className="tw:text-center tw:text-[11px] tw:font-semibold tw:text-muted">
          💾 {formatBytes(stored)} stored locally
        </span>
      </div>
    </aside>
  );
}
