// Structured cloning keeps binary scene assets and typed input snapshots out of localStorage.
async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => () => T): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('shaderlab.studio', 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore('items');
    request.onsuccess = () => (blocked ? request.result.close() : resolve(request.result));
    request.onblocked = () => {
      blocked = true;
      reject(Error('Studio database is blocked'));
    };
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('items', mode);
      tx.onabort = () => reject(tx.error ?? Error('Studio transaction aborted'));
      try {
        const result = run(tx.objectStore('items'));
        tx.oncomplete = () => resolve(result());
      } catch (e) {
        tx.abort();
        reject(e);
      }
    });
  } finally {
    db.close();
  }
}

// Serialize cleanup and new writes across tabs while the archive is checked.
export function withStudioLock<T>(id: string, run: () => Promise<T>): Promise<T> {
  return globalThis.navigator?.locks ? navigator.locks.request('shaderlab.studio.' + id, run) : run();
}
export function studioExtra<T>(key: string, value?: T): Promise<T | undefined> {
  if (value === undefined)
    return transaction('readonly', (store) => {
      const request = store.get(key);
      return () => request.result;
    });
  return withStudioLock(key.slice(key.indexOf(':') + 1), () =>
    transaction('readwrite', (store) => {
      if (value === null) store.delete(key);
      else store.put(value, key);
      return () => value;
    }),
  );
}

// Called under the project lock. Both attachments are deleted atomically.
export function deleteStudioExtras(id: string) {
  return transaction('readwrite', (store) => {
    store.delete('scene:' + id);
    store.delete('input:' + id);
    return () => undefined;
  });
}

// The studio database cannot join the archive transaction. A replay after a
// crash between commits must preserve the first write (and any newer edits).
export function restoreStudioExtra(key: string, value: unknown) {
  return withStudioLock(key.slice(key.indexOf(':') + 1), () =>
    transaction('readwrite', (store) => {
      const existing = store.getKey(key);
      existing.onsuccess = () => {
        if (existing.result === undefined) store.add(value, key);
      };
      return () => undefined;
    }),
  );
}
