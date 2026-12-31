import { preparedMesh } from './preparedModel.js';
import { Geometry3D, createSphere3D, createPlane3D } from '@haiyue/engine';
import { createCylinder3D } from '@haiyue/engine/geometry';
import { orientPreviewSphere } from '../../shared/dist/domain/previewGeometry.js';

export function extraMesh(name: string) {
  if (name === 'plane') return createPlane3D({ width: 2, height: 2 });
  if (name === 'cylinder')
    return createCylinder3D({ radiusTop: 0.75, radiusBottom: 0.75, height: 1.8, radialSegments: 64 });
  const sphere = orientPreviewSphere(createSphere3D({ radius: 0.65, widthSegments: 64, heightSegments: 40 }));
  for (let i = 1; i < sphere.positions.length; i += 3) sphere.positions[i]! += sphere.positions[i]! >= 0 ? 0.6 : -0.6;
  return sphere;
}
export type Transform = { x: number; y: number; u: number; v: number; angle: number; wire: boolean };
export const defaults: Transform = { x: 1, y: 1, u: 0, v: 0, angle: 0, wire: false };
export function transformed(base: Geometry3D, options: Transform) {
  const uv = base.textureCoordinates.get(base.textureCoordinateLayout[0] ?? 0)!.slice();
  const c = Math.cos((options.angle * Math.PI) / 180),
    s = Math.sin((options.angle * Math.PI) / 180);
  for (let i = 0; i < uv.length; i += 2) {
    const x = (uv[i]! - 0.5) * options.x,
      y = (uv[i + 1]! - 0.5) * options.y;
    uv[i] = x * c - y * s + 0.5 + options.u;
    uv[i + 1] = x * s + y * c + 0.5 + options.v;
  }
  const src = base.indices!;
  const lines = options.wire ? new Uint32Array(src.length * 2) : undefined;
  if (lines)
    for (let i = 0; i < src.length; i += 3)
      lines.set([src[i]!, src[i + 1]!, src[i + 1]!, src[i + 2]!, src[i + 2]!, src[i]!], i * 2);
  return new Geometry3D({
    positions: base.positions,
    ...(base.normals ? { normals: base.normals } : {}),
    indices: lines ?? src,
    topology: lines ? 'line-list' : 'triangle-list',
    textureCoordinates: [{ set: 0, data: uv }],
  });
}
export function uvGrid() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.font = '18px monospace';
  ctx.textAlign = 'center';
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 8; j++) {
      ctx.fillStyle = (i + j) % 2 ? '#137a88' : '#103755';
      ctx.fillRect(i * 64, j * 64, 64, 64);
      ctx.strokeStyle = '#6adce5';
      ctx.strokeRect(i * 64, j * 64, 64, 64);
      ctx.fillStyle = 'white';
      ctx.fillText('ABCDEFGH'[i]! + (8 - j), i * 64 + 32, j * 64 + 38);
    }
  return canvas;
}

export function readMesh(buffer: ArrayBuffer) {
  return new Geometry3D(preparedMesh(buffer));
}

export function comparison(models: Geometry3D[]) {
  const positions: number[] = [],
    normals: number[] = [],
    indices: number[] = [],
    uv: number[] = [];
  models.forEach((g, i) => {
    const offset = positions.length / 3;
    g.indices!.forEach((v) => indices.push(v + offset));
    g.positions.forEach((v, k) => positions.push(0.46 * v + (k % 3 === 0 ? (i - 1) * 1.12 : 0)));
    g.normals!.forEach((v) => normals.push(v));
    g.textureCoordinates.get(g.textureCoordinateLayout[0] ?? 0)!.forEach((v) => uv.push(v));
  });
  return new Geometry3D({
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
    textureCoordinates: [{ set: 0, data: new Float32Array(uv) }],
  });
}
