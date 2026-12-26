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
  const animate = input('同步播放 1 秒 · 30 FPS', '', 'checkbox'),
    report = el('pre');
  let timer = 0;
  const stop = () => clearInterval(timer);
  dialog.addEventListener('close', stop, { once: true });
  root.addEventListener('toggle', () => {
    if (!root.open) stop();
  });
  root.append(
    time.row,
    animate.row,
    action(L('渲染对比', 'Render pair'), async () => {
      const seconds = time.field.valueAsNumber;
      if (!Number.isFinite(seconds) || seconds < 0 || seconds > 60) throw Error('0–60 s');
      const ids = choices.map((x) => x.value);
      stop();
      pair.replaceChildren();
      report.textContent = '';
      const frames: ImageData[][] = [],
        docs: ShaderProject[] = [],
        count = animate.field.checked ? 30 : 1;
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
          docs.push(project);
          project.sound.enabled = false;
          project.preview.mode = 'canvas';
          project.preview.scale = 1;
          r.commit(await r.prepare(project));
          if (!(await r.seek(seconds, 30, () => !dialog.open))) return;
          const set: ImageData[] = [],
            image = el('canvas');
          for (let n = 0; n < count && dialog.open; n++) {
            if (n) await r.renderMediaFrame(Math.round(seconds * 30) + n, 30, () => !dialog.open);
            const { pixels, width, height } = await r.readImage();
            set.push(new ImageData(new Uint8ClampedArray(pixels), width, height));
          }
          if (!dialog.open) return;
          frames.push(set);
          image.width = 320;
          image.height = 180;
          pair.append(image);
        }
        const [a, b] = docs as [ShaderProject, ShaderProject];
        const summary: string[] = a.passes
          .filter((v, i) => JSON.stringify(v) !== JSON.stringify(b.passes[i]))
          .map((v) => v.id);
        if (a.common !== b.common) summary.push('Common');
        const details = ['变更 Pass ' + [...new Set(summary)].join(' ')];
        for (const key of ['parameters', 'assets'] as const) {
          const prev = a[key] ?? [],
            next = b[key] ?? [];
          const item = (v: (typeof prev)[number]) => ('slot' in v ? v.slot : v.id);
          for (const entry of [...prev, ...next]) {
            const l = prev.find((v) => item(v) === item(entry)),
              r = next.find((v) => item(v) === item(entry));
            if (JSON.stringify(l) !== JSON.stringify(r))
              details.push(key + ' · ' + entry.name + ' ' + (!l ? '新增' : !r ? '删除' : '修改'));
          }
        }
        let at = 0;
        const show = () => {
          const left = frames[0]![at]!.data,
            right = frames[1]![at]!.data;
          let sum = 0;
          for (let i = 0; i < left.length; i++) sum += Math.abs(left[i]! - right[i]!);
          report.textContent = [...new Set(details), 'MAE ' + (sum / left.length).toFixed(2) + '/255'].join('\n');
          pair.querySelectorAll('canvas').forEach((c, i) => c.getContext('2d')!.putImageData(frames[i]![at]!, 0, 0));
          at = (at + 1) % count;
        };
        show();
        if (count > 1 && root.open) timer = window.setInterval(show, 1000 / 30);
      } finally {
        surface.remove();
        await r.dispose();
      }
    }),
    pair,
    report,
  );
  return root;
}
