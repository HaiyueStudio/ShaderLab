import { sliderPosition } from './parameterDisplay.js';
import {
  withControl,
  type ShaderParameter,
  type ControlKind,
  type ParameterValue,
  type ParameterPreset,
} from '../../shared/dist/domain/parameters.js';
import { action, productElement as el, select, input, type ProductPorts } from './toolDialog.js';
import { localizeText as L } from '../../shared/dist/views/i18n.js';
type Update = (values: ShaderParameter[], presets?: ParameterPreset[]) => void;
export function dock(root: HTMLDialogElement, p: ProductPorts) {
  const owner = p.app.state.session;
  const close = root.querySelector('header button')!;
  const pinned = action(L('停靠', 'Dock'), () => {
    if (!root.open) return;
    root.classList.toggle('studio-docked');
    // A non-modal drawer allows editing, preview input and keyboard shortcuts.
    if (root.classList.contains('studio-docked')) {
      root.addEventListener('close', (e) => e.stopImmediatePropagation(), { once: true, capture: true });
      root.close();
      root.show();
    } else {
      root.addEventListener('close', (e) => e.stopImmediatePropagation(), { once: true, capture: true });
      root.close();
      root.showModal();
    }
    pinned.textContent = root.classList.contains('studio-docked') ? L('浮层', 'Float') : L('停靠', 'Dock');
  });
  close.after(pinned);
  const title = root.querySelector('header')!;
  const key = 'shaderlab.dock.' + root.id;
  let start: number[] | undefined;
  const fit = (x: number, y: number) => {
    root.style.left = Math.max(0, Math.min(innerWidth - root.offsetWidth, x)) + 'px';
    root.style.top = Math.max(0, Math.min(innerHeight - 55, y)) + 'px';
    root.style.right = 'auto';
  };
  title.addEventListener('pointerdown', (e) => {
    if (!root.classList.contains('studio-docked') || (e.target as Element).closest('button')) return;
    const r = root.getBoundingClientRect();
    start = [e.clientX - r.x, e.clientY - r.y];
    title.setPointerCapture(e.pointerId);
  });
  title.addEventListener('pointermove', (e) => {
    if (start) fit(e.clientX - start[0]!, e.clientY - start[1]!);
  });
  title.addEventListener('lostpointercapture', () => {
    start = undefined;
  });
  root.addEventListener('pointerup', () => {
    if (root.classList.contains('studio-docked'))
      try {
        const r = root.getBoundingClientRect();
        localStorage.setItem(key, JSON.stringify([r.x, r.y, r.width, r.height]));
      } catch {}
  });
  pinned.addEventListener('click', () =>
    queueMicrotask(() => {
      if (root.classList.contains('studio-docked')) {
        try {
          const [x, y, w, h] = JSON.parse(localStorage.getItem(key) ?? 'null');
          root.style.width = w + 'px';
          root.style.height = h + 'px';
          fit(x, y);
        } catch {}
      } else root.removeAttribute('style');
    }),
  );
  (close as HTMLElement).style.order = '1';
  const off = p.app.subscribe(() => {
    if (p.app.state.session !== owner || p.app.state.route !== 'editor') root.close();
  });
  root.addEventListener('close', () => off(), { once: true });
}
export function addControls(host: HTMLElement, p: ProductPorts, update: Update, draw: () => void) {
  const choices: ControlKind[] = ['vec2', 'vec3', 'vec4', 'angle', 'direction', 'enum', 'gradient'];
  const type = select(L('扩展参数', 'Control'), choices, 'vec2');
  const add = action(L('添加控件', 'Add control'), () => {
    const current = p.app.state.project.parameters ?? [];
    const labels =
      type.field.value === 'enum'
        ? prompt('Options · A,B,C', 'A,B,C')
            ?.split(',')
            .map((s) => s.trim())
        : [];
    if (!labels) return;
    update(
      withControl(current, type.field.value as ControlKind, type.field.value + ' ' + (current.length + 1), labels),
    );
    draw();
  });
  const row = el('div', '', 'product-row');
  row.append(type.row, add);
  host.append(row);
}
export function widget(card: HTMLElement, param: ShaderParameter, p: ProductPorts, update: Update) {
  const c = param.control;
  if (!c) return;
  const values = () => p.app.state.project.parameters ?? [];
  const set = (next: Map<number, ParameterValue>) => {
    update(values().map((q) => (next.has(q.slot) ? { ...q, value: next.get(q.slot)! } : q)));
    for (const [slot, value] of next) {
      const field = card.closest('dialog')?.querySelector<HTMLInputElement>('[data-slot="' + slot + '"]');
      if (field) {
        const target = values().find((v) => v.slot === slot);
        field.value = String(target && typeof value === 'number' ? sliderPosition(target, value) : value);
        const out = field.parentElement?.querySelector('output');
        if (out) out.textContent = String(value) + (target?.unit ? ' ' + target.unit : '');
      }
    }
  };
  if (c.type === 'enum') {
    const options = select('Enum', c.labels!, c.labels![Number(param.value)]!);
    options.field.onchange = () => set(new Map([[param.slot, options.field.selectedIndex]]));
    card.append(options.row);
  } else if (c.type === 'gradient') {
    const bar = el('div', '', 'gradient-strip');
    const paint = () => {
      bar.style.background =
        'linear-gradient(90deg,' + c.slots.map((n) => values().find((q) => q.slot === n)?.value).join(',') + ')';
    };
    paint();
    card.dataset.gradient = String(c.slots[1]);
    card.addEventListener('input', paint);
    card.addEventListener('palette', paint);
    card.append(bar, el('code', 'mix(iParams[' + param.slot + '].rgb, iParams[' + c.slots[1] + '].rgb, uv.x)'));
  } else if (c.slots.length > 1) {
    const pad = el('div', 'XY', 'input-pad'),
      pin = el('i');
    pad.append(pin);
    function point(x: number, y: number) {
      const next = new Map<number, number>();
      [x, y].forEach((n, i) => {
        const q = values().find((v) => v.slot === c!.slots[i])!;
        next.set(q.slot, q.min! + n * (q.max! - q.min!));
      });
      set(next);
      pin.style.left = x * 100 + '%';
      pin.style.bottom = y * 100 + '%';
    }
    const axes = c.slots.slice(0, 2).map((slot) => values().find((q) => q.slot === slot)!);
    const pos = (q: ShaderParameter) => (100 * (Number(q.value) - q.min!)) / (q.max! - q.min!) + '%';
    pin.style.left = pos(axes[0]!);
    pin.style.bottom = pos(axes[1]!);
    const drag = (e: PointerEvent) => {
      const b = pad.getBoundingClientRect(),
        limit = (x: number) => Math.max(0, Math.min(1, x));
      point(limit((e.clientX - b.left) / b.width), limit(1 - (e.clientY - b.top) / b.height));
    };
    pad.onpointerdown = (e) => {
      pad.setPointerCapture(e.pointerId);
      drag(e);
    };
    pad.onpointermove = (e) => {
      if (pad.hasPointerCapture(e.pointerId)) drag(e);
    };
    card.append(el('code', 'iParams[' + param.slot + '].' + 'xyzw'.slice(0, c.slots.length)), pad);
  }
}
export function transition(host: HTMLElement, p: ProductPorts, update: Update, draw: () => void) {
  const seconds = input(L('预设过渡（秒）', 'Fade seconds'), '0', 'number');
  seconds.field.min = '0';
  seconds.field.max = '10';
  seconds.field.step = '.1';
  host.append(seconds.row);
  let generation = 0;
  return (preset: ParameterPreset) => {
    const from = p.app.state.project.parameters ?? [],
      owner = p.app.state.session,
      start = performance.now(),
      id = ++generation;
    let revision = p.app.state.revision;
    const tick = (now: number) => {
      if (
        id !== generation ||
        !host.isConnected ||
        !seconds.row.isConnected ||
        p.app.state.session !== owner ||
        p.app.state.revision !== revision
      )
        return;
      const t = +seconds.field.value > 0 ? Math.min(1, (now - start) / (1000 * Math.min(10, +seconds.field.value))) : 1;
      update(
        from.map((q) => {
          const b = preset.values[q.slot],
            a = q.value;
          if (b === undefined) return q;
          if (t === 1) return { ...q, value: b };
          if (typeof a === 'number' && typeof b === 'number' && q.control?.type !== 'enum')
            return { ...q, value: a + (b - a) * t };
          if (typeof a === 'string' && typeof b === 'string')
            return {
              ...q,
              value:
                '#' +
                [1, 3, 5]
                  .map((i) =>
                    Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t)
                      .toString(16)
                      .padStart(2, '0'),
                  )
                  .join(''),
            };
          return q;
        }),
      );
      revision = p.app.state.revision;
      if (t < 1) requestAnimationFrame(tick);
      else draw();
    };
    tick(start);
  };
}
