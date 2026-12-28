import {
  ApplicationSettings,
  knownFolders,
  path,
  File,
  Switch,
  GridLayout,
  Dialogs,
  type Page,
} from '@nativescript/core';
import { transferPath, withTransfer } from './temporary';
import { readBundle, writeBundle } from './library-io';
import { validateAttachments, PACK_LIMIT } from '../library-pack';
import { pickFile, shareFile } from '../files';
import type { MobileProjects } from '../storage';
import { action, body, panel, text } from './product-tools';
import type { Job } from './delivery';
import { markRun } from './performance';

const mb = (n: number) => (n / 1048576).toFixed(1) + ' MiB';
export async function shareBundle(store: MobileProjects, ids?: string[]) {
  await store.ready();
  const pack = await store.archive.bundle(ids);
  await withTransfer(transferPath('ShaderLab-' + Date.now() + '.hybackup'), async (file) => {
    await writeBundle(file, pack);
    await shareFile(file);
  });
}
export async function restoreBundle(file: string, store: MobileProjects) {
  if (File.fromPath(file).size > PACK_LIMIT) throw Error('工程包超过 128 MiB');
  await store.ready();
  const { records, entries } = readBundle(file);
  if (
    !(await Dialogs.confirm({
      title: '恢复 ' + records.length + ' 个作品记录？',
      message:
        records
          .slice(0, 6)
          .map((r) => String((r as { name?: string })?.name ?? '').slice(0, 60))
          .join('\n') +
        '\n' +
        mb(File.fromPath(file).size) +
        ' · ' +
        entries.size +
        ' 份附件\n' +
        '将以新编号导入，保留原作品。仅打开你信任的备份。恢复后首次打开将暂停预览。',
      okButtonText: '恢复',
      cancelButtonText: '取消',
    }))
  )
    return 0;
  const ids = await store.archive.importBundle(records, entries, validateAttachments);
  for (const id of ids) markRun(id, true);
  return ids.length;
}
const autoKey = 'library.daily',
  stamp = 'library.lastBackup';
