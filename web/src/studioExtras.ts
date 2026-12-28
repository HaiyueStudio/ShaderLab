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

export type Take = { id: string; name: string; track: import('./studioInput.js').StudioInput['track'] };
export function updateTakes(id: string, change: (list: Take[]) => Take[]) {
  return withStudioLock(id, () =>
    transaction('readwrite', (store) => {
      const key = 'takes:' + id,
        read = store.get(key);
      let list: Take[] = [];
      read.onsuccess = () => {
        list = change(read.result ?? []);
        store.put(list, key);
      };
      return () => list;
    }),
  );
}
// Called under the project lock. Both attachments are deleted atomically.
export function deleteStudioExtras(id: string) {
  return transaction('readwrite', (store) => {
    store.delete('scene:' + id);
    store.delete('scene-draft:' + id);
    store.delete('input:' + id);
    store.delete('takes:' + id);
    for (const prefix of ['png-queue:', 'png-queue-source:', 'media-queue:', 'media-queue-source:'])
      store.delete(prefix + id);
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

export async function copyStudioExtras(from: string, to: string, scene?: unknown, track?: unknown) {
  const [saved, input] = await Promise.all([
    scene ?? studioExtra('scene:' + from),
    track ?? studioExtra('input:' + from),
  ]);
  return transaction('readwrite', (store) => {
    if (saved) store.add(saved, 'scene:' + to);
    if (input) store.add(input, 'input:' + to);
    return () => ({ scene: saved as { saved?: unknown; model?: unknown; sky?: unknown }, track: input });
  });
}
export function publishScene(id: string, snapshot: unknown) {
  return transaction('readwrite', (store) => {
    store.put(snapshot, 'scene:' + id);
    store.delete('scene-draft:' + id);
    return () => undefined;
  });
}

// Keep pending jobs and their immutable source in one IndexedDB transaction.
// A version guard prevents a stale window replacing another window's queue.
export function loadQueue<J, S>(id: string, key: string) {
  return withStudioLock(id, () =>
    transaction('readonly', (store) => {
      const list = store.get(key),
        snapshot = store.get(key.replace(':', '-source:'));
      return () => ({
        jobs: list.result?.jobs as J[] | undefined,
        version: list.result?.version as string | undefined,
        source: snapshot.result as S | undefined,
      });
    }),
  );
}
export function saveQueue(id: string, key: string, version: string | undefined, jobs: unknown[], source: unknown) {
  return withStudioLock(id, async () => {
    const next = jobs.length ? crypto.randomUUID() : undefined;
    const changed = await transaction('readwrite', (store) => {
      const read = store.get(key);
      const snapshot = key.replace(':', '-source:');
      let ok = false;
      read.onsuccess = () => {
        if (read.result?.version !== version) return;
        if (jobs.length) {
          store.put(source, snapshot);
          store.put({ version: next, jobs }, key);
        } else {
          store.delete(key);
          store.delete(snapshot);
        }
        ok = true;
      };
      return () => ok;
    });
    if (!changed) throw Error('其他窗口已调整队列，请重新打开面板');
    return next;
  });
}
