import { action, input, select, productElement as el, type ProductPorts } from './toolDialog.js';
import { studioExtra, updateTakes, type Take } from './studioExtras.js';
import type { Sample } from './studioInput.js';
type Track = Take['track'];
const channels = ['鼠标 X', '鼠标 Y', '陀螺仪 X', '陀螺仪 Y', '陀螺仪 Z', '缩放', '旋转', '压力', '按键数'];
export function channel(frame: Sample, index: number) {
  return (
    [frame.mouse[0], frame.mouse[1], ...frame.gyro, ...(frame.gesture ?? [1, 0, 0]), frame.keys.length][index] ?? 0
  );
}
export function editTrack(track: Track, start: number, end: number, speed: number, smooth: boolean) {
  if (!(start >= 0 && end >= start && speed >= 0.01 && speed <= 100)) throw Error('请检查区间与速度（0.01–100）');
  const list = track.filter((f) => f.t >= start && f.t <= end);
  if (!list.length) throw Error('所选区间没有数据');
  return list.map((f, i) => {
    const frame = { ...f, t: (f.t - list[0]!.t) / speed };
    if (smooth) {
      const avg = (n: number) => (channel(list[i - 1] ?? f, n) + 2 * channel(f, n) + channel(list[i + 1] ?? f, n)) / 4;
      frame.mouse = [avg(0), avg(1), ...f.mouse.slice(2)];
      frame.gyro = [avg(2), avg(3), avg(4)];
      frame.gesture = [avg(5), avg(6), avg(7)];
    }
    return frame;
  });
}
export function recordingTools(p: ProductPorts, root: HTMLDialogElement, host: HTMLElement) {
  const r = p.runtime()!,
    s = r.input,
    { session, project } = p.app.state,
    id = project.id;
  const title = input('录制名称', ''),
    picker = select<string>('本机录制', [], ''),
    type = select('曲线', channels, channels[0]!),
    start = input('裁剪起点', '0', 'number'),
    end = input('裁剪终点', '0', 'number'),
    speed = input('播放倍速', '1', 'number'),
    smooth = input('平滑曲线', '', 'checkbox'),
    canvas = el('canvas'),
    panel = el('details');
  const slots = project.parameters?.filter((v) => v.kind === 'float') ?? [];
  const slot = select(
    '数值参数',
    slots.map((v) => v.slot + ' · ' + v.name),
    '',
  );
  slot.field.selectedIndex = 0;
  const check = () => {
    if (!root.open || session !== p.app.state.session || s !== r.input || s.recording) throw Error('请停止录制后重试');
  };
  canvas.width = 480;
  canvas.height = 128;
  canvas.className = 'studio-chart';
  canvas.style.touchAction = 'none';
  const paint = () => {
    const g = canvas.getContext('2d')!,
      values = s.track.map((v) => channel(v, type.field.selectedIndex));
    g.clearRect(0, 0, 480, 128);
    if (!values.length) return;
    const lo = Math.min(...values),
      hi = Math.max(...values),
      x = (t: number) => (480 * t) / (s.track.at(-1)!.t || 1);
    g.fillStyle = '#51ded928';
    g.fillRect(x(+start.field.value), 0, x(+end.field.value - +start.field.value), 128);
    g.beginPath();
    g.strokeStyle = '#65e5de';
    values.forEach((v, i) => g.lineTo(x(s.track[i]!.t), 120 - (110 * (v - lo)) / (hi - lo || 1)));
    g.stroke();
    g.fillStyle = '#eee';
    g.fillText(lo.toFixed(3) + ' – ' + hi.toFixed(3), 8, 14);
  };
  let anchor = 0;
  const at = (e: PointerEvent) => Math.max(0, Math.min(1, e.offsetX / canvas.clientWidth)) * (s.track.at(-1)?.t ?? 0);
  canvas.onpointerdown = (e) => {
    anchor = at(e);
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) {
      start.field.value = String(Math.min(anchor, at(e)));
      end.field.value = String(Math.max(anchor, at(e)));
      paint();
    }
  };
  type.field.onchange = start.field.oninput = end.field.oninput = paint;
  const refresh = () => {
    start.field.value = '0';
    end.field.value = String(s.track.at(-1)?.t ?? 0);
    paint();
  };
  let list: Take[] = [];
  const show = (items: Take[]) => {
    list = items;
    picker.field.replaceChildren(...list.map((v) => new Option(v.name + ' · ' + v.track.length + ' 帧', v.id)));
  };
  const current = () => {
    const x = list.find((v) => v.id === picker.field.value);
    if (!x) throw Error('请选择录制');
    return x;
  };
  const loaded = studioExtra<Take[]>('takes:' + id)
    .then((v) => show(v ?? []))
    .catch((e) => panel.append(el('p', String(e))));
  async function save() {
    await loaded;
    check();
    if (!s.track.length) return;
    const take = {
      id: crypto.randomUUID(),
      name: title.field.value.trim().slice(0, 64) || new Date().toLocaleString(),
      track: structuredClone(s.track),
    };
    show(await updateTakes(id, (old) => (old.length >= 12 ? old : [take, ...old])));
    if (!list.some((v) => v.id === take.id)) throw Error('本机已保存 12 条，请先删除不需要的录制');
  }
  async function replace(next: Track) {
    check();
    if (next.length > 18000) throw Error('最多 18000 帧');
    if (s.track.length) await save();
    check();
    s.replay = false;
    s.track = structuredClone(next);
    s.reset();
    r.invalidateInput();
    refresh();
    await r.saveInput();
  }
  const edit = () => editTrack(s.track, +start.field.value, +end.field.value, +speed.field.value, smooth.field.checked);
  panel.append(
    el('summary', '录制库与曲线编辑'),
    title.row,
    action('保存当前录制', save),
    picker.row,
    action('载入', () => replace(current().track)),
    action('合并到末尾', () => {
      const offset = (s.track.at(-1)?.t ?? -1 / 60) + 1 / 60;
      return replace([...s.track, ...current().track.map((v) => ({ ...v, t: v.t + offset }))]);
    }),
    action('删除所选记录', async () => {
      const target = current();
      if (confirm('删除 ' + target.name + '？'))
        show(await updateTakes(id, (a) => a.filter((v) => v.id !== target.id)));
    }),
    type.row,
    canvas,
    el('small', '拖动图表选区。载入、裁剪与合并时自动保留原录制。'),
    start.row,
    end.row,
    speed.row,
    smooth.row,
    action('应用裁剪与变速', () => replace(edit())),
    slot.row,
    action('将选区映射到参数范围（最多 64 键）', async () => {
      check();
      const dest = slots[slot.field.selectedIndex];
      if (!dest) throw Error('请先添加数值参数');
      const frames = edit(),
        values = frames.map((v) => channel(v, type.field.selectedIndex)),
        lo = Math.min(...values),
        hi = Math.max(...values),
        n = Math.min(64, frames.length);
      p.app.change((doc) => {
        const v = doc.parameters!.find((v) => v.slot === dest.slot)!;
        const keys: NonNullable<typeof v.keys> = [];
        for (let i = 0; i < n; i++) {
          const j = Math.round((i * (frames.length - 1)) / Math.max(1, n - 1)),
            time = frames[j]!.t;
          if (time - (keys.at(-1)?.time ?? -1) < 0.001) continue;
          const x = (values[j]! - lo) / (hi - lo || 1);
          keys.push({ time, value: v.min! * (1 - x) + x * v.max! });
        }
        v.keys = keys;
      });
      p.changed();
      await p.compile();
    }),
  );
  host.append(panel);
  refresh();
  return { save, refresh };
}