let writing = false;
const localFile = (slot: number) => path.join(knownFolders.documents().path, 'library-' + slot + '.hybackup');
export async function dailyBackup(store: MobileProjects, force = false) {
  if (writing) throw Error('备份写入中');
  if (
    !force &&
    (!ApplicationSettings.getBoolean(autoKey, false) || Date.now() - ApplicationSettings.getNumber(stamp, 0) < 86400000)
  )
    return;
  writing = true;
  try {
    const slot = 1 - ApplicationSettings.getNumber('library.slot', 0);
    const output = localFile(slot);
    if (File.exists(output)) await File.fromPath(output).remove();
    await writeBundle(output, await store.archive.bundle());
    ApplicationSettings.setNumber('library.slot', slot);
    ApplicationSettings.setNumber(stamp, Date.now());
  } finally {
    writing = false;
  }
}
export async function manageLibrary(page: Page, store: MobileProjects, refresh: () => Promise<void>) {
  await store.ready();
  const archive = store.archive,
    ui = body(),
    note = text(''),
    status = text(''),
    list = body();
  let closed = false,
    busy = false;
  panel(page, '作品管理与备份', ui, () => (closed = true));
  ui.addChild(status);
  ui.addChild(note);
  const ids = new Set<string>();
  const label = text('');
  ui.addChild(label);
  const update = () => (label.text = '已选择 ' + ids.size + ' 个作品');
  type Row = Awaited<ReturnType<typeof store.listSummaries>>['works'][number];
  let items: Row[] = [];
  async function reload() {
    const [works, stats, jobs, storage] = await Promise.all([
      store.listSummaries(),
      archive.maintenance(),
      store.exports.run(async (tx) => ((await tx.get('jobs')) as Job[] | undefined) ?? []),
      store.usage(),
    ]);
    if (closed) return;
    const results = jobs
      .filter((j) => j.file && File.exists(j.file))
      .reduce((n, j) => n + File.fromPath(j.file!).size, 0);
    status.text =
      '作品与历史 ' +
      mb(storage.archive) +
      ' · 导出任务 ' +
      mb(storage.jobs + results) +
      '\n' +
      works.works.length +
      ' 个作品 · ' +
      stats.items.filter((v) => v.draft).length +
      ' 份草稿 · ' +
      stats.items.filter((v) => v.deletedAt).length +
      ' 项回收站';
    items = works.works;
    ids.clear();
    update();
    list.removeChildren();
    for (const { project: p } of items) {
      const row = new GridLayout();
      row.columns = '*,auto';
      const name = text(p.name + (p.library?.folder ? ' · ' + p.library.folder : ''));
      name.verticalAlignment = 'middle';
      row.addChild(name);
      const toggle = new Switch();
      toggle.accessibilityLabel = '选择 ' + p.name;
      GridLayout.setColumn(toggle, 1);
      toggle.on('checkedChange', () => {
        if (toggle.checked) ids.add(p.id);
        else ids.delete(p.id);
        update();
      });
      row.addChild(toggle);
      list.addChild(row);
    }
    list.addChild(text('导出中心', 'section'));
    if (!jobs.length) list.addChild(text('暂无任务。可在工作台的导出队列中添加任务。'));
    for (const j of jobs) {
      list.addChild(text(j.name + ' · ' + j.kind + ' · ' + j.state));
      if (j.file && File.exists(j.file)) {
        const f = j.file;
        action(list, '分享结果 · ' + mb(File.fromPath(f).size), () => shareFile(f), note);
      }
    }
  }
  const add = (title: string, run: () => Promise<void>) =>
    action(
      ui,
      title,
      async () => {
        if (busy) return;
        busy = true;
        note.text = '处理中…';
        try {
          await run();
          if (note.text === '处理中…') note.text = '';
        } finally {
          busy = false;
        }
      },
      note,
    );
  const selected = () => {
    const rows = items.filter((p) => ids.has(p.project.id));
    if (!rows.length) throw Error('请先选择作品');
    return rows;
  };
  ui.addChild(
    text(
      '完整工程包包含工程及历史版本、草稿、纹理、模型、环境与录制。整库还包含回收站。单包上限 128 MiB，可分批导出。通过系统文件面板保存到本机或 iCloud Drive。',
      'muted',
    ),
  );
  const daily = new Switch();
  daily.checked = ApplicationSettings.getBoolean(autoKey, false);
  daily.on('checkedChange', () => ApplicationSettings.setBoolean(autoKey, daily.checked));
  ui.addChild(text('每天进入作品库后自动备份一次 · 本机轮换保留两份，卸载会丢失'));
  ui.addChild(daily);
  const last = ApplicationSettings.getNumber(stamp, 0);
  if (last) ui.addChild(text('最近本机备份 · ' + new Date(last).toLocaleString()));
  add('立即备份到本机', async () => {
    await dailyBackup(store, true);
    note.text = '已写入本机备份';
  });
  add('恢复最近本机备份', async () => {
    const file = localFile(ApplicationSettings.getNumber('library.slot', 0));
    if (!File.exists(file) || !ApplicationSettings.getNumber(stamp, 0)) throw Error('暂无本机备份');
    if (await restoreBundle(file, store)) {
      await refresh();
      await reload();
    }
  });
  add('整库备份', () => shareBundle(store));
  add('备份选中作品', () =>
    shareBundle(
      store,
      selected().map((p) => p.project.id),
    ),
  );
  add('从工程包恢复', async () => {
    const file = await pickFile('backup');
    if (!file) return;
    const count = await withTransfer(file, async (path) => (closed ? 0 : restoreBundle(path, store)));
    if (closed) return;
    if (count) {
      note.text = '已恢复 ' + count + ' 个记录';
      await refresh();
      await reload();
    }
  });
  add('批量移动到文件夹', async () => {
    const rows = selected(),
      answer = await Dialogs.prompt({
        title: '文件夹名称 · 留空移至根目录',
        defaultText: '',
        okButtonText: '移动',
        cancelButtonText: '取消',
      });
    if (!answer.result || closed) return;
    try {
      for (const { project: p } of rows)
        await archive.organize(p.id, p.library, {
          tags: [],
          favorite: false,
          ...p.library,
          folder: answer.text.trim(),
        });
    } finally {
      await refresh();
      await reload();
    }
  });
  add('移到回收站', async () => {
    const rows = selected();
    if (!(await Dialogs.confirm('将选中的 ' + rows.length + ' 个作品移至回收站？')) || closed) return;
    try {
      for (const { project: p } of rows) await store.remove(p.id);
    } finally {
      await refresh();
      await reload();
    }
  });
  add('清理未固定的历史版本', async () => {
    const chosen = selected(),
      stats = await archive.maintenance(),
      rows = stats.items.filter((i) => chosen.some((v) => v.project.id === i.id)),
      n = rows.reduce((sum, v) => sum + v.history.length, 0);
    if (
      n &&
      !closed &&
      (await Dialogs.confirm({
        title: '永久删除 ' + n + ' 个版本？',
        message: '保留正式版、草稿和固定的版本。建议先备份。',
        okButtonText: '永久删除',
        cancelButtonText: '取消',
      }))
    ) {
      await archive.cleanup(rows, 'history');
      await reload();
    }
  });
  ui.addChild(list);
  try {
    await reload();
  } catch (e) {
    note.text = String(e);
  }
}
