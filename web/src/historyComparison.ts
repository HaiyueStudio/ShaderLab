import { localizeText as L } from '../../shared/dist/views/i18n.js';
import { ShaderRuntime } from './runtime.js';
import { productElement as el, action, input } from './toolDialog.js';
import type { ShaderProject } from './model.js';

export function historyComparison(
  entries: { id: string; createdAt: string | number }[],
  load: (id: string) => Promise<ShaderProject>,
  dialog: HTMLDialogElement,
  attachments: (id: string) => Promise<import('../../shared/dist/application/project-archive.js').VersionFiles>,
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
  const geometry = input('使用各自的历史场景', '', 'checkbox'),
    replay = input('回放各自的历史输入', '', 'checkbox');
  const times = input('多时间点（秒，逗号分隔，最多 12 个）', '');
  const divider = input('滑动对比 A / B', '50', 'range'),
    heat = input('差异热图 × 4', '', 'checkbox');
  const overlay = el('canvas'),
    pick = el('select');
  overlay.width = 320;
  overlay.height = 180;
  overlay.style.width = '100%';
  overlay.hidden = true;
  pick.ariaLabel = '采样时间';
  let timer = 0;
  const stop = () => clearInterval(timer);
  dialog.addEventListener('close', stop, { once: true });
  root.addEventListener('toggle', () => {
    if (!root.open) stop();
  });
  root.append(
    time.row,
    animate.row,
    geometry.row,
    replay.row,
    times.row,
    action(L('渲染对比', 'Render pair'), async () => {
      const seconds = time.field.valueAsNumber;
      if (!Number.isFinite(seconds) || seconds < 0 || seconds > 60) throw Error('0–60 s');
      const scene = geometry.field.checked,
        recorded = replay.field.checked;
      const ids = choices.map((x) => x.value);
      stop();
      pair.replaceChildren();
      report.textContent = '';
      const frames: ImageData[][] = [],
        docs: ShaderProject[] = [],
        points = times.field.value.trim() ? times.field.value.split(/[,，]/).map(Number) : [],
        count = points.length || (animate.field.checked ? 30 : 1);
      if (points.length > 12 || points.some((t) => !Number.isFinite(t) || t < 0 || t > 60))
        throw Error('最多 12 个时间点，范围 0–60 秒');
      pick.replaceChildren(...points.map((t) => new Option(t + ' s', String(t))));
      pick.hidden = !points.length;
      const surface = el('canvas', '', 'export-surface');
      surface.style.width = '320px';
      surface.style.height = '180px';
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
          const files = scene || recorded ? await attachments(id) : {};
          if (scene && !files.saved) throw Error('所选版本没有场景快照，请使用 Image 对比');
          project.preview.mode = scene ? 'scene' : 'canvas';
          project.preview.scale = 1;
          r.commit(await r.prepare(project));
          r.input.track = recorded && Array.isArray(files.track) ? files.track : [];
          r.input.replay = !!r.input.track.length;
          const theta = scene ? r.copyScene(files as ReturnType<ShaderRuntime['sceneSnapshot']>) : 0;
          if (!(await r.seek(points[0] ?? seconds, 30, () => !dialog.open))) return;
          const set: ImageData[] = [],
            image = el('canvas');
          image.width = 320;
          image.height = 180;
          for (let n = 0; n < count && dialog.open; n++) {
            if (n && points.length) {
              if (!(await r.seek(points[n]!, 30, () => !dialog.open))) return;
            } else if (n) await r.renderMediaFrame(Math.round(seconds * 30) + n, 30, () => !dialog.open);
            if (scene) {
              r.drawScene(image, theta);
              set.push(image.getContext('2d')!.getImageData(0, 0, 320, 180));
              continue;
            }
            const { pixels, width, height } = await r.readImage();
            set.push(new ImageData(new Uint8ClampedArray(pixels), width, height));
          }
          if (!dialog.open) return;
          frames.push(set);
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
          const frame = frames[0]![at]!;
          const data = new Uint8ClampedArray(left);
          const split = Math.round((frame.width * +divider.field.value) / 100) * 4;
          if (heat.field.checked) {
            for (let i = 0; i < data.length; i += 4) {
              let peak = 0;
              for (let k = 0; k < 4; k++) peak = Math.max(peak, Math.abs(left[i + k]! - right[i + k]!));
              data[i] = peak * 4;
              data[i + 1] = Math.max(0, peak * 4 - 128);
              data[i + 2] = 0;
              data[i + 3] = 255;
            }
          } else {
            const stride = frame.width * 4;
            for (let i = 0; i < data.length; i += stride) data.set(right.subarray(i + split, i + stride), i + split);
          }
          overlay.hidden = false;
          overlay.getContext('2d')!.putImageData(new ImageData(data, frame.width, frame.height), 0, 0);
        };
        show();
        pick.onchange = () => {
          at = pick.selectedIndex;
          show();
        };
        divider.field.oninput = heat.field.onchange = show;
        if (!points.length && count > 1 && root.open)
          timer = window.setInterval(() => {
            at = (at + 1) % count;
            show();
          }, 1000 / 30);
      } finally {
        surface.remove();
        await r.dispose();
      }
    }),
    pair,
    pick,
    divider.row,
    heat.row,
    overlay,
    report,
  );
  return root;
}
