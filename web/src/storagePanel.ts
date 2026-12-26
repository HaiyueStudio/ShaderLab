import { pendingRestores } from './restoreJournal.js';
import { studioExtra } from './studioExtras.js';
import type { GalleryStore } from './storage.js';
import { button, dialog } from './recovery.js';
import { FrameArchive } from '../../shared/dist/domain/sharing.js';
import { LEARNING_STORAGE } from '../../shared/dist/domain/learning.js';
import { localizeText as L } from '../../shared/dist/views/i18n.js';

const size = (bytes: number) =>
  bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(2) + ' GiB' : (bytes / 1024 ** 2).toFixed(1) + ' MiB';

export async function storagePanel(store: GalleryStore, refresh: () => Promise<void>) {
  await store.ready();
  const view = dialog(L('本地存储', 'Local storage'));
  view.root.id = 'storage-panel';
  const { body, error, root } = view;
  const info = document.createElement('p'),
    meter = document.createElement('progress');
  const totals = document.createElement('p'),
    warnings = document.createElement('p');
  const packs = document.createElement('div'),
    urls: string[] = [];
  const clearLinks = () => {
    for (const url of urls) URL.revokeObjectURL(url);
    urls.length = 0;
    packs.replaceChildren();
  };
  root.addEventListener('close', clearLinks, { once: true });
  const scope = document.createElement('label'),
    include = document.createElement('input');
  include.type = 'checkbox';
  scope.append(include, L(' 备份时包含版本历史（文件会变大）', ' Include version history in backup (larger files)'));
  const help = document.createElement('p');
  help.textContent = L(
    '备份包含已保存作品、草稿、回收站、创作素材库及教程记录。解压后可单独导入工程和素材包。清理前请先下载备份。',
    'Back up works, drafts, trash, library and tutorial data. Unzip to import individual projects or libraries. Download before cleanup.',
  );
  const controls = document.createElement('div');
  body.append(info, meter, totals, warnings, help, scope, controls, packs);
  const restore = document.createElement('input');
  restore.type = 'file';
  restore.accept = '.zip';
  restore.multiple = true;
  restore.hidden = true;
  body.append(restore);
  restore.onchange = async () => {
    const files = Array.from(restore.files ?? []);
    restore.value = '';
    if (busy || !files.length) return;
    busy = true;
    controls.inert = true;
    error.textContent = '';
    try {
      const { restoreBackup } = await import('./backupRestore.js');
      const skipped: string[] = [];
      const count = await restoreBackup(store, files, {
        progress: (message) => {
          error.textContent = message;
        },
        warn: (msg) => skipped.push(msg),
      });
      if (count !== undefined) {
        await refresh();
        await draw();
        error.textContent =
          L('已恢复作品副本 ', 'Recovered copies ') + count + (skipped.length ? ' · ' + skipped.join(' · ') : '');
      } else error.textContent = '';
    } catch (e) {
      error.textContent = String(e);
      await refresh().catch(() => {});
    } finally {
      busy = false;
      controls.inert = false;
    }
  };
  let busy = false;
  async function draw() {
    try {
      const { usage, quota } = await navigator.storage.estimate();
      if (!quota || usage === undefined) throw Error();
      info.textContent =
        L('本站已用 ', 'Site usage ') +
        size(usage) +
        ' / ' +
        size(quota) +
        L(' · 预计可用 ', ' · Estimated free ') +
        size(Math.max(0, quota - usage));
      meter.max = quota;
      meter.value = usage;
      meter.hidden = false;
      meter.ariaLabel = info.textContent;
    } catch {
      meter.hidden = true;
      info.textContent = L(
        '浏览器未提供容量估算，仍可备份与清理。',
        'Storage estimate unavailable. Backup and cleanup are available.',
      );
    }
    const pending = await store.retryStudioCleanup();
    const report = await store.archive.maintenance();
    const live = report.items.filter((x) => !x.deletedAt),
      trash = report.items.filter((x) => x.deletedAt);
    const history = live.reduce((n, x) => n + x.history.length, 0);
    totals.textContent = [
      L('作品', 'Works') + ' ' + live.filter((x) => x.saved).length,
      L('草稿', 'Drafts') + ' ' + live.filter((x) => x.draft).length,
      L('历史版本', 'Versions') + ' ' + history,
      L('回收站', 'Trash') + ' ' + trash.length,
    ].join('  ·  ');
    warnings.textContent = report.unreadable.length
      ? L('以下损坏记录不会被清理 ', 'Skipping damaged records ') + report.unreadable.join(', ')
      : '';
    const resumes = await pendingRestores(store);
    if (resumes.length)
      warnings.textContent +=
        L(' 有未完成的恢复，重新选择原分包可继续 · ', ' Select the original ZIPs to resume · ') + resumes.join(', ');
    if (pending.length)
      warnings.textContent +=
        ' ' +
        L('附加文件清理未完成，重新打开时将重试。', 'Attachment cleanup pending. Will retry on reopen.') +
        ' ' +
        pending.join(', ');
    const action = (id: string, label: string, fn: () => Promise<void>, disabled = false) => {
      const b = button(label, async () => {
        if (busy) return;
        busy = true;
        error.textContent = '';
        controls.inert = true;
        try {
          await fn();
        } finally {
          busy = false;
          controls.inert = false;
        }
      });
      b.id = id;
      b.disabled = disabled;
      return b;
    };
    const clean = async (kind: 'trash' | 'history') => {
      const deleted = kind === 'trash';
      const prompt = deleted
        ? L(
            '永久删除回收站中的作品及其全部草稿、历史和素材？',
            'Permanently delete trashed works including drafts, versions and assets?',
          )
        : L(
            '清除普通历史版本和检查点？置顶版本、作品和草稿将保留。',
            'Clear unpinned history and checkpoints? Saved works and drafts will remain.',
          );
      if (!confirm(prompt + ' (' + (deleted ? trash.length : history) + ')')) return;
      const count = await store.archive.cleanup(deleted ? trash : live, kind);
      await refresh();
      await draw();
      warnings.textContent = L('已清理 ', 'Removed ') + count + ' · ' + warnings.textContent;
    };
    controls.replaceChildren(
      action('storage-backup', L('批量备份', 'Back up all'), backup),
      action('storage-restore', L('恢复备份 ZIP', 'Restore backup ZIP'), async () => restore.click()),
      action('storage-history', L('清理历史', 'Clear history'), () => clean('history'), !history),
      action('storage-trash', L('清空回收站', 'Empty trash'), () => clean('trash'), !trash.length),
    );
  }
  async function backup() {
    clearLinks();
    const encoder = new TextEncoder();
    const parts: Blob[] = [];
    let zip = new FrameArchive(),
      count = 0,
      bytes = 0,
      files = 0;
    const batch = crypto.randomUUID();
    const finish = (last = false) => {
      if (!count) return;
      zip.add('shaderlab-part.json', encoder.encode(JSON.stringify({ batch, index: parts.length, last })));
      parts.push(new Blob([zip.finish()], { type: 'application/zip' }));
      zip = new FrameArchive();
      count = bytes = 0;
    };
    const add = (name: string, text: string | Uint8Array) => {
      if (!root.open) throw Error('Backup cancelled');
      const data = typeof text === 'string' ? encoder.encode(text) : text;
      if (count >= 290 || bytes + data.length > 96 * 1024 * 1024) finish();
      zip.add(name, data);
      count++;
      bytes += data.length;
    };
    packs.textContent = L('正在整理备份…', 'Preparing backup…');
    try {
      const ids = new Set<string>();
      const skipped = await store.archive.backup((group, p, meta, draftPass) => {
        ids.add(p.id);
        const name = p.name.replace(/[^一-鿿\w -]/g, '_').slice(0, 55);
        add(group + '/' + ++files + '-' + name + '.hyshader', JSON.stringify(p));
        if (draftPass) add('draft-meta/' + files + '.json', JSON.stringify({ pass: draftPass }));
        if (meta) add('versions/' + files + '.json', JSON.stringify(meta));
      }, include.checked);
      // A read failure in an optional store must not discard the main project ZIP.
      const attachment = async <T>(key: string) => {
        try {
          return await studioExtra<T>(key);
        } catch {
          skipped.push(key);
          return undefined;
        }
      };
      let index = 0;
      for (const id of ids) {
        const path = 'studio/' + ++index + '/';
        const scene = await attachment<{ saved: unknown; model?: ArrayBuffer; sky?: ArrayBuffer | string }>(
          'scene:' + id,
        );
        const track = await attachment('input:' + id);
        if (scene) {
          if (scene.model) add(path + 'model.glb', new Uint8Array(scene.model));
          if (scene.sky instanceof ArrayBuffer) add(path + 'environment.hdr', new Uint8Array(scene.sky));
          add(
            path + 'scene.json',
            JSON.stringify({ id, settings: scene.saved, sky: typeof scene.sky === 'string' ? scene.sky : undefined }),
          );
        }
        if (track)
          add(
            path + 'input.json',
            JSON.stringify({ id, track }, (_, v) =>
              ArrayBuffer.isView(v) ? Array.from(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) : v,
            ),
          );
      }
      const assets = await store.creations.inspect();
      skipped.push(...assets.unreadable);
      add('library.hylib', await store.creations.export());
      const learning: Record<string, string> = {};
      try {
        for (const key of Object.keys(localStorage))
          if (key === LEARNING_STORAGE || key.startsWith('shaderlab.tutorial.'))
            learning[key] = localStorage.getItem(key) ?? '';
      } catch {
        skipped.push('tutorials');
      }
      add('learning.json', JSON.stringify(learning));
      finish(true);
      if (!root.open) return;
      packs.textContent =
        parts.length +
        L(' 包，共 ', ' ZIPs, total ') +
        size(parts.reduce((sum, part) => sum + part.size, 0)) +
        (parts.length > 1 ? L('。请下载全部分包，恢复时一起选择。', '. Download and select all parts together.') : '');
      if (skipped.length) error.textContent = L('未能备份以下记录 ', 'Skipped records ') + skipped.join(', ');
      for (const [i, part] of parts.entries()) {
        const link = document.createElement('a');
        link.download = 'ShaderLab-' + new Date().toISOString().slice(0, 10) + '-' + (i + 1) + '.zip';
        link.textContent = link.download + ' · ' + size(part.size);
        link.href = URL.createObjectURL(part);
        urls.push(link.href);
        packs.append(link);
        if (parts.length === 1) link.click();
      }
    } catch (e) {
      clearLinks();
      throw e;
    }
  }
  try {
    await draw();
  } catch (e) {
    error.textContent = String(e);
  }
}
