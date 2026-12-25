import { mergeScene } from './sceneGeometry.js';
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

// Static GLB preview. Deliberately never follows external URI references.
export function readMesh(buffer: ArrayBuffer) {
  const data = new DataView(buffer);
  if (
    buffer.byteLength < 32 ||
    buffer.byteLength > 32 * 1024 ** 2 ||
    data.getUint32(0, true) !== 0x46546c67 ||
    data.getUint32(4, true) !== 2 ||
    data.getUint32(8, true) !== buffer.byteLength ||
    data.getUint32(16, true) !== 0x4e4f534a
  )
    throw Error('Expected GLB 2.0 ≤ 32 MiB');
  const len = data.getUint32(12, true),
    start = 28 + len;
  if (
    start > buffer.byteLength ||
    data.getUint32(start - 4, true) !== 0x004e4942 ||
    data.getUint32(start - 8, true) !== buffer.byteLength - start
  )
    throw Error('Missing GLB BIN chunk');
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, len)));
  if (doc.buffers?.[0]?.uri) throw Error('External GLB buffers unsupported');
  function values(id: number, size: number) {
    const a = doc.accessors[id],
      b = doc.bufferViews[a.bufferView];
    if (
      !a ||
      a.sparse ||
      b.buffer !== 0 ||
      a.type !== ['', 'SCALAR', 'VEC2', 'VEC3'][size] ||
      !Number.isSafeInteger(a.count) ||
      a.count < 1 ||
      a.count > (size === 1 ? 1500000 : 500000)
    )
      throw Error('Unsupported GLB accessor');
    const bytes =
      a.componentType === 5121
        ? 1
        : a.componentType === 5123
          ? 2
          : a.componentType === (size === 1 ? 5125 : 5126)
            ? 4
            : 0;
    const offset = b.byteOffset ?? 0,
      local = a.byteOffset ?? 0,
      stride = b.byteStride ?? bytes * size;
    if (
      !bytes ||
      ![offset, local, b.byteLength, stride].every((v) => Number.isSafeInteger(v) && v >= 0) ||
      stride < bytes * size ||
      local + stride * (a.count - 1) + bytes * size > b.byteLength ||
      start + offset + b.byteLength > buffer.byteLength
    )
      throw Error('Invalid GLB buffer view');
    return Float32Array.from({ length: a.count * size }, (_, i) => {
      const at = start + offset + local + Math.floor(i / size) * stride + (i % size) * bytes;
      const v =
        bytes === 1
          ? data.getUint8(at)
          : bytes === 2
            ? data.getUint16(at, true)
            : size === 1
              ? data.getUint32(at, true)
              : data.getFloat32(at, true);
      if (!Number.isFinite(v)) throw Error('Non-finite vertex');
      return a.normalized && bytes < 4 ? v / (2 ** (8 * bytes) - 1) : v;
    });
  }
  const { positions, indices, normals, uv } = mergeScene(doc, values);
  let span = 0;
  for (let axis = 0; axis < 3; axis++) {
    let min = Infinity,
      max = -Infinity;
    for (let i = axis; i < positions.length; i += 3) {
      min = Math.min(min, positions[i]!);
      max = Math.max(max, positions[i]!);
    }
    span = Math.max(span, max - min);
    for (let i = axis; i < positions.length; i += 3) positions[i]! -= (min + max) / 2;
  }
  if (span <= 0) throw Error('Empty GLB geometry');
  for (let i = 0; i < positions.length; i++) positions[i]! *= 2 / span;
  return new Geometry3D({
    positions,
    indices,
    ...(normals ? { normals } : {}),
    textureCoordinates: [{ set: 0, data: uv }],
  });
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
