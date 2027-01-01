import { mergeScene, type Segment } from './sceneGeometry.js';
// Static GLB preview. Deliberately never follows external URI references.
export function readContainer(buffer: ArrayBuffer) {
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
  return { doc, data, start };
}

// Only expose the first base color as an optional channel. Importing geometry
// must never replace a project's own textures or fetch remote material URLs.
export function modelBaseColor(buffer: ArrayBuffer, material = -1, slot = 'baseColorTexture') {
  const { doc, start } = readContainer(buffer);
  const entry =
    material >= 0
      ? doc.materials?.[material]
      : doc.materials?.find((m: any) => m?.pbrMetallicRoughness?.[slot] || m?.[slot]);
  const reference = entry?.pbrMetallicRoughness?.[slot] ?? entry?.[slot];
  const image = doc.images?.[doc.textures?.[reference?.index]?.source];
  if (!image) return;
  const view = doc.bufferViews?.[image.bufferView];
  const offset = view?.byteOffset ?? 0,
    size = view?.byteLength;
  if (
    view?.buffer !== 0 ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > 8 * 1024 * 1024 ||
    offset + size > buffer.byteLength - start
  )
    throw Error('底色贴图需内嵌在模型中，且不超过 8 MiB');
  const mime = image.mimeType;
  if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp')
    throw Error('底色贴图仅支持 PNG、JPEG 和 WebP');
  return { mime, bytes: new Uint8Array(buffer, start + offset, size) };
}

export function meshReader(buffer: ArrayBuffer) {
  const { doc, data, start } = readContainer(buffer);
  // One decoded accessor can back many material groups.
  const cache = new Map<string, Float32Array>();
  let retained = 0;
  function values(id: number, size: number) {
    const key = id + '/' + size;
    const hit = cache.get(key);
    if (hit) return hit;
    const result = decode(id, size);
    if (retained + result.byteLength <= 48 * 1024 * 1024) {
      cache.set(key, result);
      retained += result.byteLength;
    }
    return result;
  }
  function decode(id: number, size: number) {
    const a = doc.accessors?.[id],
      b = doc.bufferViews?.[a?.bufferView];
    if (!a || !b) throw Error('GLB 顶点或索引数据缺失');
    if (
      !a ||
      a.sparse ||
      (size === 1 && a.normalized) ||
      (size === 16 && a.componentType !== 5126) ||
      b.buffer !== 0 ||
      a.type !== (size === 16 ? 'MAT4' : ['', 'SCALAR', 'VEC2', 'VEC3', 'VEC4'][size]) ||
      !Number.isSafeInteger(a.count) ||
      a.count < 1 ||
      a.count > (size === 1 ? 1500000 : 500000)
    )
      throw Error('Unsupported GLB accessor');
    const signed = size !== 1 && (a.componentType === 5120 || a.componentType === 5122);
    const bytes =
      a.componentType === 5121 || (signed && a.componentType === 5120)
        ? 1
        : a.componentType === 5123 || (signed && a.componentType === 5122)
          ? 2
          : a.componentType === (size === 1 && a.componentType !== 5126 ? 5125 : 5126)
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
          ? signed
            ? data.getInt8(at)
            : data.getUint8(at)
          : bytes === 2
            ? signed
              ? data.getInt16(at, true)
              : data.getUint16(at, true)
            : size === 1 && a.componentType === 5125
              ? data.getUint32(at, true)
              : data.getFloat32(at, true);
      if (!Number.isFinite(v)) throw Error('Non-finite vertex');
      if (signed && a.normalized) return Math.max(-1, v / (2 ** (8 * bytes - 1) - 1));
      return a.normalized && bytes < 4 ? v / (2 ** (8 * bytes) - 1) : v;
    });
  }
  return { doc, values };
}
export function parseMesh(buffer: ArrayBuffer) {
  const { doc, values } = meshReader(buffer);
  const parts: Segment[] | undefined = Array.isArray(doc.animations) && doc.animations.length ? [] : undefined;
  const { positions, indices, normals, uv, extra } = mergeScene(
    doc,
    (id, size) => {
      if (size === 1 && doc.accessors?.[id]?.componentType === 5126) throw Error('Invalid GLB index type');
      return values(id, size);
    },
    parts,
  );
  normalizeMesh(positions);
  completeAttributes(positions, indices, normals, uv);
  return {
    ...(parts ? { animation: animationLayout(doc, parts) } : {}),
    extra,
    positions,
    indices,
    normals,
    textureCoordinates: [{ set: 0, data: uv }],
  };
}

