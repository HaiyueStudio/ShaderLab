export function errorRatio(candidate: Uint8Array[], target: Uint8Array[]) {
  let total = 0,
    bytes = 0;
  for (const [i, a] of candidate.entries()) {
    const b = target[i]!;
    if (!b || a.length !== b.length) throw Error('图像大小不匹配');
    for (let j = 0; j < a.length; j++) total += Math.abs(a[j]! - b[j]!);
    bytes += a.length;
  }
  return total / bytes;
}
export const cases = [
  { width: 160, height: 90, n: 0, mouse: [0.65, 0.4, 0.3, 0.5], gyro: [0.2, 0.5, 0.1] },
  { width: 96, height: 144, n: 17, mouse: [0.1, 0.8, -0.7, -0.1], gyro: [-0.6, 0.2, 0.25] },
  { width: 128, height: 128, n: 43, mouse: [0.85, 0.65, 0.15, 0.4], gyro: [0.1, -0.15, 0.6] },
  { width: 192, height: 80, n: 67, mouse: [0.3, 0.25, -0.8, -0.6], gyro: [0, 0, 0] },
] as const;
export function heatmap(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) throw Error('画面尺寸不同');
  const out = new Uint8ClampedArray(a.length);
  for (let i = 0; i < a.length; i += 4) {
    let d = 0;
    for (let j = 0; j < 4; j++) d = Math.max(d, Math.abs(a[i + j]! - b[i + j]!));
    out[i] = 4 * d;
    out[i + 1] = Math.max(0, 2 * d - 50);
    out[i + 2] = Math.min(42, d);
    out[i + 3] = 255;
  }
  return out;
}
