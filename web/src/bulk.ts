import { action, productDialog, productElement as el, input, type ProductPorts } from './toolDialog.js';
import type { GalleryStore } from './storage.js';
import { diskOption, BatchZip } from './batchZip.js';
import { duplicateProject } from '../../shared/dist/domain/library.js';
export async function organize(store: GalleryStore, refresh: () => Promise<void>, download: ProductPorts['download']) {
  const { works } = await store.listSummaries(),
    view = productDialog('批量整理作品');
  const folder = input('移动至文件夹', ''),
    tags = input('追加标签（逗号分隔）', ''),
    all = input('全选', '', 'checkbox');
  view.body.append(all.row);
  const checks = works.map(({ project }) => {
    const item = input(project.name, '', 'checkbox');
    view.body.append(item.row);
    return { field: item.field, id: project.id };
  });
  all.field.onchange = () => checks.forEach(({ field }) => (field.checked = all.field.checked));
  const disk = diskOption();
  let busy = false;
  const run = async (mode: string) => {
    const selected = checks.filter((v) => v.field.checked);
    if (busy || !selected.length) return;
    const zip = new BatchZip(),
      dest = folder.field.value.trim(),
      labels = tags.field.value
        .split(/[,，]/)
        .map((v) => v.trim())
        .filter(Boolean);
    busy = true;
    let count = 0;
    try {
      if (mode === 'zip' && disk.field.checked) await zip.openFolder('ShaderLab-works');
      for (const item of selected) {
        if (!view.root.open) return;
        const work = await store.loadWork(item.id);
        if (!work) throw Error('找不到作品');
        const { project, thumbnail } = work;
        if (mode === 'zip') {
          const data = new TextEncoder().encode(JSON.stringify(project));
          await zip.append(
            'projects/' + (count + 1) + '-' + project.name.replace(/[^一-鿿\w -]/g, '_').slice(0, 55) + '.hyshader',
            data,
          );
        } else if (mode === 'copy')
          await store.copyWork(
            project.id,
            duplicateProject(project, crypto.randomUUID(), new Date().toISOString()),
            thumbnail,
          );
        else {
          const meta = { tags: [], folder: '', favorite: false, ...project.library };
          if (mode === 'move') meta.folder = dest;
          else meta.tags = [...new Set([...meta.tags, ...labels])];
          await store.archive.organize(project.id, project.library, meta);
        }
        view.error.textContent = ++count + ' / ' + selected.length;
        if (mode !== 'zip') item.field.checked = false;
      }
      if (mode === 'zip') await zip.save(view.body, download, 'ShaderLab-works');
    } finally {
      busy = false;
      if (mode !== 'zip') await refresh();
    }
  };
  view.body.append(
    disk.row,
    action('导出 ZIP', () => run('zip')),
    action('创建副本', () => run('copy')),
    folder.row,
    action('移动', () => run('move')),
    tags.row,
    action('追加标签', () => run('tag')),
  );
}
