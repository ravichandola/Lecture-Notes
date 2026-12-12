import {readPlaylist, readVideoMeta} from '../domain/playlist.ts';
import type {Playlist, VideoMeta} from '../domain/playlist.ts';
import {asList} from '../domain/validation.ts';

/**
 * Playlists and video descriptions live in their own database, so the `lecture-notes` schema stays untouched
 * (see docs/extension/backend/storage.md §6.5). A playlist only references lecture ids; it never owns lecture data.
 */
const DB_NAME = 'notestream-playlists';
const PLAYLISTS = 'playlists';
const VIDEOS = 'videos';
export const PLAYLIST_CHANNEL = 'notestream-playlists';

const PAGE_ID = Math.random().toString(36).slice(2);

let connection: Promise<IDBDatabase> | undefined;

function database() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(PLAYLISTS, {keyPath: 'id'});
      request.result.createObjectStore(VIDEOS, {keyPath: 'videoId'});
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => {
    connection = undefined;
    throw error;
  });
  return connection;
}

async function run<T>(
  store: string,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const request = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(request ? request.result : undefined);
    tx.onabort = () => reject(tx.error ?? new Error('Playlist storage was interrupted.'));
  });
}

export function isOwnPlaylistChange(data: unknown) {
  return (data as {origin?: unknown} | null)?.origin === PAGE_ID;
}

function notify(type: 'playlists-updated' | 'video-meta-updated', id: string) {
  let channel: BroadcastChannel | undefined;
  try {
    channel = new BroadcastChannel(PLAYLIST_CHANNEL);
    channel.postMessage({type, id, origin: PAGE_ID});
  } catch {
    // Saved already; other pages refresh on focus.
  } finally {
    channel?.close();
  }
}

/** Newest first. */
export async function listPlaylists(): Promise<Playlist[]> {
  const values = await run(PLAYLISTS, 'readonly', store => store.getAll());
  return asList(values)
    .map(readPlaylist)
    .filter((item): item is Playlist => item !== undefined)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function savePlaylist(playlist: Playlist) {
  await run(PLAYLISTS, 'readwrite', store => store.put(playlist));
  notify('playlists-updated', playlist.id);
  return playlist;
}

/** Read-modify-write in one transaction, so two pages editing one playlist cannot lose an edit. */
export async function changePlaylist(
  id: string,
  update: (current: Playlist) => Playlist,
): Promise<Playlist | undefined> {
  let next: Playlist | undefined;
  await run(PLAYLISTS, 'readwrite', store => {
    const lookup = store.get(id);
    lookup.onsuccess = () => {
      const current = readPlaylist(lookup.result);
      if (!current) return;
      next = update(current);
      if (next !== current) store.put(next);
    };
  });
  if (next) notify('playlists-updated', id);
  return next;
}

export async function deletePlaylist(id: string) {
  await run(PLAYLISTS, 'readwrite', store => store.delete(id));
  notify('playlists-updated', id);
}

export async function readVideoMetaRecord(videoId: string): Promise<VideoMeta | undefined> {
  return readVideoMeta(await run(VIDEOS, 'readonly', store => store.get(videoId)));
}

export async function saveVideoMeta(meta: VideoMeta) {
  await run(VIDEOS, 'readwrite', store => store.put(meta));
  notify('video-meta-updated', meta.videoId);
  return meta;
}

export function subscribePlaylists(onChange: (data: {type: string; id: string}) => void) {
  if (typeof BroadcastChannel !== 'function') return () => {};
  const channel = new BroadcastChannel(PLAYLIST_CHANNEL);
  channel.onmessage = ({data}) => {
    if (data && !isOwnPlaylistChange(data)) onChange(data);
  };
  return () => channel.close();
}

/** Raw stored playlists and video descriptions, for a backup. */
export async function readPlaylistStores() {
  return {
    playlists: asList(await run(PLAYLISTS, 'readonly', store => store.getAll())),
    videos: asList(await run(VIDEOS, 'readonly', store => store.getAll())),
  };
}

/** Restores a backup. A playlist or description that is already saved is kept as it is. */
export async function addPlaylistStores(playlists: readonly unknown[], videos: readonly unknown[]) {
  let added = 0;
  for (const value of playlists) {
    const playlist = readPlaylist(value);
    if (!playlist || (await run(PLAYLISTS, 'readonly', store => store.get(playlist.id)))) continue;
    await run(PLAYLISTS, 'readwrite', store => store.put(playlist));
    notify('playlists-updated', playlist.id);
    added += 1;
  }
  for (const value of videos) {
    const video = readVideoMeta(value);
    if (!video || (await run(VIDEOS, 'readonly', store => store.get(video.videoId)))) continue;
    await run(VIDEOS, 'readwrite', store => store.put(video));
    notify('video-meta-updated', video.videoId);
  }
  return added;
}
