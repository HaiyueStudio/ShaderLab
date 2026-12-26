import { mergeScene } from './sceneGeometry.js';
// Static GLB preview. Deliberately never follows external URI references.
export function parseMesh(buffer: ArrayBuffer) {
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
  return {
    positions,
    indices,
    ...(normals ? { normals } : {}),
    textureCoordinates: [{ set: 0, data: uv }],
  };
}
