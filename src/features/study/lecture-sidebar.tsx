import { useMemo, useState } from 'react';
import { filterAndSortLectures, formatBytes, totalTopics } from '../library/library-data.ts';
import { timestamp } from '../../domain/transcript.ts';
import { StudioIcon } from './studio-art.tsx';
import type { LectureSummary } from '../../platform/storage/history.ts';

export function LectureSidebar({ lectures, videoId, onSelect, onManage, onClose }: {
  lectures: LectureSummary[];
  videoId: string;
  onSelect: (id: string) => void;
  onManage: () => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('title');
  const filtered = useMemo(() => filterAndSortLectures(lectures, query, sort), [lectures, query, sort]);
  return <aside id="studio-library" className="studio-library" aria-label="Lecture Library">
    <div className="studio-library-heading"><div><span className="studio-eyebrow">YOUR LEARNING SHELF</span><h2>Lecture Library <span>{lectures.length}</span></h2></div>
      <button type="button" className="studio-library-close" aria-label="Close lecture library" onClick={onClose}><StudioIcon name="close" size={17} /></button>
    </div>
    <label className="sr-only" htmlFor="studio-library-search">Search lectures, notes and terms</label>
    <input id="studio-library-search" type="search" value={query} placeholder="Search lectures, notes…" onChange={event => setQuery(event.currentTarget.value)} />
    <div className="studio-library-sort"><span>{filtered.length} {filtered.length === 1 ? 'lecture' : 'lectures'}</span><select aria-label="Sort lectures" value={sort} onChange={event => setSort(event.currentTarget.value)}>
      <option value="title">Title A–Z</option><option value="notes">Most notes</option><option value="watched">Furthest watched</option><option value="size">Largest size</option>
    </select></div>
    <div className="studio-library-list">
      {filtered.map(({ lecture, totalMatches, matches }) => <button key={lecture.videoId} type="button" className="studio-library-item" aria-current={lecture.videoId === videoId ? 'true' : undefined} onClick={() => onSelect(lecture.videoId)}>
        <span className="studio-library-item-icon"><StudioIcon name="library" size={18} /></span><span className="studio-library-item-copy"><strong>{lecture.title || lecture.videoId}</strong>
          <small>{totalTopics(lecture)} topics · {lecture.watchedThrough ? `${timestamp(lecture.watchedThrough)} watched` : 'Ready to study'}</small>
          {query && totalMatches > 0 && <small className="studio-search-match">{totalMatches} {totalMatches === 1 ? 'match' : 'matches'} · {matches[0]?.kind === 'term' ? matches[0].term : matches[0]?.kind === 'note' ? matches[0].heading : 'Chapter'}</small>}
        </span>
      </button>)}
      {!filtered.length && <p className="studio-library-empty">{lectures.length ? 'No matching lectures or notes.' : 'Your saved lectures will appear here.'}{query && <button type="button" onClick={() => setQuery('')}>Clear search</button>}</p>}
    </div>
    <div className="studio-library-footer"><button type="button" onClick={onManage}><StudioIcon name="settings" size={16} /> Manage library</button><span>{formatBytes(lectures.reduce((sum, item) => sum + item.bytes, 0))} stored locally · Export & manage</span></div>
  </aside>;
}
