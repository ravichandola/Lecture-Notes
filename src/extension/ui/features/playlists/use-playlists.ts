import {useCallback, useEffect, useRef, useState} from 'react';
import {
  addToPlaylist,
  applyPlaylistSync,
  createPlaylist,
  isSyncStale,
  isYouTubeVideoId,
  moveInPlaylist,
  parseYouTubePlaylistId,
  removeFromPlaylist,
} from '../../../backend/domain/playlist.ts';
import type {Playlist, PlaylistEntry, VideoMeta} from '../../../backend/domain/playlist.ts';
import {
  changePlaylist,
  deletePlaylist,
  listPlaylists,
  readVideoMetaRecord,
  saveVideoMeta,
  savePlaylist,
  subscribePlaylists,
} from '../../../backend/database/playlists.ts';
import {
  fetchYouTubePlaylist,
  fetchYouTubeVideoMeta,
  YouTubeFetchError,
} from '../../../backend/platform/youtube/playlist-sync.ts';

export type NewEntry = Omit<PlaylistEntry, 'addedAt'>;

export interface SyncState {
  playlistId: string | null;
  status: 'idle' | 'syncing' | 'error' | 'done';
  count: number;
  message: string;
}

const IDLE_SYNC: SyncState = {playlistId: null, status: 'idle', count: 0, message: ''};

function errorMessage(error: unknown) {
  if (error instanceof YouTubeFetchError) return error.message;
  if (error instanceof DOMException && error.name === 'AbortError') return 'Sync cancelled.';
  return 'Could not sync from YouTube. Try again in a moment.';
}

