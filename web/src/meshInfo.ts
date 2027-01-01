import type { Geometry3D } from '@haiyue/engine';
export const attributes = new WeakMap<
  Geometry3D,
  {
    extra?: Float32Array | undefined;
    bytes?: ArrayBuffer;
    play?: ReturnType<typeof import('./modelClip.js').attachClip> | undefined;
    source?: Geometry3D;
    key?: string;
    matrix?: number[] | undefined;
    face?: number | undefined;
  }
>();
export const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** Uniform scale and rigid rotation, with column-major translation. */
export function worldPoint(m: readonly number[], p: ArrayLike<number>, offset = 0, w = 1) {
  return [0, 1, 2].map(
    (a) => m[a]! * p[offset]! + m[a + 4]! * p[offset + 1]! + m[a + 8]! * p[offset + 2]! + (w ? w * m[a + 12]! : 0),
  );
}
export function worldBounds(b: Float32Array, m?: number[]) {
  if (!m) return b;
  const out = new Float32Array([Infinity, Infinity, Infinity, 0, -Infinity, -Infinity, -Infinity, 0]);
  for (let k = 0; k < 8; k++) {
    const p = worldPoint(m, [b[k & 1 ? 4 : 0]!, b[k & 2 ? 5 : 1]!, b[k & 4 ? 6 : 2]!]);
    for (let j = 0; j < 3; j++) {
      out[j] = Math.min(out[j]!, p[j]!);
      out[j + 4] = Math.max(out[j + 4]!, p[j]!);
    }
  }
  return out;
}
