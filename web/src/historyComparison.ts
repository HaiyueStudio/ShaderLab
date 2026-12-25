import { localizeText as L } from '../../shared/dist/views/i18n.js';
import { ShaderRuntime } from './runtime.js';
import { productElement as el, action, input } from './toolDialog.js';
import type { ShaderProject } from './model.js';

export function historyComparison(
  entries: { id: string; createdAt: string | number }[],
  load: (id: string) => Promise<ShaderProject>,
  dialog: HTMLDialogElement,
) {
  const root = el('details'),
    pair = el('div', '', 'history-pair'),
    time = input(L('时间（秒）', 'Time (s)'), '1', 'number');
  root.append(el('summary', L('对比两个历史版本的画面', 'Compare historical frames')));
  const choices = ['A', 'B'].map((title, index) => {
    const picker = el('select');
    picker.ariaLabel = title;
    entries.forEach((v, i) =>
      picker.add(
        new Option(title + ' · #' + (entries.length - i) + ' · ' + new Date(v.createdAt).toLocaleString(), v.id),
      ),
    );
    picker.selectedIndex = index;
    root.append(picker);
    return picker;
  });
  root.append(
    time.row,
    action(L('渲染对比', 'Render pair'), async () => {
      const seconds = time.field.valueAsNumber;
      if (!Number.isFinite(seconds) || seconds < 0 || seconds > 60) throw Error('0–60 s');
      const ids = choices.map((x) => x.value);
      pair.replaceChildren();
      const surface = el('canvas', '', 'export-surface');
      surface.width = 320;
      surface.height = 180;
      root.append(surface);
      const r = new ShaderRuntime(surface, 'manual');
      try {
        await r.initialize();
        r.setVisible(false);
        r.setExportSize({ width: 320, height: 180 });
        for (const id of ids) {
          const project = await load(id);
          if (!dialog.open) return;
          if (project.passes.some((p) => p.enabled && p.channels.some((c) => c.kind === 'camera')))
            throw Error(L('无法重放实时摄像头', 'Cannot replay a live camera'));
          project.sound.enabled = false;
          project.preview.mode = 'canvas';
          project.preview.scale = 1;
          r.commit(await r.prepare(project));
          if (!(await r.seek(seconds, 30, () => !dialog.open))) return;
          const { pixels, width, height } = await r.readImage(),
            image = el('canvas');
          image.width = width;
          image.height = height;
          image.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
          pair.append(image);
        }
      } finally {
        surface.remove();
        await r.dispose();
      }
    }),
    pair,
  );
  return root;
}
