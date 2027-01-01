import type { Geometry3D } from '@haiyue/engine';
import { localizeText as L } from '../../shared/dist/views/i18n.js';
import { sliders, type Options } from './sceneStyle.js';
import type { Transform } from './meshTools.js';

export function uvChart(geometry: () => Geometry3D, settings: Transform, apply: (u: number, v: number) => void) {
  const box = document.createElement('details'),
    label = document.createElement('summary'),
    canvas = document.createElement('canvas');
  label.textContent = L('UV 展开 · 拖动调整偏移', 'UV layout · drag to offset');
  canvas.width = canvas.height = 480;
  canvas.style.cssText =
    'display:block;width:min(100%,260px);aspect-ratio:1;margin:10px auto;touch-action:none;cursor:move;background:#0c1522;border-radius:6px';
  box.append(label, canvas);
  const draw = (dx = 0, dy = 0) => {
    if (!box.open) return;
    const ctx = canvas.getContext('2d'),
      g = geometry(),
      uv = g.textureCoordinates.get(g.textureCoordinateLayout[0] ?? 0),
      ids = g.indices;
    if (!ctx || !uv || !ids) return;
    ctx.clearRect(0, 0, 480, 480);
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      const p = i * 60;
      ctx.moveTo(p, 0);
      ctx.lineTo(p, 480);
      ctx.moveTo(0, p);
      ctx.lineTo(480, p);
    }
    ctx.strokeStyle = '#294054';
    ctx.stroke();
    ctx.beginPath();
    const count = settings.wire ? 2 : 3;
    const step = count * Math.ceil(ids.length / (count * 8192));
    for (let i = 0; i < ids.length; i += step) {
      for (let j = 0; j < count; j++) {
        const id = ids[i + j]! * 2,
          x = (uv[id]! + dx) * 480,
          y = (uv[id + 1]! + dy) * 480;
        if (!j) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      if (count === 3) ctx.closePath();
    }
    ctx.strokeStyle = '#6de4ff';
    ctx.lineWidth = 1.25;
    ctx.stroke();
  };
  box.ontoggle = () => draw();
  let origin: PointerEvent | undefined;
  canvas.onpointerdown = (e) => {
    if (e.button === 0 && !origin) {
      origin = e;
      canvas.setPointerCapture(e.pointerId);
    }
  };
  canvas.onpointermove = (e) => {
    if (origin?.pointerId === e.pointerId)
      draw((e.clientX - origin.clientX) / canvas.clientWidth, (e.clientY - origin.clientY) / canvas.clientHeight);
  };
  canvas.onpointerup = (e) => {
    if (origin?.pointerId !== e.pointerId) return;
    const dx = (e.clientX - origin.clientX) / canvas.clientWidth,
      dy = (e.clientY - origin.clientY) / canvas.clientHeight;
    origin = undefined;
    apply(settings.u + dx, settings.v + dy);
    draw();
  };
  canvas.onlostpointercapture = (e) => {
    if (origin?.pointerId === e.pointerId) {
      origin = undefined;
      draw();
    }
  };
  return { box, draw };
}

export function axisHandles(read: () => Options, update: (next: Options, previous: Options | undefined) => void) {
  const row = document.createElement('div');
  row.style.cssText = 'display:grid;gap:5px;grid-template-columns:repeat(3,1fr);margin:12px 0';
  for (const [i, key] of (['x', 'y', 'z', 'rx', 'ry', 'rz', 'scale'] as const).entries()) {
    const h = document.createElement('button');
    h.type = 'button';
    h.title = L('左右拖动调整，方向键微调', 'Drag horizontally or use arrow keys');
    h.style.cssText =
      'min-width:0;padding:6px 2px;font:12px monospace;border-radius:4px;background:#122234;border:1px solid currentColor;cursor:ew-resize;touch-action:none;color:' +
      ['#ff8698', '#7de1ad', '#79beff', '#e0e6ee'][i === 6 ? 3 : i % 3];
    if (i === 6) h.style.gridColumn = '1/-1';
    const label = () => (h.textContent = key.toUpperCase() + ' ' + Number(read()[key].toFixed(2)));
    label();
    let drag: { event: PointerEvent; start: Options } | undefined;
    function adjust(start: Options, dx: number, end: boolean) {
      const [, min, max] = sliders[key];
      const v = Math.max(min, Math.min(max, start[key] + dx * (key.startsWith('r') ? 1 : 0.01)));
      update({ ...start, [key]: +v.toFixed(3) }, end && v !== start[key] ? start : undefined);
      label();
    }
    h.onpointerdown = (e) => {
      if (!drag && e.button === 0) {
        drag = { event: e, start: read() };
        h.setPointerCapture(e.pointerId);
      }
    };
    h.onpointermove = (e) => {
      if (drag?.event.pointerId === e.pointerId) adjust(drag.start, e.clientX - drag.event.clientX, false);
    };
    h.onpointerup = (e) => {
      if (drag?.event.pointerId === e.pointerId) {
        adjust(drag.start, e.clientX - drag.event.clientX, true);
        drag = undefined;
      }
    };
    h.onlostpointercapture = (e) => {
      if (drag?.event.pointerId === e.pointerId) {
        update(drag.start, undefined);
        label();
        drag = undefined;
      }
    };
    h.onkeydown = (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        adjust(read(), e.key === 'ArrowRight' ? 1 : -1, true);
      }
    };
    row.append(h);
  }
  return {
    row,
    sync: () =>
      Array.from(row.children).forEach((h, i) => {
        const key = (['x', 'y', 'z', 'rx', 'ry', 'rz', 'scale'] as const)[i]!;
        h.textContent = key.toUpperCase() + ' ' + Number(read()[key].toFixed(2));
      }),
  };
}
