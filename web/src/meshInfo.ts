import type { Geometry3D } from '@haiyue/engine';
export const attributes = new WeakMap<
  Geometry3D,
  {
    extra?: Float32Array | undefined;
    local?: Float32Array | undefined;
    matrix?: number[] | undefined;
    face?: number | undefined;
  }
>();
export const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
