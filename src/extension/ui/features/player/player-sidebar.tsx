import {useEffect, useMemo, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import type {Chapter} from '../../../backend/domain/lecture.ts';
import type {CaptionRow} from '../../../backend/domain/timeline.ts';
import {chapterAt, timestamp} from '../../../backend/domain/transcript.ts';
import {activeCueIndex, filterCaptionRows} from './player-helpers.ts';
import {PlayerIcon} from './player-icons.tsx';
import {SEARCH_MAX, cleanQuery, resultLabel} from '../../../../shared/design-system/search.js';

export type SidebarTab = 'transcript' | 'chapters' | 'playlist';

interface PlayerSidebarProps {
  activeTab: SidebarTab;
  onSelectTab: (tab: SidebarTab) => void;
  rows: readonly CaptionRow[];
  chapters: readonly Chapter[];
  currentTime: number;
  onSeek: (time: number) => void;
  onGenerateChapters?: () => void;
  chaptersBusy?: boolean;
  playlistCount?: number;
  playlistSlot?: ReactNode;
}

export function PlayerSidebar({
  activeTab,
  onSelectTab,
  rows,
  chapters,
  currentTime,
  onSeek,
  onGenerateChapters,
  chaptersBusy = false,
  playlistCount = 0,
  playlistSlot,
}: PlayerSidebarProps) {
  const [query, setQuery] = useState('');
  const [followScroll, setFollowScroll] = useState(true);
  const listRef = useRef<HTMLDivElement | null>(null);

  const filtered = useMemo(() => filterCaptionRows(rows, cleanQuery(query)), [rows, query]);
  const activeIndex = useMemo(() => activeCueIndex(rows, currentTime), [rows, currentTime]);
  const activeRow = activeIndex >= 0 ? rows[activeIndex] : undefined;
  const activeChapter = chapters.length ? chapterAt(chapters, currentTime) : undefined;

  useEffect(() => {
    if (activeTab !== 'transcript' || !followScroll || query.trim() || !activeRow) return;
    const container = listRef.current;
    const target = container?.querySelector<HTMLElement>(`[data-cue-start="${activeRow.start}"]`);
    if (!container || !target) return;
    const top = target.offsetTop - container.offsetTop;
    const bottom = top + target.offsetHeight;
    if (top < container.scrollTop || bottom > container.scrollTop + container.clientHeight) {
      container.scrollTo({top: Math.max(0, top - container.clientHeight * 0.35), behavior: 'smooth'});
    }
  }, [activeTab, followScroll, query, activeRow]);

  return (
    <aside className="player-sidebar" aria-label="Chapters, queue, and transcript">
      <div className="player-sidebar-tabs" role="tablist">
        <button
          id="player-tab-chapters"
          type="button"
          role="tab"
          aria-selected={activeTab === 'chapters'}
          className={activeTab === 'chapters' ? 'is-active' : undefined}
          onClick={() => onSelectTab('chapters')}
        >
          <PlayerIcon name="chapters" size={14} />
          <span className="player-tab-label">Chapters</span>
          {chapters.length > 0 && <span className="player-tab-count">{chapters.length}</span>}
        </button>
        {playlistSlot && (
          <button
            id="player-tab-playlist"
            type="button"
            role="tab"
            aria-selected={activeTab === 'playlist'}
            className={activeTab === 'playlist' ? 'is-active' : undefined}
            onClick={() => onSelectTab('playlist')}
          >
            <PlayerIcon name="list" size={14} />
            <span className="player-tab-label">Up next</span>
            {playlistCount > 0 && <span className="player-tab-count">{playlistCount}</span>}
          </button>
        )}
        <button
          id="player-tab-transcript"
          type="button"
          role="tab"
          aria-selected={activeTab === 'transcript'}
          className={activeTab === 'transcript' ? 'is-active' : undefined}
          onClick={() => onSelectTab('transcript')}
        >
          <PlayerIcon name="captions" size={14} />
          <span className="player-tab-label">Transcript</span>
          {rows.length > 0 && <span className="player-tab-count">{rows.length}</span>}
        </button>
      </div>

      {activeTab === 'transcript' && (
        <div className="player-sidebar-panel">
          <div className="player-transcript-toolbar">
            <div className="player-search-box">
              <PlayerIcon name="search" size={15} />
              <input
                id="player-transcript-search"
                type="search"
                value={query}
                maxLength={SEARCH_MAX}
                onChange={event => setQuery(event.currentTarget.value)}
                placeholder="Search transcript…"
                aria-label="Search transcript"
              />
            </div>
            {cleanQuery(query) && (
              <span className="player-search-count" role="status">
                {resultLabel(filtered.length, 'line', true)}
              </span>
            )}
            {!followScroll && (
              <button
                id="player-sync-transcript"
                type="button"
                className="player-sync-pill"
                onClick={() => setFollowScroll(true)}
              >
                Sync
              </button>
            )}
          </div>

          <div
            ref={listRef}
            className="player-transcript-list"
            onWheel={() => setFollowScroll(false)}
            onTouchMove={() => setFollowScroll(false)}
          >
            {!rows.length ? (
              <p className="player-sidebar-empty">
                No transcript yet. Upload a <code>.vtt</code> / <code>.srt</code> file or click{' '}
                <strong>Transcribe</strong> below the video.
              </p>
            ) : !filtered.length ? (
              <p className="player-sidebar-empty">No matching lines for “{query}”.</p>
            ) : (
              filtered.map(row => {
                const isActive = activeRow?.start === row.start && activeRow?.text === row.text;
                return (
                  <button
                    key={`${row.start}-${row.text}`}
                    type="button"
                    data-cue-start={row.start}
                    className={isActive ? 'player-cue-row is-active' : 'player-cue-row'}
                    onClick={() => {
                      setFollowScroll(true);
                      onSeek(row.start);
                    }}
                  >
                    <span className="player-cue-time">{timestamp(row.start)}</span>
                    <span className="player-cue-text">{row.text}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {activeTab === 'chapters' && (
        <div className="player-sidebar-panel">
          <div className="player-chapters-list">
            {!chapters.length ? (
              <div className="player-sidebar-empty">
                <p>No chapters loaded yet.</p>
                {onGenerateChapters && rows.length >= 3 && (
                  <button type="button" className="primary" onClick={onGenerateChapters} disabled={chaptersBusy}>
                    {chaptersBusy ? 'Generating chapters…' : '✨ Generate AI chapters'}
                  </button>
                )}
              </div>
            ) : (
              chapters.map((chapter, index) => {
                const isActive = activeChapter?.start === chapter.start;
                return (
                  <button
                    key={chapter.start}
                    type="button"
                    className={isActive ? 'player-chapter-row is-active' : 'player-chapter-row'}
                    onClick={() => onSeek(chapter.start)}
                  >
                    <span className="player-chapter-index">{index + 1}</span>
                    <span className="player-chapter-title">{chapter.title}</span>
                    <span className="player-cue-time">{timestamp(chapter.start)}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {activeTab === 'playlist' && playlistSlot}
    </aside>
  );
}
