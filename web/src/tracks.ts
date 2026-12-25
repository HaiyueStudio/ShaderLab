import { action, productElement as el, select } from './toolDialog.js';
import type { ShaderParameter, Ease } from '../../shared/dist/domain/parameters.js';
import { localizeText as L } from '../../shared/dist/views/i18n.js';
type Keys = NonNullable<ShaderParameter['keys']>;
export function trackEditor() {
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
    let chosen = keys[0];
    const ease = select<Ease>(L('缓动', 'Ease'), ['linear', 'smooth', 'in', 'out', 'hold'], chosen?.ease ?? 'linear');
    const info = el('output', chosen ? chosen.time + 's' : '—');
    const selectKey = (k: Keys[number]) => {
      chosen = k;
      info.textContent = k.time + 's';
      ease.field.value = k.ease ?? 'linear';
    };
    const error = (e: unknown) => {
      info.textContent = String(e);
    };
    ease.field.onchange = () => {
      if (chosen) void apply({ ...chosen, ease: ease.field.value as Ease }, chosen).catch(error);
    };
    for (const k of keys) {
      const marker = el('button');
      marker.title = k.time + 's · ' + k.value;
      marker.ariaLabel = marker.title;
      marker.style.left = (k.time / max) * 100 + '%';
      const target = (e: PointerEvent) => {
        const rect = track.getBoundingClientRect();
        return Math.max(0, Math.min(max, Math.round(((e.clientX - rect.left) * max * 60) / rect.width) / 60));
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
    card.append(track, tools);
  };
}
