import { trackEditor } from './track-editor';
import { Dialogs, Image, ImageSource, ApplicationSettings } from '@nativescript/core';
import { NativeCanvasTextures } from '@haiyue/native/engine';
import type { ShaderParameter, Ease } from '../../../shared/dist/domain/parameters.js';
import { animatedValue, transformKeys, clip, presets } from '../../../web/src/keyOperations.js';
import { channel, editTrack, signalKeys } from '../../../web/src/trackEditing.js';
import { number, type StudioUI } from './studio-ui';
import type { NativeFrame } from '../studio';
export function plot(u: StudioUI, values: number[], dots: number[] = []) {
  const raster = new NativeCanvasTextures(u.r.engine.device);
  try {
    const cv = raster.createCanvas2D(640, 156),
      c = cv.getContext('2d')!;
    c.fillStyle = '#0b1525';
    c.fillRect(0, 0, 640, 156);
    c.fillStyle = '#203349';
    for (let x = 0; x < 640; x += 64) c.fillRect(x, 0, 1, 156);
    for (let y = 12; y <= 144; y += 33) c.fillRect(0, y, 640, 1);
    const min = Math.min(...values),
      max = Math.max(...values);
    c.beginPath();
    values.forEach((v, i) => {
      const x = (i * 639) / Math.max(1, values.length - 1),
        y = 144 - ((v - min) * 132) / (max - min || 1);
      if (!i) c.moveTo(x, y);
      else c.lineTo(x, y);
    });
    c.strokeStyle = '#69e0e6';
    c.lineWidth = 3;
    c.stroke();
    c.fillStyle = '#ffbe68';
    for (const d of dots) c.fillRect(d * 632, 2, 6, 152);
    const image = new Image();
    image.height = 92;
    image.stretch = 'fill';
    image.imageSource = ImageSource.fromBase64Sync(cv.toDataURL('image/png').split(',')[1]!);
    u.add(image);
    return image;
  } finally {
    raster.dispose();
  }
}
type Keys = NonNullable<ShaderParameter['keys']>;
const lock = new WeakMap<StudioUI, Set<number>>();
export function timeline(u: StudioUI) {
  const clipboard: { keys: Keys; kind?: string } = { keys: [] };
  const doc = u.app.snapshot(),
    params = doc.parameters ?? [];
  let selected = params[0]?.slot,
    solo = false,
    cursor = u.r.status().time;
  const locked = lock.get(u) ?? new Set<number>();
  lock.set(u, locked);
  const draw = () => {
    const p = u.app.state.project.parameters?.find((p) => p.slot === selected),
      keys = p?.keys ?? [];
    const markers = u.app.state.project.markers ?? [];
    const end = Math.max(
      5,
      cursor,
      ...markers.map((m) => m.time),
      ...(u.app.state.project.parameters ?? []).flatMap((p) => p.keys?.map((k) => k.time) ?? []),
    );
    const seek = (t: number) => {
      cursor = t;
      u.app.dispatch({ type: 'preview.play', value: false });
      u.r.seek(t);
      u.note('已定位到 ' + t.toFixed(3) + ' s · 反馈缓存已重置');
    };
    const time = u.input('播放头 · 秒', cursor.toFixed(3));
    u.slider(0, 1000, Math.round((cursor * 1000) / end), (v) => {
      const t = (v * end) / 1000;
      time.text = t.toFixed(3);
      if (p) u.note(p.name + ' = ' + animatedValue(p, t));
    });
    u.button('定位预览', () => seek(number(time, 0, 86400)));
    for (const m of markers) {
      u.button(m.time + ' s · ' + m.name, () => {
        time.text = String(m.time);
        seek(m.time);
      });
    }
    const mark = u.input('标记名', 'Marker ' + (markers.length + 1));
    u.button('写入 / 更新标记', async () => {
      const t = number(time, 0, 86400);
      await u.change(
        (d) =>
          (d.markers = [...markers.filter((m) => m.time !== t), { time: t, name: mark.text ?? '' }].sort(
            (a, b) => a.time - b.time,
          )),
      );
      u.show(draw);
    });
    if (markers.length)
      u.button('删除播放头处标记', async () => {
        await u.change((d) => (d.markers = markers.filter((m) => Math.abs(m.time - number(time)) > 0.00051)));
        u.show(draw);
      });
    if (!p) {
      u.label('请先在参数与预设中添加参数。');
      return;
    }
    u.button(solo ? '显示全部轨道' : '仅看当前轨道', () => {
      solo = !solo;
      u.show(draw);
    });
    for (const a of u.app.state.project.parameters ?? []) {
      if (solo && a.slot !== selected) continue;
      u.button(
        (a.slot === selected ? '● ' : '') +
          (a.group ? a.group + ' / ' : '') +
          a.name +
          ' · ' +
          (a.keys?.length ?? 0) +
          ' 键',
        () => {
          selected = a.slot;
          u.show(draw);
        },
      );
      const series = Array.from({ length: 201 }, (_, i) => animatedValue(a, (i * end) / 200));
      plot(
        u,
        series.map((v) => (typeof v === 'string' ? parseInt(v.slice(1, 3), 16) : Number(v))),
        a.keys?.map((k) => k.time / end),
      );
    }
    u.label('0 – ' + end.toFixed(2) + ' s · 橙色为关键帧，颜色轨显示 R 分量');
    u.button(locked.has(p.slot) ? '解锁轨道' : '锁定轨道', () => {
      if (locked.has(p.slot)) locked.delete(p.slot);
      else locked.add(p.slot);
      u.show(draw);
    });
    if (locked.has(p.slot)) return;
    const update = async (next: Keys, repeat = p.repeat ?? 'once') => {
      await u.change((d) => {
        const a = d.parameters!.find((v) => v.slot === p.slot)!;
        a.keys = next;
        if (repeat === 'cycle' || repeat === 'mirror') a.repeat = repeat;
        else delete a.repeat;
      });
      u.show(draw);
    };
    const repeat = u.select('循环', ['once', 'cycle', 'mirror'] as const, p.repeat ?? 'once');
    u.button('应用循环方式', () => update(keys, repeat()));
    let editing: number | undefined;
    const value = u.input('值 · ' + p.kind, animatedValue(p, cursor));
    let easing: Ease = 'linear';
    const curve = u.input('贝塞尔控制点 x1,y1,x2,y2', '0.25,0.1,0.25,1');
    const easingText = u.label('linear');
    u.select('切换缓动', ['linear', 'in', 'out', 'smooth', 'hold', 'bezier'] as const, 'linear', (v) => {
      easingText.text = easing = v;
    });
    u.button('预览贝塞尔曲线', () => {
      const [a, b, c, d] = curve.text.split(',').map(Number);
      if (![a, b, c, d].every((v) => Number.isFinite(v) && v! >= 0 && v! <= 1)) throw Error('请填写 4 个 0–1 的控制点');
      const cubic = (t: number, x: number, y: number) => 3 * (1 - t) ** 2 * t * x + 3 * (1 - t) * t * t * y + t ** 3;
      plot(
        u,
        Array.from({ length: 121 }, (_, i) => {
          let l = 0,
            h = 1;
          for (let n = 0; n < 15; n++) {
            const t = (h + l) / 2;
            if (cubic(t, a!, c!) < i / 120) l = t;
            else h = t;
          }
          return cubic((h + l) / 2, b!, d!);
        }),
      );
      easingText.text = easing = 'bezier';
    });
    for (const k of keys)
      u.button(k.time + ' s  ·  ' + k.value + '  ·  ' + (k.ease ?? 'linear'), () => {
        editing = k.time;
        time.text = String(k.time);
        value.text = String(k.value);
        easingText.text = easing = k.ease ?? 'linear';
        curve.text = k.curve?.join(',') ?? '0.25,0.1,0.25,1';
        seek(k.time);
      });
    u.button('添加或移动所选关键帧', () => {
      const t = number(time, 0, 3600),
        v =
          p.kind === 'float'
            ? number(value, p.min, p.max)
            : p.kind === 'bool'
              ? /^(true|1)$/i.test(value.text ?? '')
              : (value.text ?? '');
      const next = keys.filter((k) => k.time !== (editing ?? t));
      next.push({
        time: t,
        value: v,
        ease: easing,
        ...(easing === 'bezier'
          ? { curve: curve.text!.split(',').map(Number) as [number, number, number, number] }
          : {}),
      });
      cursor = t;
      return update(next.sort((a, b) => a.time - b.time));
    });
    const start = u.input('选区起点', keys[0]?.time ?? 0),
      finish = u.input('选区终点', keys.at(-1)?.time ?? 2);
    const span = (): [number, number] => {
      const a = number(start, 0, 3600);
      return [a, number(finish, a, 3600)];
    };
    trackEditor(u, p, end, time, seek, update, span, clipboard);
    const chosen = () => {
      const [a, b] = span();
      return new Set(keys.filter((k) => k.time >= a && k.time <= b).map((k) => k.time));
    };
    const mode = u.select('批量编辑', ['复制', '镜像', '循环', '等间距'] as const, '复制'),
      offset = u.input('复制偏移 · 0 自动', 0);
    u.button('变换选区', () => update(transformKeys(keys, chosen(), mode(), number(offset), 30, span())));
    u.button('删除选区', () => {
      const group = chosen();
      return update(keys.filter((k) => !group.has(k.time)));
    });
    const preset = u.select('预设片段', presets, '呼吸');
    const insert = (items: Keys) => {
      const group = chosen();
      return update([...keys.filter((k) => !group.has(k.time)), ...items].sort((a, b) => a.time - b.time));
    };
    u.button('用片段替换选区', () => insert(clip(p, preset(), ...span())));
    const key = 'studio.clip.' + p.kind;
    u.button('收藏选区为片段', () => {
      const group = chosen(),
        items = keys.filter((k) => group.has(k.time));
      if (!items.length) throw Error('未选中关键帧');
      ApplicationSettings.setString(key, JSON.stringify(items));
      u.note('已保存到本机 ' + p.kind + ' 片段');
    });
    if (ApplicationSettings.hasKey(key))
      u.button('插入本机片段', () => {
        const [a, b] = span(),
          items = JSON.parse(ApplicationSettings.getString(key)!) as Keys,
          first = items[0]!.time;
        return insert(
          items.map((k) => ({ ...k, time: a + ((k.time - first) * (b - a)) / (items.at(-1)!.time - first || 1) })),
        );
      });
  };
  u.show(draw);
}
export function recordings(u: StudioUI) {
  const s = u.s,
    play = () => {
      u.r.reset();
      u.app.dispatch({ type: 'preview.play', value: true });
    };
  const refresh = () => {
    s.changed();
    u.show(recordings);
  };
  const name = u.input('录制名称', s.takes[s.index]?.name ?? 'Take ' + (s.takes.length + 1));
  u.label('记录触摸、手势、键盘与陀螺仪。每次最多 18000 帧，最多保存 12 条。');
  if (!s.recording)
    u.button('新建录制并返回预览', async () => {
      s.capture(name.text || 'Take');
      play();
      u.r.setPlaying(true);
      await u.close();
    });
  if (s.recording || s.replay) {
    u.button('停止 · ' + s.track.length + ' 帧', async () => {
      s.stop();
      await s.flushHits();u.assert();
      u.r.releaseInput();
      u.r.setPlaying(u.r.playing);
      refresh();
    });
    if (s.recording) return;
  }
  for (const [i, t] of s.takes.entries())
    u.button((i === s.index ? '● ' : '') + t.name + ' · ' + t.frames.length + ' 帧', () => {
      s.stop();
      s.index = i;
      refresh();
    });
  const take = s.takes[s.index];
  if (!take) return;
  u.button('重命名', () => {
    take.name = name.text || 'Take';
    refresh();
  });
  u.button('删除当前录制', () => {
    s.stop();
    s.takes.splice(s.index, 1);
    s.index = 0;
    refresh();
  });
  if (!take.frames.length) return;
  u.button('回放', async () => {
    s.stop();
    await s.flushHits();u.assert();
    s.replay = true;
    play();
    await u.close();
  });
  const fields = [
    '鼠标 X',
    '鼠标 Y',
    '陀螺仪 X',
    '陀螺仪 Y',
    '陀螺仪 Z',
    '缩放',
    '旋转',
    '压力',
    '按键数',
    '加速度 X',
    '加速度 Y',
    '加速度 Z',
    '俯仰',
    '横滚',
    '偏航',
    '重力 X',
    '重力 Y',
    '重力 Z',
    '低频',
    '中频',
    '高频',
    '音量',
    '起音',
    '节拍相位',
    '触点数',
    '笔尖方位',
  ];
  const selected = u.select('信号', fields, fields[0]!);
  const samples = () =>
    take.frames
      .filter((_, i) => i % Math.ceil(take.frames.length / 500) === 0)
      .map((f) => channel(f, fields.indexOf(selected())));
  let chart = plot(u, samples());
  u.button('刷新曲线', () => {
    chart.visibility = 'collapse';
    chart = plot(u, samples());
  });
  const a = u.input('开始时间', 0),
    b = u.input('结束时间', take.frames.at(-1)!.t),
    speed = u.input('速度', 1),
    smooth = u.toggle('平滑信号');
  const edited = () => editTrack(take.frames, number(a, 0), number(b, 0), number(speed, 0.01, 100), smooth.checked);
  const add = (frames: NativeFrame[]) => {
    if (s.takes.length >= 12 || frames.length > 18000) throw Error('超出录制数量或帧数限制');
    s.stop();
    s.index = s.takes.length;
    s.takes.push({ name: take.name + ' · 编辑', frames });
    refresh();
  };
  u.button('剪辑并另存', () => add(edited()));
  if (s.takes.length > 1) {
    const other = u.select(
      '追加录制',
      s.takes.map((t, i) => i + ' · ' + t.name),
      '0 · ' + s.takes[0]!.name,
    );
    u.button('拼接并另存', () => {
      const frames = edited(),
        offset = frames.at(-1)!.t + 1 / 60;
      add(frames.concat(s.takes[parseInt(other())]!.frames.map((f) => ({ ...f, t: f.t + offset }))));
    });
  }
  for (const p of u.app.state.project.parameters ?? [])
    if (p.kind === 'float') {
      const isLocked = () => lock.get(u)?.has(p.slot);
      if (isLocked()) {
        u.label(p.name + ' · 轨道已锁定');
        continue;
      }
      u.button('信号转关键帧 · ' + p.name, async () => {
        if (isLocked()) throw Error('轨道已锁定');
        const keys = signalKeys(edited(), fields.indexOf(selected()), p.min!, p.max!);
        const count = p.keys?.length ?? 0;
        if (
          count &&
          !(await Dialogs.confirm({
            title: '替换 ' + p.name + ' 的 ' + count + ' 个关键帧？',
            message: '将写入 ' + keys.length + ' 个关键帧',
            okButtonText: '替换',
            cancelButtonText: '取消',
          }))
        )
          return;
        u.assert();
        if (isLocked()) throw Error('轨道已锁定');
        await u.change((d) => (d.parameters!.find((v) => v.slot === p.slot)!.keys = keys));
        u.note('已写入 ' + keys.length + ' 键');
      });
    }
}