// Count only emitted nodes. Primitives of a node share morph slots, while
// attachClip assigns each primitive its own palette of joint matrices.
function animationLayout(doc: ReturnType<typeof readContainer>['doc'], parts: Segment[]) {
  let joints = 0;
  const morphs = new Map<number, number>();
  for (const { node, primitive } of parts) {
    const skin = doc.nodes?.[node]?.skin;
    joints += Number(doc.skins?.[skin]?.joints?.length) || 1;
    morphs.set(node, Math.max(morphs.get(node) ?? 0, primitive.targets?.length ?? 0));
  }
  const tracks: number[] = doc.animations.map((clip: any) => {
    let bytes = 0;
    if (Array.isArray(clip?.channels))
      for (const ch of clip.channels) {
        const sampler = clip.samplers?.[ch?.sampler];
        const width = ch?.target?.path === 'rotation' ? 4 : ch?.target?.path === 'weights' ? 1 : 3;
        bytes +=
          4 *
          ((Number(doc.accessors?.[sampler?.input]?.count) || 0) +
            width * (Number(doc.accessors?.[sampler?.output]?.count) || 0));
      }
    return bytes;
  });
  return { joints, targets: [...morphs.values()].reduce((a, b) => a + b, 0), tracks };
}

export function normalizeMesh(positions: Float32Array) {
  let span = 0;
  const center: number[] = [];
  for (let axis = 0; axis < 3; axis++) {
    let min = Infinity,
      max = -Infinity;
    for (let i = axis; i < positions.length; i += 3) {
      min = Math.min(min, positions[i]!);
      max = Math.max(max, positions[i]!);
    }
    span = Math.max(span, max - min);
    center.push((min + max) / 2);
    for (let i = axis; i < positions.length; i += 3) positions[i]! -= (min + max) / 2;
  }
  if (span <= 0) throw Error('Empty GLB geometry');
  for (let i = 0; i < positions.length; i++) positions[i]! *= 2 / span;
  return { center, scale: 2 / span };
}
// NaN marks missing attributes only in the in-memory working arrays.
// Mesh vertices with authored normals or seams never get overwritten.
export function completeAttributes(
  positions: Float32Array,
  indices: ArrayLike<number>,
  surfaceNormals: Float32Array,
  uv: Float32Array,
) {
  let generated: Float32Array | undefined;
  for (let i = 0; i < surfaceNormals.length; i += 3) {
    if (Number.isFinite(surfaceNormals[i])) continue;
    generated ??= generateNormals(positions, indices);
    for (let j = i; j < i + 3; j++) surfaceNormals[j] = generated[j]!;
  }
  for (let i = 0; i < uv.length; i += 2) {
    if (Number.isFinite(uv[i])) continue;
    // A fallback box projection for meshes without a UV set.
    const j = (i / 2) * 3,
      x = positions[j]!,
      y = positions[j + 1]!,
      z = positions[j + 2]!;
    const a = Math.abs(surfaceNormals[j]!),
      b = Math.abs(surfaceNormals[j + 1]!),
      c = Math.abs(surfaceNormals[j + 2]!);
    uv[i] = 0.5 + 0.5 * (a > b && a > c ? z : x);
    uv[i + 1] = 0.5 - 0.5 * (b > a && b > c ? z : y);
  }
}

export function generateNormals(p: Float32Array, indices: ArrayLike<number>) {
  const out = new Float32Array(p.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i]!,
      b = 3 * indices[i + 1]!,
      c = 3 * indices[i + 2]!;
    const x = p[b]! - p[a]!,
      y = p[b + 1]! - p[a + 1]!,
      z = p[b + 2]! - p[a + 2]!;
    const u = p[c]! - p[a]!,
      v = p[c + 1]! - p[a + 1]!,
      w = p[c + 2]! - p[a + 2]!;
    for (const j of [a, b, c]) {
      out[j]! += y * w - z * v;
      out[j + 1]! += z * u - x * w;
      out[j + 2]! += x * v - y * u;
    }
  }
  for (let i = 0; i < out.length; i += 3) {
    const d = Math.hypot(out[i]!, out[i + 1]!, out[i + 2]!) || 1;
    for (let j = i; j < i + 3; j++) out[j]! /= d;
  }
  return out;
}
