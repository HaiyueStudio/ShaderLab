import { action, input, productElement as el, select } from './toolDialog.js';
import type { ShaderParameter, Ease } from '../../shared/dist/domain/parameters.js';
import { localizeText as L } from '../../shared/dist/views/i18n.js';
type Keys = NonNullable<ShaderParameter['keys']>;
export function trackEditor(fps = () => 60) {
  const linked = new Set<number>();
  const selections = new Map<number, number>();
  let clipboard: Keys[number] | undefined;
  return (
    card: HTMLElement,
    param: ShaderParameter,
    time: HTMLInputElement,
    end: HTMLInputElement,
    write: (list: Keys) => Promise<void>,
    jump: (t: number) => Promise<void>,
  ) => {
    const keys = param.keys ?? [],
      track = el('div', '', 'key-track'),
      tools = el('div', '', 'product-row');
    const max = Math.max(1, +end.value, ...keys.map((k) => k.time));
    const apply = (item: Keys[number], old?: Keys[number]) =>
      write(
        [...keys.filter((k) => k !== old && Math.abs(k.time - item.time) > 0.0005), item].sort(
          (a, b) => a.time - b.time,
        ),
      );
    let chosen = keys.find((k) => k.time === selections.get(param.slot)) ?? keys[0];
    const ease = select<Ease>(
      L('缓动', 'Ease'),
      ['linear', 'smooth', 'in', 'out', 'hold', 'bezier'],
      chosen?.ease ?? 'linear',
    );
    const editor = el('canvas');
    editor.width = 320;
    editor.height = 140;
    editor.className = 'studio-chart';
    editor.ariaLabel = '贝塞尔控制点';
    editor.style.touchAction = 'none';
    let curve: [number, number, number, number] = [0.25, 0.1, 0.75, 0.9],
      handle = -1;
    const paint = () => {
      const g = editor.getContext('2d')!;
      const [x, y, u, v] = curve;
      g.clearRect(0, 0, 320, 140);
      g.strokeStyle = '#738896';
      g.beginPath();
      g.moveTo(8, 132);
      g.lineTo(8 + 304 * x, 132 - 124 * y);
      g.moveTo(312, 8);
      g.lineTo(8 + 304 * u, 132 - 124 * v);
      g.stroke();
      g.strokeStyle = g.fillStyle = '#66e9da';
      g.beginPath();
      g.moveTo(8, 132);
      g.bezierCurveTo(8 + 304 * x, 132 - 124 * y, 8 + 304 * u, 132 - 124 * v, 312, 8);
      g.stroke();
      for (const i of [0, 2]) {
        g.beginPath();
        g.arc(8 + curve[i]! * 304, 132 - curve[i + 1]! * 124, 6, 0, Math.PI * 2);
        g.fill();
      }
    };
    const show = () => {
      editor.hidden = chosen?.ease !== 'bezier';
      curve = [...(chosen?.curve ?? [0.25, 0.1, 0.75, 0.9])];
      paint();
    };
    const point = (e: PointerEvent) => {
      const r = editor.getBoundingClientRect(),
        bound = (a: number) => Math.max(0, Math.min(1, a));
      return [
        bound((((e.clientX - r.left) * 320) / r.width - 8) / 304),
        bound((132 - ((e.clientY - r.top) * 140) / r.height) / 124),
      ] as const;
    };
    const link = input('联动两端控制柄', '', 'checkbox');
    link.field.checked = linked.has(param.slot);
    link.field.onchange = () => {
      if (link.field.checked) linked.add(param.slot);
      else linked.delete(param.slot);
    };
    const preset = select('贝塞尔预设', ['自定义', '缓入缓出', '加速', '减速'], '自定义');
    preset.field.onchange = () => {
      if (!chosen || !preset.field.selectedIndex) return;
      const values: [number, number, number, number][] = [
        [0.42, 0, 0.58, 1],
        [0.42, 0, 1, 1],
        [0, 0, 0.58, 1],
      ];
      void apply({ ...chosen, ease: 'bezier', curve: values[preset.field.selectedIndex - 1]! }, chosen).catch(error);
    };
    editor.onpointerdown = (e) => {
      const [x, y] = point(e);
      handle = Math.hypot(x - curve[0], y - curve[1]) < Math.hypot(x - curve[2], y - curve[3]) ? 0 : 2;
      editor.setPointerCapture(e.pointerId);
    };
    editor.onpointermove = (e) => {
      if (handle < 0) return;
      [curve[handle], curve[handle + 1]] = point(e);
      if (link.field.checked) {
        curve[2 - handle] = 1 - curve[handle]!;
        curve[3 - handle] = 1 - curve[handle + 1]!;
      }
      paint();
    };
    editor.onpointerup = () => {
      handle = -1;
      if (chosen) void apply({ ...chosen, curve }, chosen).catch(error);
    };
    editor.onpointercancel = () => {
      handle = -1;
      show();
    };
    show();
    const info = el('output', chosen ? chosen.time + 's' : '—');
    const selectKey = (k: Keys[number]) => {
      selections.set(param.slot, k.time);
      chosen = k;
      show();
      info.textContent = k.time + 's';
      ease.field.value = k.ease ?? 'linear';
    };
    const error = (e: unknown) => {
      info.textContent = String(e);
    };
    ease.field.onchange = () => {
      if (chosen) {
        chosen = { ...chosen, ease: ease.field.value as Ease };
        show();
        void apply(
          chosen,
          keys.find((k) => k.time === chosen?.time),
        ).catch(error);
      }
    };
    for (const k of keys) {
      const marker = el('button');
      marker.title = k.time + 's · ' + k.value;
      marker.ariaLabel = marker.title;
      marker.style.left = (k.time / max) * 100 + '%';
      const target = (e: PointerEvent) => {
        const rect = track.getBoundingClientRect();
        return Math.max(0, Math.min(max, Math.round(((e.clientX - rect.left) * max * fps()) / rect.width) / fps()));
      };
      marker.onpointerdown = (e) => {
        marker.setPointerCapture(e.pointerId);
        selectKey(k);
      };
      marker.onpointermove = (e) => {
        if (marker.hasPointerCapture(e.pointerId)) {
          const t = target(e);
          info.textContent = t.toFixed(3) + 's';
          marker.style.left = (t / max) * 100 + '%';
        }
      };
      marker.onpointerup = (e) => {
        const t = target(e);
        if (Math.abs(t - k.time) > (max / track.clientWidth) * 3) void apply({ ...k, time: t }, k).catch(error);
        else {
          marker.style.left = (k.time / max) * 100 + '%';
          void jump(k.time).catch(error);
        }
      };
      marker.onclick = (e) => {
        selectKey(k);
        if (e.detail === 0) void jump(k.time).catch(error);
      };
      track.append(marker);
    }
    tools.append(
      info,
      ease.row,
      action(L('复制键', 'Copy key'), () => {
        if (chosen) {
          clipboard = { ...chosen };
          info.textContent = '✓';
        }
      }),
      action(L('粘贴键', 'Paste key'), () => {
        if (clipboard) return apply({ ...clipboard, time: +time.value });
      }),
    );
    card.append(track, tools, preset.row, link.row, editor);
  };
}
