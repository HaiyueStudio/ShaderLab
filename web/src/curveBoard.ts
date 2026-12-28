import { transformKeys } from './keyOperations.js';
import type { ShaderParameter } from '../../shared/dist/domain/parameters.js';
import { productElement as el, action, input } from './toolDialog.js';

export function animatedValue(p: ShaderParameter, t: number) {
  const keys = p.keys ?? [];
  if (!keys.length) return p.value;
  if (p.repeat && keys.length > 1) {
    const a = keys[0]!.time,
      duration = keys.at(-1)!.time - a;
    const phase = Math.max(0, (t - a) / duration);
    t = a + duration * (p.repeat === 'mirror' ? 1 - Math.abs((phase % 2) - 1) : phase % 1);
  }
  const i = keys.findIndex((k) => k.time > t);
  if (i < 0) return keys.at(-1)!.value;
  if (!i) return keys[0]!.value;
  const a = keys[i - 1]!,
    b = keys[i]!;
  if (p.kind === 'bool' || p.control?.type === 'enum' || a.ease === 'hold') return a.value;
  let x = (t - a.time) / (b.time - a.time);
  if (a.ease === 'smooth') x = x * x * (3 - 2 * x);
  else if (a.ease === 'in') x *= x;
  else if (a.ease === 'out') x *= 2 - x;
  else if (a.ease === 'bezier') {
    const [u, v, w, h] = a.curve ?? [0.25, 0.1, 0.75, 0.9];
    let lo = 0,
      hi = 1,
      s = x;
    const cubic = (m: number, n: number) => 3 * (1 - s) * (1 - s) * s * m + 3 * (1 - s) * s * s * n + s * s * s;
    if (x > 0)
      for (let j = 0; j < 12; j++) {
        s = (lo + hi) * 0.5;
        if (cubic(u, w) < x) lo = s;
        else hi = s;
      }
    x = cubic(v, h);
  }
  const mix = (a: number, b: number) => a + (b - a) * x;
  if (p.kind === 'color')
    return (
      '#' +
      [1, 3, 5]
        .map((c) =>
          Math.round(mix(parseInt(String(a.value).slice(c, c + 2), 16), parseInt(String(b.value).slice(c, c + 2), 16)))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    );
  return mix(Number(a.value), Number(b.value));
}
export function curveBoard(
  parent: HTMLElement,
  get: () => readonly ShaderParameter[],
  end: HTMLInputElement,
  jump: (time: number) => Promise<void>,
  write: (next: ShaderParameter[]) => Promise<void>,
  fps: () => number,
  storage: string,
  markersIn: import('./model.js').ShaderProject['markers'],
  saveMarkers: (m: NonNullable<typeof markersIn>) => void,
  editable: (p: ShaderParameter) => boolean,
  visible: (p: ShaderParameter) => boolean,
) {
  const canvas = el('canvas'),
    auto = input('更改下方数值时自动写键', '', 'checkbox'),
    snap = input('吸附间隔（帧）', '1', 'number');
  canvas.width = 680;
  canvas.className = 'studio-chart';
  canvas.style.touchAction = 'none';
  canvas.id = 'curve-board';
  const offset = input('移动（秒）', '0', 'number'),
    scale = input('缩放倍数', '1', 'number'),
    summary = el('output'),
    markers = el('div');
  const selected = new Set<string>(),
    flags = new Map<number, { color: string; name: string }>();
  try {
    for (const [n, v] of JSON.parse(localStorage.getItem(storage) ?? '[]'))
      if (Number.isFinite(n) && typeof v?.name === 'string') flags.set(n, v);
  } catch {}
  if (markersIn) {
    flags.clear();
    for (const m of markersIn) flags.set(m.time, { name: m.name, color: m.color ?? '#66e9da' });
  }
  const persist = () => {
    saveMarkers([...flags].map(([time, v]) => ({ time, ...v })));
    try {
      localStorage.setItem(storage, JSON.stringify([...flags]));
    } catch {}
  };
  const zoom = input('时间轴缩放', '1', 'range'),
    pan = el('div');
  zoom.field.min = '1';
  zoom.field.max = '6';
  zoom.field.value = '1';
  canvas.style.maxWidth = 'none';
  pan.style.overflowX = 'auto';
  pan.append(canvas);
  zoom.field.oninput = () => (canvas.style.width = +zoom.field.value * 100 + '%');
  const name = input('标记名称', ''),
    color = input('标记色', '#ffc862', 'color');
  let dragging = false;
  let time = 0,
    first: number[] | undefined,
    last: number[] | undefined;
  const max = () => Math.max(1, +end.value || 0, ...get().flatMap((p) => p.keys?.map((k) => k.time) ?? []));
  const stamp = (t: number) => {
    const step = Math.max(1, Math.floor(+snap.field.value)) / fps();
    const value = Math.round(t / step) * step;
    return [...flags.keys()].find((f) => Math.abs(f - value) < step * 0.49) ?? value;
  };
  const pos = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) * 680) / r.width, ((e.clientY - r.top) * canvas.height) / r.height];
  };
  const key = (slot: number, t: number) => slot + '/' + t;
  const paint = (t: number) => {
    time = t;
    const params = get().filter(visible),
      g = canvas.getContext('2d')!,
      limit = max(),
      x = (t: number) => 160 + (t / limit) * 505;
    canvas.height = Math.max(50, params.length * 38 + 26);
    g.font = '14px system-ui';
    g.fillStyle = '#98b5c9';
    g.fillText('轨道 · ' + t.toFixed(2) + ' s', 6, 16);
    params.forEach((p, i) => {
      const y = 42 + i * 38,
        src = params.find((v) => v.slot === p.driver?.slot),
        at = (time: number) =>
          src && p.driver ? Number(animatedValue(src, time)) * p.driver.gain + p.driver.bias : animatedValue(p, time),
        v = at(t);
      g.fillStyle = '#cee5ef';
      g.fillText(p.name + '  ' + (typeof v === 'number' ? +v.toFixed(3) : String(v)), 5, y + 4, 149);
      g.fillStyle = '#203848';
      g.fillRect(160, y, 505, 1);
      if (p.kind === 'float' && (src?.keys?.length || p.keys?.length)) {
        g.beginPath();
        g.strokeStyle = '#359b99';
        for (let j = 0; j <= 150; j++)
          g.lineTo(
            x((limit * j) / 150),
            y + 13 - (26 * (Number(at((limit * j) / 150)) - p.min!)) / Math.max(0.00001, p.max! - p.min!),
          );
        g.stroke();
      }
      for (const k of p.keys ?? []) {
        g.fillStyle = selected.has(key(p.slot, k.time)) ? '#ffbf65' : '#63f0cd';
        g.fillRect(x(k.time) - 4, y - 4, 8, 8);
      }
    });
    for (const m of [...flags.keys(), t]) {
      g.fillStyle = m === t ? 'white' : flags.get(m)!.color;
      if (m !== t) g.fillText(flags.get(m)!.name, x(m) + 3, 16, 75);
      g.fillRect(x(m), 3, 1, canvas.height);
    }
    if (first && last) {
      g.fillStyle = '#74dff044';
      g.fillRect(first[0]!, first[1]!, last[0]! - first[0]!, last[1]! - first[1]!);
    }
    summary.textContent = '选中 ' + selected.size + ' 个关键帧';
  };
  canvas.onpointerdown = (e) => {
    first = pos(e);
    dragging = false;
    get()
      .filter(visible)
      .forEach(
        (p, i) =>
          editable(p) &&
          p.keys?.forEach((k) => {
            if (Math.abs(first![0]! - 160 - (505 * k.time) / max()) < 7 && Math.abs(first![1]! - 42 - i * 38) < 7) {
              const id = key(p.slot, k.time);
              if (!selected.has(id) && !e.shiftKey) selected.clear();
              selected.add(id);
              dragging = true;
            }
          }),
      );
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (first) {
      last = pos(e);
      if (dragging) {
        const x = 160 + (505 * stamp(((last[0]! - 160) / 505) * max())) / max();
        last = [x, canvas.height];
      }
      paint(time);
    }
  };
  canvas.onpointercancel = () => {
    first = last = undefined;
    paint(time);
  };
  canvas.onpointerup = (e) => {
    if (!first) return;
    const [a, b] = first as [number, number],
      [c, d] = pos(e) as [number, number];
    first = last = undefined;
    if (dragging) {
      dragging = false;
      if (Math.abs(a - c) > 3) {
        scale.field.value = '1';
        offset.field.value = String(((c - a) / 505) * max());
        transform.click();
      }
      paint(time);
      return;
    }
    if (!e.shiftKey) selected.clear();
    get()
      .filter(visible)
      .forEach(
        (p, i) =>
          editable(p) &&
          p.keys?.forEach((k) => {
            const x = 160 + (k.time / max()) * 505,
              y = 42 + i * 38;
            if (
              x >= Math.min(a, c) - 6 &&
              x <= Math.max(a, c) + 6 &&
              y >= Math.min(b, d) - 7 &&
              y <= Math.max(b, d) + 7
            )
              selected.add(key(p.slot, k.time));
          }),
      );
    if (!selected.size && Math.abs(a - c) < 4 && c >= 160)
      void jump(stamp(((c - 160) / 505) * max())).catch((e) => (summary.textContent = String(e)));
    paint(time);
  };
  const transform = action('应用移动和缩放', async () => {
    const anchor = Math.min(...[...selected].map((s) => Number(s.split('/')[1])));
    if (!selected.size || +scale.field.value <= 0) throw Error('请框选关键帧并设置正缩放值');
    const next = structuredClone([...get()]);
    for (const p of next)
      if (editable(p) && visible(p) && p.keys) {
        for (const k of p.keys)
          if (selected.has(key(p.slot, k.time)))
            k.time = stamp(anchor + (k.time - anchor) * +scale.field.value + +offset.field.value);
        p.keys.sort((a, b) => a.time - b.time);
        if (
          p.keys.some(
            (k, i) =>
              !Number.isFinite(k.time) || k.time < 0 || k.time > 3600 || (i && k.time - p.keys![i - 1]!.time < 0.001),
          )
        )
          throw Error('关键帧冲突或超出范围');
      }
    await write(next);
    selected.clear();
    paint(time);
  });
  const drawFlags = () => {
    markers.replaceChildren();
    for (const [t, v] of flags) {
      const btn = action(v.name + ' ' + t.toFixed(3) + 's', () => jump(t));
      btn.style.color = v.color;
      markers.append(
        btn,
        action('×', () => {
          flags.delete(t);
          persist();
          drawFlags();
        }),
      );
    }
  };
  drawFlags();
  const marker = action('添加时间标记', () => {
    flags.set(stamp(time), { name: name.field.value.slice(0, 32), color: color.field.value });
    persist();
    drawFlags();
    paint(time);
  });
  parent.append(
    zoom.row,
    pan,
    summary,
    auto.row,
    snap.row,
    offset.row,
    scale.row,
    transform,
    ...(['复制', '镜像', '循环', '等间距'] as const).map((mode) =>
      action(mode + '选中键', async () => {
        const next = structuredClone([...get()]);
        const active = next.filter((p) => editable(p) && visible(p));
        const times = active.flatMap((p) =>
          (p.keys ?? []).filter((k) => selected.has(key(p.slot, k.time))).map((k) => k.time),
        );
        if (!times.length) throw Error('请先框选未锁定的键');
        for (const p of active)
          if (p.keys)
            p.keys = transformKeys(
              p.keys,
              new Set(p.keys.filter((k) => selected.has(key(p.slot, k.time))).map((k) => k.time)),
              mode,
              +offset.field.value,
              fps(),
              [Math.min(...times), Math.max(...times)],
            );
        await write(next);
        selected.clear();
        paint(time);
      }),
    ),
    name.row,
    color.row,
    marker,
    action('清空标记', () => {
      flags.clear();
      persist();
      markers.replaceChildren();
    }),
    markers,
  );
  return { paint, auto: auto.field, clear: () => selected.clear() };
}
