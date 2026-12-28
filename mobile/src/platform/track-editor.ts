import {
  AbsoluteLayout,
  Label,
  Color,
  type PanGestureEventData,
  type PinchGestureEventData,
} from '@nativescript/core';
import type { StudioUI } from './studio-ui';
import type { ShaderParameter } from '../../../shared/dist/domain/parameters.js';
import { sliderScale, PendingSeek } from '../slider-scale';
type Keys = NonNullable<ShaderParameter['keys']>;
const clamp = (v: number, max = 1) => Math.min(max, Math.max(0, v));
export function trackEditor(
  u: StudioUI,
  p: ShaderParameter,
  end: number,
  time: { text: string },
  seek: (t: number) => void,
  save: (keys: Keys) => Promise<void>,
  span: () => [number, number],
  clipboard: { keys: Keys; kind?: string },
) {
  const keys = p.keys ?? [],
    selected = new Set<number>(),
    board = new AbsoluteLayout();
  board.height = 166;
  board.backgroundColor = new Color('#162442');
  board.clipToBounds = true;
  const status = u.label('轻点多选，拖动键调整时间与值，双指缩放。');
  let zoom = 1,
    base = 1,
    origin = 0;
  const width = () => Math.max(1, board.getActualSize().width - 34);
  const x = (t: number) => ((t - origin) * width() * zoom) / end;
  const normalized = (v: unknown) =>
    p.kind === 'float' ? clamp((Number(v) - p.min!) / (p.max! - p.min!)) : Number(v === true || typeof v === 'string');
  const buttons = keys.map((k, i) => {
    const b = new Label();
    b.text = String(i + 1);
    b.fontSize = 12;
    b.color = new Color('#ffffff');
    b.backgroundColor = new Color('#5360ab');
    b.width = b.height = 34;
    b.textAlignment = 'center';
    b.borderRadius = 17;
    b.accessibilityLabel = p.name + ' ' + k.time + ' s ' + k.value;
    b.on('tap', () => {
      if (selected.has(i)) selected.delete(i);
      else selected.add(i);
      b.backgroundColor = new Color(selected.has(i) ? '#db6b0f' : '#5360ab');
      time.text = String(k.time);
      seek(k.time);
      status.text = '已选 ' + selected.size + ' · ' + k.value;
    });
    b.on('pan', (raw) => {
      const e = raw as PanGestureEventData;
      const t = Number(clamp(k.time + (e.deltaX * end) / (width() * zoom), 3600).toFixed(3));
      const ratio = clamp(normalized(k.value) - e.deltaY / 126);
      const value =
        p.kind === 'float'
          ? Number((p.min! + ratio * (p.max! - p.min!)).toPrecision(7))
          : p.kind === 'bool'
            ? ratio >= 0.5
            : k.value;
      AbsoluteLayout.setLeft(b, x(t));
      AbsoluteLayout.setTop(b, 126 * (1 - ratio));
      status.text = t + ' s · ' + value;
      if (e.state === 3) {
        const next = keys
          .map((item, j) => (j === i ? { ...item, time: t, value } : item))
          .sort((a, b) => a.time - b.time);
        if (next.some((v, j) => j && v.time - next[j - 1]!.time < 0.001)) {
          status.text = '关键帧时间重叠';
          draw();
          return;
        }
        void save(next).catch((e) => {
          u.note(String(e));
          draw();
        });
      }
    });
    board.addChild(b);
    return b;
  });
  function draw() {
    for (const [i, b] of buttons.entries()) {
      const k = keys[i]!,
        left = x(k.time),
        top = 126 * (1 - normalized(k.value));
      AbsoluteLayout.setLeft(b, left);
      AbsoluteLayout.setTop(b, top);
    }
  }
  board.on('layoutChanged', draw);
  board.on('pinch', (raw) => {
    const e = raw as PinchGestureEventData;
    if (e.state === 1) base = zoom;
    zoom = Math.min(16, Math.max(1, base * e.scale));
    origin = clamp(Number(time.text) - end / zoom / 2, end - end / zoom);
    draw();
  });
  u.add(board);
  const scrub = new PendingSeek((t) => {
    if (!u.closed) seek(t);
  });
  const slider = u.slider(0, 1000, Math.round((Number(time.text) * 1000) / end), (v) => {
    const t = (v * end) / 1000;
    time.text = t.toFixed(3);
    scrub.request(t);
  });
  slider.accessibilityLabel = '拖动播放头';
  u.button('复制选中关键帧', () => {
    if (!selected.size) throw Error('请先选取关键帧');
    clipboard.keys = keys.filter((_, i) => selected.has(i));
    clipboard.kind = p.kind;
    status.text = '已复制 ' + clipboard.keys.length + ' 个键';
  });
  u.button('在播放头粘贴', () => {
    if (clipboard.kind !== p.kind || !clipboard.keys.length) throw Error('请复制同类型的关键帧');
    const slice = clipboard.keys.map((k) => ({
      ...k,
      time: Number((Number(time.text) + k.time - clipboard.keys[0]!.time).toFixed(3)),
    }));
    return save(
      [...keys.filter((k) => !slice.some((v) => Math.abs(v.time - k.time) < 0.001)), ...slice].sort(
        (a, b) => a.time - b.time,
      ),
    );
  });
  if (p.kind === 'float') {
    const auto = u.toggle('自动写入 · 调整下方滑杆后在播放头插入关键帧');
    const scale = sliderScale(p.min!, p.max!, p.step!, p.mapping);
    const knob = u.slider(0, scale.limit, scale.position(Number(p.value)), (v) => {
      status.text = p.name + ' · ' + scale.value(v);
    });
    knob.on('touch', (raw) => {
      if (auto.checked && (raw as { action?: string }).action === 'up') {
        const t = Number(time.text);
        void save(
          [...keys.filter((k) => Math.abs(t - k.time) >= 0.001), { time: t, value: scale.value(knob.value) }].sort(
            (a, b) => a.time - b.time,
          ),
        ).catch((e) => u.note(String(e)));
      }
    });
  }
  let loop: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    clearInterval(loop);
    loop = undefined;
    scrub.cancel();
  };
  u.button('循环预览选区 / 停止', () => {
    if (loop) {
      stop();
      u.note('已停止');
      return;
    }
    const [a, b] = span();
    if (b <= a) throw Error('请设置区间');
    const start = Date.now();
    loop = setInterval(() => {
      try {
        u.assert();
        const t = a + (((Date.now() - start) / 1000) % (b - a));
        time.text = t.toFixed(3);
        scrub.request(t);
      } catch {
        stop();
      }
    }, 50);
  });
  u.leave(stop);
}
