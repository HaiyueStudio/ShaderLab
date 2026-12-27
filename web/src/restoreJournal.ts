import { ProjectArchive } from '../../shared/dist/application/project-archive.js';
import { CreationLibrary } from '../../shared/dist/application/creation-library.js';
import type { ArchiveBackend } from '../../shared/dist/ports/archive.js';
import type { GalleryStore } from './storage.js';
import { withStudioLock } from './studioExtras.js';

type Write = (archive: ProjectArchive, library: CreationLibrary) => Promise<unknown>;
export type RestoreStep = {
  label: string;
  // Read files and commit idempotent writes in other stores outside IDB.
  prepare: (ids: Map<string, string>) => Promise<Write | void>;
};
type Journal = { ids: [string, string][]; total: number; run: string; created?: string; files?: string[] };
type Store = Pick<GalleryStore, 'restoreTransaction'>;

const prefix = 'restore:v1:';
export async function restoreTasks(store: Store) {
  return store.restoreTransaction(async (tx) => {
    const tasks = [];
    for (const position of await tx.keys()) {
      if (!position.startsWith(prefix) || !position.endsWith(':cursor')) continue;
      const key = position.slice(0, -7);
      const plan = (await tx.get(key)) as Journal | undefined;
      const marker = (await tx.get(position)) as { index: number; next?: string };
      if (plan)
        tasks.push({
          digest: key.slice(prefix.length),
          run: plan.run,
          count: plan.ids.length,
          created: plan.created,
          files: plan.files,
          next: marker.next,
          progress: marker.index + ' / ' + plan.total,
        });
    }
    return tasks;
  });
}
export async function pendingRestores(store: Store) {
  return (await restoreTasks(store)).map((t) => t.progress);
}
export function abandonRestore(store: Store, digest: string, run: string, trash: boolean) {
  const key = prefix + digest;
  return withStudioLock(key, () =>
    store.restoreTransaction(async (tx) => {
      const plan = (await tx.get(key)) as Journal | undefined;
      if (!plan || plan.run !== run) throw Error('任务已更新，请重新打开');
      if (trash) {
        const archive = transactionServices(tx).archive;
        for (const [, id] of plan.ids) await archive.remove(id);
      }
      await tx.remove(key);
      await tx.remove(key + ':cursor');
    }),
  );
}
function transactionServices(tx: import('../../shared/dist/ports/archive.js').ArchiveTransaction) {
  const backend: ArchiveBackend = { run: (op) => op(tx) };
  const next = () => crypto.randomUUID();
  return {
    archive: new ProjectArchive(backend, { ids: { next }, clock: { nowISO: () => new Date().toISOString() } }),
    library: new CreationLibrary(backend, next),
  };
}
export function runRestore(
  store: Store,
  digest: string,
  sourceIds: string[],
  steps: RestoreStep[],
  summary: string,
  progress?: (message: string) => void,
  files: string[] = [],
  restored?: (ids: string[]) => void,
) {
  const key = prefix + digest,
    position = key + ':cursor';
  return withStudioLock(key, async () => {
    const { journal, marker, done } = await store.restoreTransaction(async (tx) => ({
      journal: (await tx.get(key)) as Journal | undefined,
      marker: (await tx.get(position)) as { run: string; index: number } | undefined,
      done: (await tx.get('restore:last')) === digest,
    }));
    const total = steps.length;
    const start = marker?.index ?? 0;
    if (
      journal &&
      (journal.total !== total ||
        journal.run !== marker?.run ||
        !Number.isInteger(start) ||
        start < 0 ||
        start >= total)
    )
      throw Error('备份恢复进度不匹配');
    const question = journal
      ? '继续上次恢复？已完成 ' + start + ' / ' + total
      : done
        ? '这套备份已恢复过，仍要创建新副本？'
        : '确认恢复备份？';
    if (!confirm(question + '\n' + summary)) return;
    const plan: Journal = journal ?? {
      ids: sourceIds.map((id) => [id, crypto.randomUUID()]),
      total,
      run: crypto.randomUUID(),
      created: new Date().toISOString(),
      files,
    };
    const ids = new Map(plan.ids);
    if (sourceIds.some((id) => !ids.has(id))) throw Error('恢复映射不完整');
    if (!journal)
      await store.restoreTransaction(async (tx) => {
        if (await tx.get(key)) throw Error('其他窗口已开始恢复');
        await tx.set(key, plan);
        await tx.set(position, { run: plan.run, index: 0, total, next: steps[0]?.label });
      });
    for (let index = start; index < total; index++) {
      const step = steps[index]!;
      progress?.('正在恢复 ' + (index + 1) + ' / ' + total + ' · ' + step.label);
      try {
        const write = await step.prepare(ids);
        await store.restoreTransaction(async (tx) => {
          const current = (await tx.get(position)) as typeof marker;
          if (current?.run !== plan.run || current.index !== index) throw Error('其他窗口已更新恢复进度');
          if (write) {
            // Nested archive/library operations share the cursor's transaction.
            const { archive, library } = transactionServices(tx);
            await write(archive, library);
          }
          if (index + 1 < total)
            await tx.set(position, { run: plan.run, index: index + 1, total, next: steps[index + 1]?.label });
          else {
            await tx.remove(key);
            await tx.remove(position);
            await tx.set('restore:last', digest);
          }
        });
      } catch (error) {
        const finished = [...new Set(steps.slice(0, index).map((s) => s.label.split('/')[0]))].join('、');
        throw Error(
          '恢复中断，已完成 ' +
            index +
            ' / ' +
            total +
            ' ' +
            finished +
            '。请重新选择原分包继续。失败项 ' +
            step.label +
            ' · ' +
            String(error),
        );
      }
    }
    restored?.([...ids.values()]);
    return ids.size;
  });
}
