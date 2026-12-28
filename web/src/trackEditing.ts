import type { GyroVector } from '../../shared/dist/domain/gyroscope.js';
type Sample = {
  mouse: number[];
  gyro: GyroVector;
  gesture?: GyroVector;
  keys?: number[];
  keyboard?: Uint8Array;
  signals?: Float32Array;
  t: number;
};
export function channel(frame: Sample, index: number) {
  if (index >= 9)
    return frame.signals?.[[0, 1, 2, 4, 5, 6, 8, 9, 10, 20, 21, 22, 23, 24, 25, 11, 7][index - 9] ?? -1] ?? 0;
  return (
    [
      frame.mouse[0],
      frame.mouse[1],
      ...frame.gyro,
      ...(frame.gesture ?? [1, 0, 0]),
      frame.keys?.length ??
        frame.keyboard?.subarray(0, 32).reduce((n, b) => n + b.toString(2).split('1').length - 1, 0) ??
        0,
    ][index] ?? 0
  );
}
export function editTrack<T extends Sample>(track: T[], start: number, end: number, speed: number, smooth: boolean) {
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

/** Map the selected signal's observed range to the destination parameter. */
export function signalKeys(frames: readonly Sample[], index: number, min: number, max: number) {
  const values = frames.map((f) => channel(f, index));
  const lo = Math.min(...values),
    hi = Math.max(...values);
  const keys: { time: number; value: number }[] = [];
  const n = Math.min(64, frames.length);
  for (let i = 0; i < n; i++) {
    const j = Math.round((i * (frames.length - 1)) / Math.max(1, n - 1)),
      time = frames[j]!.t;
    if (time > 3600) throw Error('选区超过 3600 秒，请先裁剪录制');
    if (time - (keys.at(-1)?.time ?? -1) < 0.001) continue;
    const x = (values[j]! - lo) / (hi - lo || 1);
    keys.push({ time, value: min * (1 - x) + max * x });
  }
  if (!keys.length) throw Error('请先选择包含录制帧的区间');
  return keys;
}
