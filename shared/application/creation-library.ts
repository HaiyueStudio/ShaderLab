import type { ArchiveBackend, ArchiveTransaction } from '../ports/archive.js';
import {
  validateCreation,
  parseCreationBundle,
  creationBundle,
  MAX_CREATIONS,
  type CreationItem,
} from '../domain/creationLibrary.js';
import { BUILTIN_CREATIONS } from '../domain/creationSeeds.js';

const prefix = 'creation:item:';
const seeds = new Map(BUILTIN_CREATIONS.map((item) => [item.id, item]));

async function readItem(tx: ArchiveTransaction, id: string) {
  let raw: unknown;
  try {
    raw = await tx.get(prefix + id);
  } catch (error) {
    // Native JSON parsing can fail on an individual record. I/O failures must abort the transaction.
    if (error instanceof SyntaxError) return;
    throw error;
  }
  try {
    const value = validateCreation(raw);
    if (value.id === id) return value;
  } catch {
    /* Keep the invalid record in place until explicitly discarded. */
  }
}

async function scan(tx: ArchiveTransaction) {
  const all = new Map(BUILTIN_CREATIONS.map((item) => [item.id, validateCreation(item)]));
  const unreadable = new Set<string>();
  for (const key of await tx.keys()) {
    if (!key.startsWith(prefix)) continue;
    const id = key.slice(prefix.length);
    const item = await readItem(tx, id);
    if (item) all.set(id, item);
    else unreadable.add(id);
  }
  return { all, unreadable };
}

function matchesSeed(item: CreationItem) {
  const seed = seeds.get(item.id);
  return seed && JSON.stringify({ ...item, favorite: seed.favorite }) === JSON.stringify(seed);
}

function pack(all: Map<string, CreationItem>) {
  const custom: CreationItem[] = [],
    favorites: string[] = [];
  for (const item of all.values()) {
    if (!matchesSeed(item)) custom.push(item);
    else if (item.favorite) favorites.push(item.id);
  }
  if (custom.length > MAX_CREATIONS)
    throw Error('自定义素材最多 200 项，请先删除部分素材 / Library full, remove some assets first');
  return creationBundle(custom, favorites);
}

/** Shares the archive transaction boundary, with a disjoint namespace. */
export class CreationLibrary {
  constructor(
    private readonly backend: ArchiveBackend,
    private readonly id: () => string,
  ) {}

  inspect() {
    return this.backend.run(async (tx) => {
      const { all, unreadable } = await scan(tx);
      return { items: [...all.values()], unreadable: [...unreadable] };
    });
  }
  async list() {
    return (await this.inspect()).items;
  }

  async save(item: CreationItem) {
    const value = validateCreation(item);
    await this.backend.run(async (tx) => {
      const { all, unreadable } = await scan(tx);
      if (unreadable.has(value.id)) throw Error('该素材损坏，请先处理损坏记录 / Unreadable asset');
      all.set(value.id, value);
      pack(all);
      await tx.set(prefix + value.id, value);
    });
  }

  async remove(id: string) {
    if (seeds.has(id)) throw Error('内置素材可以取消收藏 / Built-in assets can be unfavorited');
    await this.backend.run((tx) => tx.remove(prefix + id));
  }

  async discardUnreadable(ids: readonly string[]) {
    await this.backend.run(async (tx) => {
      const { unreadable } = await scan(tx);
      for (const id of ids) if (unreadable.has(id)) await tx.remove(prefix + id);
    });
  }

  export() {
    return this.backend.run(async (tx) => pack((await scan(tx)).all));
  }

  async import(source: string) {
    const bundle = parseCreationBundle(source);
    return this.backend.run(async (tx) => {
      const { all, unreadable } = await scan(tx);
      let added = 0,
        skipped = 0,
        conflicts = 0;
      const pending = new Map<string, CreationItem>();
      const favoriteIds = new Set(bundle.builtinFavorites);
      const reserved = new Set([...all.keys(), ...unreadable, ...bundle.items.map((item) => item.id)]);
      for (const item of bundle.items) {
        let value = item;
        const previous = all.get(item.id);
        // Legacy v1 exports also included the full built-in catalog.
        if (matchesSeed(item)) {
          if (item.favorite) favoriteIds.add(item.id);
          skipped++;
          continue;
        }
        if (previous && JSON.stringify(previous) === JSON.stringify(item)) {
          skipped++;
          continue;
        }
        if (previous || unreadable.has(item.id)) {
          let id = this.id();
          for (let tries = 0; reserved.has(id); tries++) {
            if (tries > 20) throw Error('无法生成素材 ID / Cannot allocate asset ID');
            id = this.id();
          }
          reserved.add(id);
          value = validateCreation({ ...item, id, name: (item.name + ' · Imported').slice(0, 120) });
          conflicts++;
        }
        all.set(value.id, value);
        pending.set(value.id, value);
        added++;
      }
      for (const id of favoriteIds) {
        const previous = all.get(id);
        if (!previous || previous.favorite || unreadable.has(id) || !matchesSeed(previous)) continue;
        const value = { ...previous, favorite: true };
        all.set(id, value);
        pending.set(id, value);
      }
      pack(all);
      for (const value of pending.values()) await tx.set(prefix + value.id, value);
      return { added, skipped, conflicts };
    });
  }
}
