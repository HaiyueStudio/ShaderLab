import { Geometry3D, simplifyGeometryTriangles } from '@haiyue/engine/geometry';
import { attributes } from './meshInfo.js';
import { parseMesh } from './glb.js';
// QEM interpolates continuous custom streams. Each primitive owns its vertices,
// so discrete material/part IDs stay constant across each collapse.
const lod = new WeakMap<Geometry3D | ArrayBuffer, { level: number; mesh: Geometry3D }>();
export function simplified(base: Geometry3D, level: number) {
  if (!level) return base;
  const id = attributes.get(base)?.bytes ?? base;
  const hit = lod.get(id);
  if (hit?.level === level) return hit.mesh;
  const extra = attributes.get(base)?.extra;
  const source = extra
    ? new Geometry3D({
        positions: base.positions,
        indices: base.indices!,
        ...(base.normals ? { normals: base.normals } : {}),
        textureCoordinates: [{ set: 0, data: base.textureCoordinates.get(0)! }],
        customAttributes: [0, 1, 2].map((channel) => ({
          name: 'packed' + channel,
          location: channel + 6,
          format: 'float32x4' as const,
          itemSize: 4,
          data: Float32Array.from(
            { length: base.vertexCount * 4 },
            (_, i) => extra[Math.floor(i / 4) * 12 + channel * 4 + (i % 4)]!,
          ),
        })),
      })
    : base;
  const mesh = simplifyGeometryTriangles(source, { targetRatio: 1 - level * 0.25, preserveBoundary: true });
  if (extra) {
    const packed = new Float32Array(mesh.vertexCount * 12);
    for (let c = 0; c < 3; c++) {
      const a = mesh.customAttributes.get('packed' + c)!.data;
      for (let j = 0; j < a.length; j++) packed[Math.floor(j / 4) * 12 + c * 4 + (j % 4)] = a[j]!;
    }
    for (let j = 10; j < packed.length; j += 12) {
      packed[j] = Math.round(packed[j]!);
      packed[j + 1] = Math.round(packed[j + 1]!);
    }
    mesh.customAttributes.clear();
    attributes.set(mesh, { extra: packed });
  }
  lod.set(id, { level, mesh });
  return mesh;
}

// Only immutable model bytes cross the worker boundary. Keep all buffers on
// the original mesh intact for undo and for toggling back to full detail.
export function hasDetail(bytes: ArrayBuffer, level: number) {
  return !level || lod.get(bytes)?.level === level;
}
export function buildDetail(bytes: ArrayBuffer, level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 3) throw Error('无效的网格简化级别');
  const decoded = parseMesh(bytes);
  const base = new Geometry3D(decoded);
  attributes.set(base, { extra: decoded.extra });
  const mesh = simplified(base, level);
  return [
    mesh.positions,
    new Uint32Array(mesh.indices!),
    mesh.normals!,
    mesh.textureCoordinates.get(0)!,
    attributes.get(mesh)!.extra!,
  ].map((v) => v.buffer as ArrayBuffer);
}
export function rememberDetail(bytes: ArrayBuffer, level: number, data: ArrayBuffer[]) {
  const [positions, indices, normals, uv, extra] = data;
  if (
    !positions ||
    !indices?.byteLength ||
    !normals ||
    !uv ||
    !extra ||
    positions.byteLength % 12 ||
    indices.byteLength % 12 ||
    positions.byteLength !== normals.byteLength ||
    uv.byteLength * 3 !== positions.byteLength * 2 ||
    extra.byteLength !== positions.byteLength * 4
  )
    throw Error('简化网格数据不完整');
  const mesh = new Geometry3D({
    positions: new Float32Array(positions),
    indices: new Uint32Array(indices),
    normals: new Float32Array(normals),
    textureCoordinates: [{ set: 0, data: new Float32Array(uv) }],
  });
  attributes.set(mesh, { extra: new Float32Array(extra) });
  lod.set(bytes, { level, mesh });
}
