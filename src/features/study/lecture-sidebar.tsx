import { useMemo, useState } from 'react';
import { filterAndSortLectures, formatBytes, totalTopics } from '../library/library-data.ts';
import { timestamp } from '../../domain/transcript.ts';
import { StudioIcon } from './studio-art.tsx';
import type { LectureSummary } from '../../platform/storage/history.ts';
import type { Playlist, PlaylistEntry } from '../../domain/playlist.ts';
import type { PlaylistsApi } from '../playlists/use-playlists.ts';
import { PlaylistIcon, PlaylistPanel, PlaylistShelf } from '../playlists/playlist-ui.tsx';
import type { WatchedMap } from '../playlists/playlist-ui.tsx';

export type SidebarView = 'lectures' | 'playlists';

export function LectureSidebar({ lectures, videoId, onSelect, onManage, onClose, view, onChangeView, playlists, activePlaylist, watched, onOpenPlaylist, onClosePlaylist, onPlayEntry, onPlanExam, review }: {
  lectures: LectureSummary[];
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
  review?: { count: number; lectures: number; minutes: number; active: boolean; onOpen: () => void };
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('title');
  const filtered = useMemo(() => filterAndSortLectures(lectures, query, sort), [lectures, query, sort]);
  return <aside id="studio-library" className="studio-library" aria-label="Lecture Library">
    <div className="studio-library-heading"><h2>{view === 'lectures' ? <>Lecture Library <span>{lectures.length}</span></> : <>Playlists <span>{playlists.playlists.length}</span></>}</h2>
      <button type="button" className="studio-library-close" aria-label="Close lecture library" onClick={onClose}><StudioIcon name="close" size={17} /></button>
    </div>
    <div className="pl-switch" role="tablist" aria-label="Library view">
      <button id="studio-view-lectures" type="button" role="tab" aria-selected={view === 'lectures'} onClick={() => onChangeView('lectures')}><StudioIcon name="library" size={14} /> Lectures</button>
      <button id="studio-view-playlists" type="button" role="tab" aria-selected={view === 'playlists'} onClick={() => onChangeView('playlists')}><PlaylistIcon name="playlist" size={14} /> Playlists</button>
    </div>
    {view === 'playlists' ? <div className="studio-playlists">
      {activePlaylist ? <>
        <button type="button" className="pl-link-button pl-back" onClick={onClosePlaylist}>← All playlists</button>
        <PlaylistPanel playlist={activePlaylist} currentId={videoId} watched={watched} api={playlists} onPlay={onPlayEntry} />
        {onPlanExam && activePlaylist.items.length > 0 && <button type="button" id="studio-plan-exam" className="pl-button" onClick={() => onPlanExam(activePlaylist)}>
          <StudioIcon name="calendar" size={14} /> Plan an exam from this playlist</button>}
      </> : <PlaylistShelf api={playlists} watched={watched} onOpen={onOpenPlaylist} compact />}
    </div> : <>
    <label className="sr-only" htmlFor="studio-library-search">Search lectures, notes and terms</label>
    <input id="studio-library-search" type="search" value={query} placeholder="Search lectures, notes…" onChange={event => setQuery(event.currentTarget.value)} />
    <div className="studio-library-sort"><span>{filtered.length} {filtered.length === 1 ? 'lecture' : 'lectures'}</span><select aria-label="Sort lectures" value={sort} onChange={event => setSort(event.currentTarget.value)}>
      <option value="title">Title A–Z</option><option value="notes">Most notes</option><option value="watched">Furthest watched</option><option value="size">Largest size</option>
    </select></div>
    <div className="studio-library-list">
      {review && <button type="button" id="studio-review-row" className="studio-review-row" aria-current={review.active ? 'true' : undefined} onClick={review.onOpen}>
        <span className="studio-library-item-icon"><StudioIcon name="cards" size={16} /></span><span className="studio-library-item-copy"><strong>Today’s review</strong>
          <small>{review.count ? `${review.count} ${review.count === 1 ? 'card' : 'cards'} · ${review.lectures} ${review.lectures === 1 ? 'lecture' : 'lectures'} · ~${review.minutes} min` : 'All caught up'}</small>
        </span>
      </button>}
      {filtered.map(({ lecture, totalMatches, matches }) => {
        const topics = totalTopics(lecture);
        const ratio = lecture.duration > 0 ? Math.min(1, lecture.watchedThrough / lecture.duration) : 0;
        return <button key={lecture.videoId} type="button" className="studio-library-item" aria-current={lecture.videoId === videoId ? 'true' : undefined} onClick={() => onSelect(lecture.videoId)}>
        <span className="studio-library-item-copy"><strong>{lecture.title || lecture.videoId}</strong>
          <small>{topics} {topics === 1 ? 'topic' : 'topics'} · {ratio >= 0.98 ? 'Watched' : lecture.watchedThrough ? `${timestamp(lecture.watchedThrough)} watched` : 'Not started'}</small>
          {ratio > 0 && <span className="studio-library-progress" aria-hidden="true"><i style={{ width: `${Math.round(ratio * 100)}%` }} /></span>}
          {query && totalMatches > 0 && <small className="studio-search-match">{totalMatches} {totalMatches === 1 ? 'match' : 'matches'} · {matches[0]?.kind === 'term' ? matches[0].term : matches[0]?.kind === 'note' ? matches[0].heading : 'Chapter'}</small>}
        </span>
      </button>;
      })}
      {!filtered.length && <p className="studio-library-empty">{lectures.length ? 'No matching lectures or notes.' : 'Your saved lectures will appear here.'}{query && <button type="button" onClick={() => setQuery('')}>Clear search</button>}</p>}
    </div>
    </>}
    <div className="studio-library-footer"><button type="button" onClick={onManage}><StudioIcon name="settings" size={16} /> Manage library</button><span>{formatBytes(lectures.reduce((sum, item) => sum + item.bytes, 0))} stored locally</span></div>
  </aside>;
}
