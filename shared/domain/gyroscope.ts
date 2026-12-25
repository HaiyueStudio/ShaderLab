import type { ShaderProject } from './model.js';
import { includesCommon, sourceOf } from './sourceLanguage.js';

export type GyroVector = readonly [number, number, number];
export const NO_GYRO: GyroVector = [0, 0, 0];

export function gyroVector(x: number, y: number, z: number): GyroVector {
  if (![x, y, z].every((v) => Number.isFinite(v) && Number.isFinite(Math.fround(v)))) return NO_GYRO;
  return [x, y, z];
}

// Use the authored sources before translation adds builtin declarations.
export function usesGyro(project: Readonly<ShaderProject>) {
  const reads = (source: string) => /\bi(?:Gyro|Orientation|Accelerometer)\b/.test(source.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, ' '));
  const common = reads(sourceOf(project, 'common'));
  return project.passes.some((p) => {
    if (!p.enabled) return false;
    const source = sourceOf(project, p.id);
    return (common && !includesCommon(source)) || reads(source);
  });
}

// The three unused w lanes preserve the 272-byte frame ABI and all eight parameter slots.
export function writeGyro(data: Float32Array, gyro: GyroVector) {
  data[19] = gyro[0];
  data[23] = gyro[1];
  data[27] = gyro[2];
}
