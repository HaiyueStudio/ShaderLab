import { publishScene, copyStudioExtras, deleteStudioExtras, withStudioLock } from './studioExtras.js';
import type { ShaderProject, CodeId } from './model.js';
import { ProjectArchive, type VersionReason } from '../../shared/dist/application/project-archive.js';
import type { ArchiveTransaction } from '../../shared/dist/ports/archive.js';
import { CreationLibrary } from '../../shared/dist/application/creation-library.js';
const cleanupPrefix = 'purge-studio:';
export interface GalleryItem {
  project: ShaderProject;
  thumbnail: string;
  savedAt: string;
}
export class GalleryStore {
  private connection: Promise<IDBDatabase> | undefined;
  private migration: Promise<void> | undefined;
  readonly archive: ProjectArchive;
  readonly creations: CreationLibrary;
  constructor() {
    const backend = {
      onPurge: (tx: ArchiveTransaction, id: string) => tx.set(cleanupPrefix + id, crypto.randomUUID()),
      run: <T>(operation: (tx: ArchiveTransaction) => Promise<T>) => this.transaction(operation),
      read: <T>(operation: (tx: Pick<ArchiveTransaction, 'get' | 'keys'>) => Promise<T>) =>
        this.transaction(operation, 'readonly'),
    };
    this.archive = new ProjectArchive(backend, {
      ids: { next: () => crypto.randomUUID() },
      clock: { nowISO: () => new Date().toISOString() },
    });
    this.creations = new CreationLibrary(backend, () => crypto.randomUUID());
  }
  private db() {
    return (this.connection ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('haiyue.shader-editor.v1', 2);
      let blocked = false;
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'project.id' });
        if (!db.objectStoreNames.contains('archive')) db.createObjectStore('archive');
      };
      request.onsuccess = () => {
        if (blocked) {
          request.result.close();
          return;
        }
        request.result.onversionchange = () => {
          request.result.close();
          this.connection = undefined;
        };
        resolve(request.result);
      };
      request.onerror = () => {
        this.connection = undefined;
        reject(request.error);
      };
      request.onblocked = () => {
        blocked = true;
        this.connection = undefined;
        reject(Error('请关闭其他旧版 ShaderLab 页面后重试存储升级。'));
      };
    }));
  }
  restoreTransaction<T>(operation: (tx: ArchiveTransaction) => Promise<T>) {
    return this.transaction(operation);
  }
  private async transaction<T>(
    operation: (tx: ArchiveTransaction) => Promise<T>,
    mode: IDBTransactionMode = 'readwrite',
  ): Promise<T> {
    const db = await this.db();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction('archive', mode),
        store = tx.objectStore('archive');
      let result: T, error: unknown;
      const request = <V>(req: IDBRequest<V>) =>
        new Promise<V>((resolve, reject) => {
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      tx.oncomplete = () => resolve(result);
      tx.onabort = tx.onerror = () => reject(error ?? tx.error ?? Error('本地存储事务失败。'));
      void operation({
        get: (key) => request(store.get(key)),
        set: async (key, value) => {
          await request(store.put(value, key));
        },
        remove: async (key) => {
          await request(store.delete(key));
        },
        keys: async () => (await request(store.getAllKeys())).map(String),
      }).then(
        (value) => {
          result = value;
        },
        (failure) => {
          error = failure;
          try {
            tx.abort();
          } catch {
            reject(failure);
          }
        },
      );
    });
  }
  // A crash between databases leaves the ticket intact. Never acknowledge another deletion.
  async retryStudioCleanup() {
    // Restrict startup work to purge tickets, independent of asset and history counts.
    const db = await this.db();
    const keys = await new Promise<string[]>((resolve, reject) => {
      const store = db.transaction('archive', 'readonly').objectStore('archive');
      const request = store.getAllKeys(IDBKeyRange.bound(cleanupPrefix, cleanupPrefix + '\uffff'));
      request.onsuccess = () => resolve(request.result.map(String));
      request.onerror = () => reject(request.error);
    });
    const failed: string[] = [];
    for (const key of keys) {
      if (!key.startsWith(cleanupPrefix)) continue;
      const id = key.slice(cleanupPrefix.length);
      try {
        await withStudioLock(id, async () => {
          const ticket = await this.transaction(async (tx) => {
            const pending = await tx.get(key);
            if (!pending) return;
            if ((await tx.get('record:' + id)) !== undefined) {
              await tx.remove(key);
              return;
            }
            return pending;
          });
          if (!ticket) return;
          await deleteStudioExtras(id);
          localStorage.removeItem('shaderlab.scene.' + id);
          await this.transaction(async (tx) => {
            if ((await tx.get(key)) === ticket) await tx.remove(key);
          });
        });
      } catch {
        failed.push(id);
      }
    }
    return failed;
  }
  // Called with the studio lock held. A crash before acknowledgement leaves
  // a durable ticket pointing at the already committed archive snapshot.
  async syncScene(id:string){
    const key='sync-scene:'+id;
    const ticket=await this.transaction(tx=>tx.get(key),'readonly');
    if(!ticket)return;
    const {saved,sky,model}=await this.archive.versionFiles(id);
    if(saved)await publishScene(id,{saved,sky,model});
    await this.transaction(async tx=>{if(await tx.get(key)===ticket)await tx.remove(key)});
  }
  ready() {
    return (this.migration ??= (async () => {
      if (await this.transaction((tx) => tx.get('migrated'))) return;
      const db = await this.db();
      const legacy = await new Promise<GalleryItem[]>((resolve, reject) => {
        const request = db.transaction('projects').objectStore('projects').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      for (const item of legacy) {
        const exists = await this.transaction((tx) => tx.get('record:' + item.project.id));
        if (!exists) await this.archive.save(item.project, item.thumbnail);
      }
      await this.transaction((tx) => tx.set('migrated', true));
    })()
      .then(async () => {
        await this.retryStudioCleanup();
        const db=await this.db();
        const prefix='sync-scene:';
        const keys=await new Promise<IDBValidKey[]>((resolve,reject)=>{
          const request=db.transaction('archive').objectStore('archive').getAllKeys(IDBKeyRange.bound(prefix,prefix+'\uffff'));
          request.onsuccess=()=>resolve(request.result);
          request.onerror=()=>reject(request.error);
        });
        for(const key of keys){
          const id=String(key).slice(prefix.length);
          await withStudioLock(id,()=>this.syncScene(id));
        }
      })
      .catch((error) => {
        this.migration = undefined;
        throw error;
      }));
  }
  async list() {
    await this.ready();
    return this.archive.list();
  }
  async listSummaries() {
    await this.ready();
    return this.archive.listSummaries();
  }
  async loadWork(id: string) {
    await this.ready();
    return this.archive.loadWork(id);
  }
  async save(project: ShaderProject, thumbnail?: string) {
    await this.ready();
    await this.archive.save(project, thumbnail);
  }
  async copyWork(from: string, copy: ShaderProject, thumbnail?: string, scene?: unknown, track?: unknown) {
    await this.ready();
    if (from === copy.id) throw Error('副本需要独立 ID');
    const attachments=await copyStudioExtras(from, copy.id, scene, track);
    try {
      return await this.archive.saveChecked(copy, null, thumbnail,undefined,false,{...attachments.scene,track:attachments.track??[]});
    } catch (error) {
      await deleteStudioExtras(copy.id);
      throw error;
    }
  }
  async delete(id: string) {
    await this.ready();
    await this.archive.remove(id);
  }
  async draft(project: ShaderProject, pass: CodeId, owner?: string, base?: string | null, scene = false) {
    await this.ready();
    await this.archive.draft(project, pass, owner, base, scene);
  }
  showLayouts?:()=>void;
  snapshotFiles?:(id:string)=>Promise<import('../../shared/dist/application/project-archive.js').VersionFiles|undefined>;
  async checkpoint(project: ShaderProject, reason: VersionReason, pass: CodeId) {
    await this.ready();
    await this.archive.checkpoint(project, reason, pass,undefined,await this.snapshotFiles?.(project.id));
  }
  async close() {
    if (this.connection) (await this.connection).close();
    this.connection = undefined;
  }
}
