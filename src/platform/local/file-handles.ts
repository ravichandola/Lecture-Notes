const DB_NAME = 'notestream-local-handles';
const STORE_NAME = 'handles';

let connection: Promise<IDBDatabase> | undefined;

function openHandlesDb(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => {
    connection = undefined;
    throw error;
  });
  return connection;
}

export async function saveLocalFileHandle(videoId: string, handle: FileSystemFileHandle): Promise<void> {
  try {
    const db = await openHandlesDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.onabort = () => reject(tx.error ?? new Error('Could not save file handle.'));
      tx.oncomplete = () => resolve();
      tx.objectStore(STORE_NAME).put(handle, videoId);
    });
  } catch {
    // Handle persistence is an enhancement; manual file re-selection still works.
  }
}

export async function readLocalFileHandle(videoId: string): Promise<FileSystemFileHandle | null> {
  try {
    const db = await openHandlesDb();
    return await new Promise<FileSystemFileHandle | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      tx.onabort = () => reject(tx.error ?? new Error('Could not read file handle.'));
      const req = tx.objectStore(STORE_NAME).get(videoId);
      tx.oncomplete = () => resolve((req.result as FileSystemFileHandle | undefined) ?? null);
    });
  } catch {
    return null;
  }
}

export async function deleteLocalFileHandle(videoId: string): Promise<void> {
  try {
    const db = await openHandlesDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.onabort = () => reject(tx.error ?? new Error('Could not remove file handle.'));
      tx.oncomplete = () => resolve();
      tx.objectStore(STORE_NAME).delete(videoId);
    });
  } catch {
    // Ignore handle cleanup failures.
  }
}
