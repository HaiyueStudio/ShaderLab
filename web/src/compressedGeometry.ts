import { MeshoptDecoder } from '../../vendor/model-codecs/mesh.js';
import createDraco from '../../vendor/model-codecs/draco.js';
import { glb, modelLimit } from './modelImport.js';
// This layer runs before the regular GLB accessor and scene checks. Repack
// decoded data once so saved projects don't need to run the codecs again.
type Range = { buffer: number; byteOffset?: number; byteLength: number };
type Packed = Range & { mode: string; count: number; byteStride: number; filter?: string };
type View = Range & { extensions?: { EXT_meshopt_compression?: Packed; KHR_meshopt_compression?: Packed } };
type Primitive = {
  attributes: Record<string, number>;
  indices?: number;
  extensions?: { KHR_draco_mesh_compression?: { bufferView: number; attributes: Record<string, number> } };
};
type Doc = {
  bufferViews: View[];
  accessors: any[];
  meshes: { primitives: Primitive[] }[];
  extensionsRequired?: string[];
  extensionsUsed?: string[];
  buffers: { byteLength: number }[];
};
export async function unpackGeometry(doc: Doc, data: Uint8Array) {
  const parts: Uint8Array[] = [],
    views: View[] = [];
  let length = 0;
  function slice(r: Range) {
    const offset = r.byteOffset ?? 0;
    if (
      r.buffer !== 0 ||
      !Number.isSafeInteger(offset) ||
      !Number.isSafeInteger(r.byteLength) ||
      r.byteLength <= 0 ||
      offset < 0 ||
      offset + r.byteLength > data.length
    )
      throw Error('压缩缓冲区范围无效');
    return data.subarray(offset, offset + r.byteLength);
  }
  function add(bytes: Uint8Array, source?: View) {
    const index = views.length;
    views.push({ ...source, buffer: 0, byteOffset: length, byteLength: bytes.byteLength });
    length += Math.ceil(bytes.byteLength / 4) * 4;
    if (length > modelLimit) throw Error('模型解压后超过 32 MiB');
    parts.push(bytes);
    return index;
  }
  const compressed = new Set<number>();
  for (const mesh of doc.meshes)
    for (const p of mesh.primitives) {
      const ext = p.extensions?.KHR_draco_mesh_compression;
      if (ext) compressed.add(ext.bufferView);
    }
  for (const b of doc.bufferViews) {
    const ext = b.extensions?.EXT_meshopt_compression ?? b.extensions?.KHR_meshopt_compression;
    if (!ext) {
      if (compressed.has(views.length)) add(new Uint8Array(4));
      else add(slice(b), b);
      continue;
    }
    const { count, byteStride: size, mode, filter } = ext;
    if (
      !Number.isInteger(count) ||
      count < 1 ||
      count > 1500000 ||
      !Number.isInteger(size) ||
      size < 1 ||
      size > 256 ||
      count * size !== b.byteLength ||
      length + b.byteLength > modelLimit ||
      !['ATTRIBUTES', 'INDICES', 'TRIANGLES'].includes(mode)
    )
      throw Error('Meshopt 数据大小无效');
    const bytes = new Uint8Array(b.byteLength);
    MeshoptDecoder.decodeGltfBuffer(bytes, count, size, slice(ext), mode, filter);
    delete b.extensions;
    add(bytes, b);
  }
  if (compressed.size) {
    const d = await createDraco();
    for (const mesh of doc.meshes)
      for (const p of mesh.primitives) {
        const ext = p.extensions?.KHR_draco_mesh_compression;
        if (!ext) continue;
        const raw = slice(doc.bufferViews[ext.bufferView]!);
        const decoder = new d.Decoder(),
          geometry = new d.Mesh(),
          buffer = new d.DecoderBuffer();
        try {
          buffer.Init(new Int8Array(raw.buffer, raw.byteOffset, raw.length), raw.length);
          if (!decoder.DecodeBufferToMesh(buffer, geometry).ok()) throw Error('Draco 网格解码失败');
          const n = geometry.num_points(),
            faces = geometry.num_faces();
          if (!n || n > 500000 || faces > 500000) throw Error('Draco 网格过大');
          function accessor(values: Float32Array | Uint32Array, components: number) {
            const id = doc.accessors.length;
            doc.accessors.push({
              bufferView: add(new Uint8Array(values.buffer)),
              count: values.length / components,
              type: components === 1 ? 'SCALAR' : 'VEC' + components,
              componentType: components === 1 ? 5125 : 5126,
            });
            return id;
          }
          for (const [name, id] of Object.entries(ext.attributes)) {
            if (!['POSITION', 'NORMAL', 'COLOR_0', 'TANGENT', 'TEXCOORD_0', 'TEXCOORD_1'].includes(name)) continue;
            const attr = decoder.GetAttributeByUniqueId(geometry, id);
            if (!attr?.ptr) throw Error('Draco 属性丢失');
            const size = attr.num_components();
            if (size < 2 || size > 4) throw Error('Draco 属性维度无效');
            const values = new d.DracoFloat32Array();
            try {
              if (!decoder.GetAttributeFloatForAllPoints(geometry, attr, values)) throw Error('Draco 属性读取失败');
              const original = doc.accessors[p.attributes[name]!];
              const factor = original?.normalized
                ? original.componentType === 5121
                  ? 255
                  : original.componentType === 5123
                    ? 65535
                    : 1
                : 1;
              p.attributes[name] = accessor(
                Float32Array.from({ length: n * size }, (_, i) => values.GetValue(i) / factor),
                size,
              );
            } finally {
              d.destroy(values);
            }
          }
          const ids = new Uint32Array(faces * 3),
            face = new d.DracoInt32Array();
          try {
            for (let i = 0; i < faces; i++) {
              decoder.GetFaceFromMesh(geometry, i, face);
              for (let j = 0; j < 3; j++) ids[i * 3 + j] = face.GetValue(j);
            }
          } finally {
            d.destroy(face);
          }
          p.indices = accessor(ids, 1);
          delete p.extensions!.KHR_draco_mesh_compression;
        } finally {
          d.destroy(geometry);
          d.destroy(buffer);
          d.destroy(decoder);
        }
      }
  }
  doc.bufferViews = views;
  doc.buffers = [{ byteLength: length }];
  for (const key of ['extensionsUsed', 'extensionsRequired'] as const)
    if (doc[key]) doc[key] = doc[key]!.filter((v) => !/(draco_mesh|meshopt)_compression/.test(v));
  return glb(doc, parts);
}
