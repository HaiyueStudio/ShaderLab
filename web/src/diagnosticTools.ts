import { action, productElement as el, select, type ProductPorts } from './toolDialog.js';
import type { ShaderRuntime } from './runtime.js';
import { mask } from './assist.js';
import { sourceOf } from './sourceLanguage.js';

export function highlight(raw: Float32Array, pixels: Uint8ClampedArray, filter = 0) {
  const colors = [
    [255, 45, 185],
    [255, 181, 29],
    [42, 156, 255],
    [255, 61, 47],
  ];
  const counts = [0, 0, 0, 0];
  for (let i = 0; i < raw.length; i += 4) {
    let flags = 0;
    for (let c = 0; c < 4; c++) {
      const v = raw[i + c]!;
      flags |= Number.isNaN(v) ? 1 : !Number.isFinite(v) ? 2 : v < 0 ? 4 : v > 1 ? 8 : 0;
    }
    let pick = -1;
    for (let c = 0; c < 4; c++)
      if (flags & (1 << c)) {
        counts[c] = counts[c]! + 1;
        if (pick < 0 && (!filter || filter & (1 << c))) pick = c;
      }
    if (pick >= 0) pixels.set(colors[pick]!, i);
    else for (let c = 0; c < 3; c++) pixels[i + c] = pixels[i + c]! * 0.23;
    pixels[i + 3] = 255;
  }
  return ['粉色 NaN', '橙色 Inf', '蓝色 < 0', '红色 > 1'].map((s, i) => s + ' ' + counts[i]).join(' · ');
}
export const devices = [
  '当前尺寸',
  '手机竖屏 390×844',
  '手机横屏 844×390',
  '平板竖屏 768×1024',
  '平板横屏 1024×768',
  '桌面 1280×720',
  '超宽屏 2100×900',
];
export function hints(code: string) {
  const clean = mask(code),
    seen = new Set<string>(),
    result: { at: number; line: number; text: string }[] = [];
  const note = (at: number, text: string) => {
    if (result.length < 24) result.push({ at, line: clean.slice(0, at).split('\n').length, text });
  };
  for (const m of clean.matchAll(
    /\b(?:channel[0-3]|texture(?:Sample\w*|Load|2D)?|Sample(?:Level)?)\s*\((?:[^;\n()]|\([^;\n()]*\))*\)/g,
  )) {
    const key = m[0].replace(/\s/g, '');
    if (seen.has(key)) note(m.index, '可能重复采样 ' + key.slice(0, 50));
    seen.add(key);
  }
  for (const m of clean.matchAll(/\bfor\s*\([^;]*;[^;]*?<=?\s*(\d+)/g))
    if (+m[1]! >= 64) note(m.index, '检查循环上界 ' + m[1]);
  for (const m of clean.matchAll(/\blet\s+(\w+)\b/g))
    if (clean.indexOf(m[1]!, m.index + m[0].length) < 0) note(m.index, '检查未使用变量 ' + m[1]);
  return result.sort((a, b) => a.at - b.at);
}
export function adviceList(p: ProductPorts, dialog: HTMLDialogElement, host: HTMLElement) {
  host.replaceChildren();
  for (const { id } of p.app.state.project.passes.filter((x) => x.enabled)) {
    const code = sourceOf(p.app.state.project, id);
    for (const h of hints(code))
      host.append(
        action(id + ' · L' + h.line + ' ' + h.text, () => {
          p.flush();
          if (code !== sourceOf(p.app.state.project, id)) throw Error('源码已变化，请重新检查');
          dialog.close();
          p.selectPass?.(id, h.at);
        }),
      );
  }
}
export function mapGraph(view: HTMLElement, graph: HTMLElement, zoom: HTMLInputElement) {
  const mini = el('canvas', '', 'pass-mini'),
    g = mini.getContext('2d')!,
    box = el('div', '', 'pass-marquee');
  mini.width = 320;
  mini.height = 108;
  mini.title = '点击定位 · 在节点空白处拖动框选 Buffer';
  const cards = () => Array.from(graph.querySelectorAll<HTMLElement>('.pass-node'));
  const draw = () => {
    const b = view.getBoundingClientRect(),
      x = 320 / Math.max(1, view.scrollWidth),
      y = 108 / Math.max(1, view.scrollHeight);
    g.clearRect(0, 0, 320, 108);
    for (const n of cards()) {
      const a = n.getBoundingClientRect();
      g.fillStyle = n.querySelector('[data-pick]:checked') ? '#43edca' : '#39526c';
      g.fillRect(
        (a.left - b.left + view.scrollLeft) * x,
        (a.top - b.top + view.scrollTop) * y,
        a.width * x,
        a.height * y,
      );
    }
    g.strokeStyle = '#bfe6ff';
    g.lineWidth = 3;
    g.strokeRect(view.scrollLeft * x, view.scrollTop * y, view.clientWidth * x, view.clientHeight * y);
  };
  mini.onclick = (e) =>
    view.scrollTo(
      (view.scrollWidth * e.offsetX) / mini.clientWidth - view.clientWidth / 2,
      (view.scrollHeight * e.offsetY) / mini.clientHeight - view.clientHeight / 2,
    );
  view.onscroll = draw;
  view.onchange = draw;
  let start: number[] | undefined;
  view.onpointerdown = (e) => {
    if (e.button !== 0 || (e.target as Element).closest('button,input,select,summary,label,.node-handle,.pass-thumb'))
      return;
    start = [e.clientX, e.clientY];
    view.setPointerCapture(e.pointerId);
    view.append(box);
  };
  view.onpointermove = (e) => {
    if (!start) return;
    const b = view.getBoundingClientRect(),
      x = Math.min(start[0]!, e.clientX),
      y = Math.min(start[1]!, e.clientY),
      w = Math.abs(e.clientX - start[0]!),
      h = Math.abs(e.clientY - start[1]!);
    Object.assign(box.style, {
      left: x - b.left + view.scrollLeft + 'px',
      top: y - b.top + view.scrollTop + 'px',
      width: w + 'px',
      height: h + 'px',
    });
    for (const n of cards()) {
      const a = n.getBoundingClientRect(),
        pick = n.querySelector<HTMLInputElement>('[data-pick]');
      if (!pick) continue;
      pick.checked = a.left < x + w && a.right > x && a.top < y + h && a.bottom > y;
      pick.onchange?.(new Event('change'));
    }
    draw();
  };
  view.onlostpointercapture = () => {
    box.remove();
    start = undefined;
  };
  const fit = action('适应全部节点', () => {
    zoom.value = '1';
    graph.style.zoom = '1';
    zoom.value = String(
      Math.min(1, (view.clientWidth - 22) / graph.scrollWidth, (innerHeight * 0.67 - 22) / graph.scrollHeight),
    );
    zoom.dispatchEvent(new Event('input'));
    view.scrollTo(0, 0);
  });
  return { draw, mini, fit };
}
type Run = {
  key: string;
  time: string;
  rev: string;
  fps: number;
  p95: number | null;
  gpu: number | null;
  bytes: number;
};
export function metric(r: ShaderRuntime) {
  const t = r.profiler.timings;
  return {
    fps: r.status().fps,
    p95: r.profiler.distribution?.[1] ?? null,
    gpu: t.length && t.every((x) => x.kind === 'gpu') ? t.reduce((s, v) => s + v.milliseconds, 0) : null,
    bytes: r.textureBytes,
  };
}
export function regression(p: ProductPorts, r: ShaderRuntime) {
  const host = el('details'),
    list = el('pre'),
    key = 'shaderlab.metrics.' + p.app.state.project.id,
    version = el('input');
  version.placeholder = '版本标签（可选）';
  version.maxLength = 48;
  const read = (): Run[] => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? '[]');
    } catch {
      return [];
    }
  };
  let current = '';
  function show() {
    current = r.profileKey;
    const runs = read().filter((x) => x.key === current);
    const n = (v: number | null) => (v == null ? '—' : v.toFixed(2));
    const fmt = (x: Run) => [n(x.fps), n(x.p95), n(x.gpu), n(x.bytes / 1048576)].join(' / ');
    const first = runs[0],
      last = runs.at(-1);
    list.textContent =
      '同配置 · FPS / P95 ms / GPU ms / 纹理 MiB\n' + runs.map((x) => x.time + ' ' + x.rev + '\n' + fmt(x)).join('\n');
    if (first && last && last !== first)
      list.textContent +=
        '\nΔ 末次 − 首次 ' +
        fmt({
          ...last,
          fps: last.fps - first.fps,
          p95: last.p95 != null && first.p95 != null ? last.p95 - first.p95 : null,
          gpu: first.gpu != null && last.gpu != null ? last.gpu - first.gpu : null,
          bytes: last.bytes - first.bytes,
        });
  }
  host.append(
    el('summary', '性能回归 · 最近 32 次'),
    version,
    action('保存本次数据', () => {
      const runs = read();
      runs.push({
        key: r.profileKey,
        rev: version.value.trim() || 'r' + p.app.state.revision,
        time: new Date().toLocaleString(),
        ...metric(r),
      });
      localStorage.setItem(key, JSON.stringify(runs.slice(-32)));
      show();
    }),
    list,
  );
  host.ontoggle = show;
  return {
    host,
    refresh: () => {
      if (host.open && r.profileKey !== current) show();
    },
  };
}
