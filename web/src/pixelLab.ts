import { action, productElement as el, input, select, type ProductPorts } from './toolDialog.js';
import { localizeText as L } from '../../shared/dist/views/i18n.js';
import { ShaderRuntime } from './runtime.js';
import { languageOf } from './sourceLanguage.js';
import type { PassId } from './model.js';

const saved = new WeakMap<ShaderRuntime, { id: string; ms: number; image: ImageData }>();
export async function pixelLab(
  p: ProductPorts,
  r: ShaderRuntime,
  pass: HTMLSelectElement,
  image: HTMLCanvasElement,
  host: HTMLElement,
) {
  const lens = el('canvas'),
    ctx = lens.getContext('2d')!;
  lens.width = lens.height = 144;
  lens.style.cssText = 'width:144px;image-rendering:pixelated';
  lens.hidden = true;
  image.onpointermove = (e) => {
    const b = image.getBoundingClientRect(),
      x = Math.floor(((e.clientX - b.left) * image.width) / b.width),
      y = Math.floor(((e.clientY - b.top) * image.height) / b.height);
    lens.hidden = false;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, 144, 144);
    ctx.drawImage(image, x - 4, y - 4, 9, 9, 0, 0, 144, 144);
    ctx.strokeStyle = '#00ffd5';
    ctx.strokeRect(64, 64, 16, 16);
  };
  image.onpointerleave = () => (lens.hidden = true);
  const split = input(L('A/B 分隔', 'A/B wipe'), '50', 'range'),
    compare = el('canvas');
  compare.className = 'inspection-image';
  compare.hidden = true;
  const current = () => p.app.state.project.id + ':' + pass.value;
  const delta = el('output'),
    cost = () => r.profiler.timings.reduce((n, t) => n + t.milliseconds, 0);
  const redraw = () => {
    const old = saved.get(r);
    if (!old || old.id !== current()) {
      compare.hidden = true;
      return;
    }
    compare.hidden = false;
    delta.textContent = '';
    if (old.image.width === image.width && old.image.height === image.height && image.width) {
      const a = old.image.data,
        b = image.getContext('2d')!.getImageData(0, 0, image.width, image.height).data;
      let total = 0;
      for (let i = 0; i < a.length; i++) total += Math.abs(a[i]! - b[i]!);
      delta.textContent =
        'RGBA MAE ' + (total / a.length).toFixed(2) + '/255 · Δ ' + (cost() - old.ms).toFixed(3) + ' ms';
    }
    compare.width = image.width;
    compare.height = image.height;
    const temp = el('canvas');
    temp.width = old.image.width;
    temp.height = old.image.height;
    temp.getContext('2d')!.putImageData(old.image, 0, 0);
    const c = compare.getContext('2d')!,
      x = Math.round((+split.field.value * image.width) / 100);
    c.drawImage(temp, 0, 0, image.width, image.height);
    c.save();
    c.beginPath();
    c.rect(x, 0, image.width, image.height);
    c.clip();
    c.clearRect(0, 0, image.width, image.height);
    c.drawImage(image, 0, 0);
    c.restore();
    c.fillStyle = '#32ffdd';
    c.fillRect(x, 0, 1, image.height);
  };
  split.field.oninput = redraw;
  image.addEventListener('pixels-updated', redraw);
  const line = input(L('插入行（留空为最后一个 return 前）', 'Line before return'), '', 'number');
  const expr = input('WGSL · expression', 'uv'),
    type = select('Type', ['f32', 'vec2f', 'vec3f', 'vec4f'], 'vec2f');
  let selectedOffset: number | undefined;
  line.field.oninput = () => (selectedOffset = undefined);
  pass.addEventListener('change', () => (selectedOffset = undefined));
  const run = async (watch?: string) => {
    p.flush();
    const project = p.app.renderingSnapshot().snapshot,
      id = pass.value as PassId,
      source = project.passes.find((v) => v.id === id)!;
    if (languageOf(project, id) !== 'wgsl') throw Error('WGSL only');
    const rows = source.code.split('\n'),
      at = line.field.value ? +line.field.value - 1 : -1;
    const offset =
      selectedOffset ??
      (at >= 0 && at < rows.length
        ? rows.slice(0, at).join('\n').length + (at ? 1 : 0)
        : source.code.lastIndexOf('return'));
    if (offset < 0) throw Error('Missing return');
    const x = '(' + expr.field.value + ')',
      color = ['vec4f(vec3f(' + x + '),1.)', 'vec4f(' + x + ',0.,1.)', 'vec4f(' + x + ',1.)', x][
        type.field.selectedIndex
      ]!;
    source.code =
      source.code.slice(0, offset) +
      ' if(iFrame >= 0){return ' +
      (watch ? 'unpack4x8unorm(bitcast<u32>(f32(' + watch + ')))' : color) +
      ';} ' +
      source.code.slice(offset);
    if (project.passes.some((v) => v.enabled && v.channels.some((c) => c.kind === 'camera' || c.kind === 'video')))
      throw Error('Live media not supported');
    project.sound.enabled = false;
    project.preview.mode = 'canvas';
    const temp = new ShaderRuntime(el('canvas'), 'manual');
    try {
      await temp.initialize();
      temp.setVisible(false);
      temp.input.frozen = structuredClone(r.input.last);
      temp.setExportSize({ width: r.status().width, height: r.status().height });
      temp.commit(await temp.prepare(project));
      await temp.seek(Math.min(r.status().time, 3600), 60, () => !host.isConnected);
      if (!host.isConnected) return;
      const out = await temp.readImage(id, true);
      if (watch) {
        const i = 4 * (Math.floor(pickY * out.height) * out.width + Math.floor(pickX * out.width));
        return new DataView(out.pixels.buffer, out.pixels.byteOffset + i, 4).getFloat32(0, true);
      }
      image.width = out.width;
      image.height = out.height;
      image
        .getContext('2d')!
        .putImageData(new ImageData(new Uint8ClampedArray(out.pixels), out.width, out.height), 0, 0);
      image.onclick = (e) => {
        const rect = image.getBoundingClientRect();
        const index =
          4 *
          (Math.floor(((e.clientY - rect.top) * out.height) / rect.height) * out.width +
            Math.floor(((e.clientX - rect.left) * out.width) / rect.width));
        label.textContent = JSON.stringify(Array.from((out.raw ?? out.pixels).slice(index, index + 4)));
      };
      redraw();
    } finally {
      await temp.dispose();
    }
  };
  const debug = action(L('临时输出表达式', 'Preview expression'), async () => {
    await run();
  });
  let pickX = 0.5,
    pickY = 0.5;
  image.addEventListener('click', (e) => {
    const b = image.getBoundingClientRect();
    pickX = Math.min(0.999999, Math.max(0, (e.clientX - b.left) / b.width));
    pickY = Math.min(0.999999, Math.max(0, (e.clientY - b.top) / b.height));
  });
  const watch = input('Watch · 1–4 个标量，用 ; 分隔', 'uv.x;uv.y');
  const evaluate = action('读取选中像素 · 默认中心', async () => {
    const list = watch.field.value
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!list.length || list.length > 4) throw Error('1–4');
    const result = [];
    for (const name of list) {
      const value = await run(name);
      if (!host.isConnected) return;
      result.push(name + ' = ' + value);
    }
    label.textContent = 'L' + (line.field.value || 'return') + ' · ' + result.join(' · ');
  });
  const label = el('output');
  const selected = p.selectedCode?.();
  if (selected?.text.trim() && selected.text.length < 500) {
    expr.field.value = selected.text.trim();
    line.field.value = String(selected.line);
    if (p.app.state.project.passes.some((v) => v.enabled && v.id === p.app.state.activePass)) {
      pass.value = p.app.state.activePass;
      const src = p.app.state.project.passes.find((v) => v.id === pass.value)!.code;
      const binding = (await import('./authoring.js')).analyze(src).resolve(expr.field.value, selected.at);
      if (binding) {
        const end = src.indexOf(';', selected.at);
        const at =
          binding.at === selected.at
            ? (binding.body?.from ?? end)
            : Math.max(src.lastIndexOf(';', selected.at), src.lastIndexOf('{', selected.at));
        if (at >= 0) selectedOffset = at + 1;
      }
      const value = binding?.dataType?.replace(/vec([234])$/, 'vec$1f');
      type.field.value = value && ['f32', 'vec2f', 'vec3f', 'vec4f'].includes(value) ? value : 'f32';
    }
  }
  host.append(
    lens,
    action(L('保存当前画面为 A', 'Capture A'), () => {
      saved.set(r, {
        ms: cost(),
        id: current(),
        image: image.getContext('2d')!.getImageData(0, 0, image.width, image.height),
      });
      redraw();
    }),
    split.row,
    compare,
    delta,
    expr.row,
    type.row,
    line.row,
    debug,
    watch.row,
    evaluate,
    label,
  );
  if (selectedOffset !== undefined && host.isConnected) debug.click();
}
