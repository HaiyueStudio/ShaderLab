import type { ShaderParameter as Param } from '../../shared/dist/domain/parameters.js';
type Keys = NonNullable<Param['keys']>;
export type Batch = '复制' | '镜像' | '循环' | '等间距';
export function transformKeys(
  keys: Keys,
  chosen: Set<number>,
  mode: Batch,
  offset: number,
  fps: number,
  span: [number, number],
) {
  const group = keys.filter((k) => chosen.has(k.time));
  if (!group.length) return keys;
  const [start, end] = span,
    duration = end - start;
  const result = keys.filter((k) => !chosen.has(k.time) || mode === '复制' || mode === '循环');
  if (mode === '循环' && duration <= 0) throw Error('请至少选择两个不同时间的关键帧');
  group.forEach((k, i) => {
    if (mode === '循环' && k.time === start) return;
    const time =
      mode === '等间距'
        ? group.length <= 1
          ? k.time
          : group[0]!.time + ((group.at(-1)!.time - group[0]!.time) * i) / (group.length - 1)
        : mode === '镜像'
          ? start + end - k.time
          : mode === '循环'
            ? k.time + duration
            : k.time + (offset || duration + 1 / fps);
    const prev = group[i - 1],
      c = prev?.curve;
    if (mode === '镜像') {
      const ease = prev?.ease ?? 'linear';
      result.push({
        time,
        value: k.value,
        ease: ease === 'in' ? 'out' : ease === 'out' ? 'in' : ease,
        ...(c ? { curve: [1 - c[2], 1 - c[3], 1 - c[0], 1 - c[1]] as const } : {}),
      });
    } else result.push({ ...k, time });
  });
  result.sort((a, b) => a.time - b.time);
  if (
    result.length > 64 ||
    result.some(
      (v, i) =>
        !Number.isFinite(v.time) || v.time < 0 || v.time > 3600 || (i > 0 && v.time - result[i - 1]!.time < 0.001),
    )
  )
    throw Error('关键帧冲突、超出 0–3600 秒或超过 64 键');
  return result;
}
const library = { 呼吸: [0, 1, 0], 弹性: [0, 1, 0.55, 0.85, 0.68, 0.75], 闪烁: [0, 1, 0, 1, 0], 渐变: [0, 1] };
export const presets = Object.keys(library) as (keyof typeof library)[];
export function clip(p: Param, name: keyof typeof library, a: number, b: number): Keys {
  const series = library[name];
  return series.map((v, i) => ({
    time: a + ((b - a) * i) / (series.length - 1),
    ease: name === '闪烁' ? 'hold' : name === '渐变' ? 'linear' : 'smooth',
    value:
      p.kind === 'float'
        ? p.min! * (1 - v) + p.max! * v
        : p.kind === 'bool'
          ? v >= 0.5
          : '#' +
            Math.round(v * 255)
              .toString(16)
              .padStart(2, '0')
              .repeat(3),
  }));
}
