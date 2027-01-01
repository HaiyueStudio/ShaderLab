import { Easing } from '@haiyue/engine/tween';
import type { CameraPath } from './sceneStyle.js';

export const curves = ['Sine', 'Linear', 'Cubic', 'Ease in', 'Ease out', 'Bézier'] as const;
// Camera keyframes are sampled from absolute shader time for deterministic export.
export function cameraFrame(path: CameraPath, time: number) {
  const keys = [path.start, ...(path.keys ?? []), path.end];
  const phase = (time / path.duration) % 1;
  const pos = (1 - Math.abs(2 * phase - 1)) * (keys.length - 1);
  const index = Math.max(0, Math.min(keys.length - 2, Math.floor(pos)));
  const t = Math.max(0, Math.min(1, pos - index));
  const easing = [Easing.sineInOut, Easing.linear, Easing.cubicInOut, Easing.quadIn, Easing.quadOut][path.curve ?? 0];
  const f = easing ? easing(t) : 3 * (1 - t) ** 2 * t * 0.1 + 3 * (1 - t) * t * t * 0.94 + t ** 3;
  return keys[index]!.map((a, i) => a + (keys[index + 1]![i]! - a) * f);
}