/** Playlists shared by the NoteStream Player and Study Studio, kept in step across open pages. */
export function usePlaylists({autoSync = false}: {autoSync?: boolean} = {}) {
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [sync, setSync] = useState<SyncState>(IDLE_SYNC);
  const syncAbort = useRef<AbortController | null>(null);
  const autoSynced = useRef(new Set<string>());

  const reload = useCallback(async () => {
    try {
      setPlaylists(await listPlaylists());
    } catch {
      // IndexedDB can be unavailable (private profile errors); playlists just stay empty.
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void reload();
    const stop = subscribePlaylists(data => {
      if (data.type === 'playlists-updated') void reload();
    });
    const onFocus = () => void reload();
    window.addEventListener('focus', onFocus);
    return () => {
      stop();
      window.removeEventListener('focus', onFocus);
      syncAbort.current?.abort();
    };
  }, [reload]);

  const apply = useCallback(async (id: string, update: (current: Playlist) => Playlist) => {
    const next = await changePlaylist(id, update);
    if (next) setPlaylists(prev => [next, ...prev.filter(item => item.id !== id)]);
    return next;
  }, []);

  const create = useCallback(async (title: string, entries: readonly NewEntry[] = []) => {
    const playlist = addToPlaylist(createPlaylist(title), entries);
    await savePlaylist(playlist);
    setPlaylists(prev => [playlist, ...prev]);
    return playlist;
  }, []);

  const syncPlaylist = useCallback(
    async (playlist: Playlist, listId = playlist.source?.listId) => {
      if (!listId) return undefined;
      syncAbort.current?.abort();
      const controller = new AbortController();
      syncAbort.current = controller;
      setSync({playlistId: playlist.id, status: 'syncing', count: 0, message: 'Reading playlist from YouTube…'});
      try {
        const fetched = await fetchYouTubePlaylist(listId, {
          signal: controller.signal,
          onProgress: count => setSync(prev => ({...prev, count, message: `Found ${count} videos…`})),
        });
        const next = await apply(playlist.id, current => applyPlaylistSync(current, fetched, listId));
        setSync({
          playlistId: playlist.id,
          status: 'done',
          count: fetched.items.length,
          message:
            `Synced ${fetched.items.length} videos` +
            (fetched.partial ? ' (YouTube stopped early; sync again for the rest).' : '.'),
        });
        return next;
      } catch (error) {
        if (controller.signal.aborted) return undefined;
        setSync({playlistId: playlist.id, status: 'error', count: 0, message: errorMessage(error)});
        return undefined;
      } finally {
        if (syncAbort.current === controller) syncAbort.current = null;
      }
    },
    [apply],
  );

  /** Creates (or re-syncs, when already imported) a playlist from a YouTube URL or list id. */
  const importYouTube = useCallback(
    async (input: string) => {
      const listId = parseYouTubePlaylistId(input);
      if (!listId) {
        setSync({
          playlistId: null,
          status: 'error',
          count: 0,
          message: 'Paste a YouTube playlist link (it contains “list=”).',
        });
        return undefined;
      }
      const existing = playlists.find(item => item.source?.listId === listId);
      if (existing) return syncPlaylist(existing);
      const draft = {...createPlaylist('YouTube playlist'), source: {kind: 'youtube' as const, listId, syncedAt: 0}};
      setSync({playlistId: draft.id, status: 'syncing', count: 0, message: 'Reading playlist from YouTube…'});
      try {
        const fetched = await fetchYouTubePlaylist(listId, {
          onProgress: count => setSync(prev => ({...prev, count, message: `Found ${count} videos…`})),
        });
        const playlist = applyPlaylistSync(draft, fetched, listId);
        await savePlaylist(playlist);
        setPlaylists(prev => [playlist, ...prev]);
        setSync({
          playlistId: playlist.id,
          status: 'done',
          count: playlist.items.length,
          message:
            `Imported ${playlist.items.length} videos` +
            (fetched.partial ? ' (YouTube stopped early; sync again for the rest).' : '.'),
        });
        return playlist;
      } catch (error) {
        setSync({playlistId: null, status: 'error', count: 0, message: errorMessage(error)});
        return undefined;
      }
    },
    [playlists, syncPlaylist],
  );

  // Synced playlists refresh themselves quietly once per page when stale.
  useEffect(() => {
    if (!autoSync || !loaded || sync.status === 'syncing' || !navigator.onLine) return;
    const stale = playlists.find(item => isSyncStale(item) && !autoSynced.current.has(item.id));
    if (!stale) return;
    autoSynced.current.add(stale.id);
    void syncPlaylist(stale).then(() => setSync(prev => (prev.status === 'done' ? IDLE_SYNC : prev)));
  }, [autoSync, loaded, playlists, sync.status, syncPlaylist]);

  return {
    playlists,
    loaded,
    sync,
    clearSync: () => setSync(IDLE_SYNC),
    cancelSync: () => syncAbort.current?.abort(),
    create,
    importYouTube,
    syncPlaylist,
    rename: (id: string, title: string) =>
      apply(id, current => ({...current, title: title.trim() || current.title, updatedAt: Date.now()})),
    remove: (id: string) => deletePlaylist(id).then(() => setPlaylists(prev => prev.filter(item => item.id !== id))),
    add: (id: string, entries: readonly NewEntry[]) => apply(id, current => addToPlaylist(current, entries)),
    removeEntry: (id: string, videoId: string) => apply(id, current => removeFromPlaylist(current, videoId)),
    move: (id: string, videoId: string, delta: number) => apply(id, current => moveInPlaylist(current, videoId, delta)),
  };
}

export type PlaylistsApi = ReturnType<typeof usePlaylists>;

const META_REFRESH_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Description and channel details for a lecture. YouTube lectures fetch them from the watch page once
 * (then weekly); any lecture can have its own description written by the user.
 */
export function useVideoMeta(videoId: string, fallback: {title: string; duration: number}) {
  const [meta, setMeta] = useState<VideoMeta | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    setMeta(null);
    setStatus('idle');
    if (!videoId) return;
    const controller = new AbortController();
    void (async () => {
      const stored = await readVideoMetaRecord(videoId).catch(() => undefined);
      if (controller.signal.aborted) return;
      if (stored) setMeta(stored);
      const due = !stored || (!stored.edited && Date.now() - stored.fetchedAt > META_REFRESH_MS) || refresh > 0;
      if (!isYouTubeVideoId(videoId) || !due || (stored?.edited && refresh === 0)) return;
      setStatus('loading');
      try {
        const fetched = await fetchYouTubeVideoMeta(videoId, controller.signal);
        if (controller.signal.aborted) return;
        const next = stored?.edited ? {...fetched, description: stored.description, edited: true} : fetched;
        await saveVideoMeta(next);
        setMeta(next);
        setStatus('idle');
      } catch {
        if (!controller.signal.aborted) setStatus(stored ? 'idle' : 'error');
      }
    })();
    const stop = subscribePlaylists(data => {
      if (data.type === 'video-meta-updated' && data.id === videoId) {
        void readVideoMetaRecord(videoId).then(next => {
          if (next && !controller.signal.aborted) setMeta(next);
        });
      }
    });
    return () => {
      controller.abort();
      stop();
    };
  }, [videoId, refresh]);

  const saveDescription = useCallback(
    async (description: string) => {
      const base: VideoMeta = meta ?? {
        videoId,
        title: fallback.title,
        description: '',
        channel: '',
        publishedAt: '',
        duration: fallback.duration,
        thumbnail: '',
        fetchedAt: 0,
        edited: false,
      };
      const next = {...base, description, edited: true};
      setMeta(next);
      await saveVideoMeta(next);
    },
    [meta, videoId, fallback.title, fallback.duration],
  );

  return {meta, status, saveDescription, reload: () => setRefresh(value => value + 1)};
}
