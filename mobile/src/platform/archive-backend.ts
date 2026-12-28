import { File, Folder, path, isAndroid, getFileAccess } from '@nativescript/core';
import type { ArchiveBackend, ArchiveTransaction } from '../../../shared/dist/ports/archive.js';

type Slot = 'json' | 'slot';
const pending = new Map<string, Promise<void>>();

/** Stage into inactive slots, then publish the entire transaction by replacing one index. */
export class NativeArchiveBackend implements ArchiveBackend {
  private swept = false;
  constructor(private readonly folder: Folder) {}

  private file(key: string, slot: Slot) {
    return path.join(this.folder.path, encodeURIComponent(key) + '.' + slot);
  }

  private async replace(file: string, encoded: string) {
    if (isAndroid) {
      const temporary = file + '.pending';
      try {
        await File.fromPath(temporary).writeText(encoded);
        if (!new java.io.File(temporary).renameTo(new java.io.File(file)))
          throw Error('无法原子保存作品；旧版本仍已保留。');
      } finally {
        await this.reclaim(temporary);
      }
    } else {
      const error = new interop.Reference<NSError>();
      if (
        !NSString.stringWithString(encoded).writeToFileAtomicallyEncodingError(file, true, NSUTF8StringEncoding, error)
      )
        throw Error(String(error.value?.localizedDescription ?? '无法保存作品。'));
    }
  }

  private async reclaim(file: string) {
    try {
      if (File.exists(file)) await File.fromPath(file).remove();
    } catch {
      // Unpublished files are invisible. Retry maintenance on a later operation.
      this.swept = false;
    }
  }

  private async loadIndex(file: string) {
    const index = new Map<string, Slot>();
    const legacy = !File.exists(file);
    if (!legacy) {
      const entries: unknown = JSON.parse(await File.fromPath(file).readText());
      if (!Array.isArray(entries)) throw Error('归档索引无效。');
      for (const entry of entries) {
        if (
          !Array.isArray(entry) ||
          entry.length !== 2 ||
          typeof entry[0] !== 'string' ||
          !['json', 'slot'].includes(entry[1]) ||
          index.has(entry[0])
        )
          throw Error('归档索引无效。');
        index.set(entry[0], entry[1]);
      }
    }
    if (legacy || !this.swept) {
      const files = await this.folder.getEntities();
      this.swept = true;
      for (const entity of files) {
        if (!(entity instanceof File)) continue;
        const match = /^(.*)\.(json|slot)(\.pending)?$/.exec(entity.name);
        if (!match) continue;
        const key = decodeURIComponent(match[1]!);
        const slot = match[2] as Slot;
        if (legacy && slot === 'json' && !match[3]) index.set(key, slot);
        else if (match[3] || slot !== index.get(key)) await this.reclaim(entity.path);
      }
      await this.reclaim(file + '.pending');
    }
    return index;
  }

  run<T>(operation: (tx: ArchiveTransaction) => Promise<T>): Promise<T> {
    // Serialize all gallery/editor instances sharing this directory.
    const root = this.folder.path;
    const task = (pending.get(root) ?? Promise.resolve()).then(async () => {
      const manifest = path.join(root, 'archive.index');
      const index = await this.loadIndex(manifest);
      const writes = new Map<string, unknown>(),
        removed = new Set<string>();
      const result = await operation({
        get: async (key) => {
          if (removed.has(key)) return undefined;
          if (writes.has(key)) return writes.get(key);
          const slot = index.get(key);
          if (!slot) return undefined;
          const file = this.file(key, slot);
          if (!File.exists(file)) throw Error('归档文件缺失。');
          if(key.startsWith('binary:'))return getFileAccess().readBufferAsync(file);
          return JSON.parse(await File.fromPath(file).readText());
        },
        set: async (key, value) => {
          writes.set(key, value);
          removed.delete(key);
        },
        remove: async (key) => {
          writes.delete(key);
          removed.add(key);
        },
        keys: async () => [...new Set([...index.keys(), ...writes.keys()])].filter((key) => !removed.has(key)),
      });
      if (!writes.size && !removed.size) return result;
      const staged: string[] = [],
        obsolete: string[] = [];
      try {
        for (const key of [...writes.keys(), ...removed]) {
          const previous = index.get(key);
          if (previous) obsolete.push(this.file(key, previous));
          if (removed.has(key)) {
            index.delete(key);
            continue;
          }
          // Keep the legacy .json scan unchanged until the first index is published.
          const slot = previous === 'slot' ? 'json' : 'slot';
          const file = this.file(key, slot);
          staged.push(file);
          const value=writes.get(key);
          if(key.startsWith('binary:')){
            if(!(value instanceof ArrayBuffer))throw Error('无效二进制附件');
            // The slot is invisible until the index commit. Verify the native
            // writer finished before publishing the project and its references.
            await getFileAccess().writeBufferAsync(file,value);
            if(File.fromPath(file).size!==value.byteLength)throw Error('附件写入不完整');
          }else await this.replace(file, JSON.stringify(value));
          index.set(key, slot);
        }
        await this.replace(manifest, JSON.stringify([...index]));
      } catch (error) {
        for (const file of staged) await this.reclaim(file);
        throw error;
      }
      for (const file of obsolete) await this.reclaim(file);
      return result;
    });
    const done = task.then(
      () => {},
      () => {},
    );
    pending.set(root, done);
    void done.then(() => {
      if (pending.get(root) === done) pending.delete(root);
    });
    return task;
  }
}
