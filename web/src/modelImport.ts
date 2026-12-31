import { completeAttributes, normalizeMesh } from './glb.js';
import { utf8Bytes } from '../../shared/dist/domain/engineExport.js';
export const modelLimit = 32 * 1024 * 1024;
const align = (n: number) => Math.ceil(n / 4) * 4;
type Reader = (name: string) => Promise<ArrayBuffer>;
type BufferView = { buffer: number; byteOffset?: number; byteLength: number };
type Document = {
  asset: { version: string };
  buffers: { uri?: string; byteLength: number }[];
  bufferViews: BufferView[];
  images?: { uri?: string; bufferView?: number; mimeType?: string }[];
  extensionsRequired?: string[];
};
const checkSize = (n: number) => {
  if (!Number.isSafeInteger(n) || n <= 0 || n > modelLimit)
    throw Error('模型文件或合并后的模型超过 32 MiB，或内容为空');
};
function glb(doc: unknown, parts: Uint8Array[]) {
  const json = utf8Bytes(JSON.stringify(doc)),
    start = 28 + align(json.length);
  const length = parts.reduce((n, p) => n + align(p.length), start);
  checkSize(length);
  const dst = new Uint8Array(length),
    view = new DataView(dst.buffer);
  const word = (i: number, n: number) => view.setUint32(i, n, true);
  word(0, 0x46546c67);
  word(4, 2);
  word(8, length);
  word(12, start - 28);
  word(16, 0x4e4f534a);
  dst.fill(32, 20, start - 8);
  dst.set(json, 20);
  word(start - 8, length - start);
  word(start - 4, 0x004e4942);
  let at = start;
  for (const p of parts) {
    dst.set(p, at);
    at += align(p.length);
  }
  return dst.buffer;
}
function obj(source: string) {
  const pos: number[] = [],
    uv: number[] = [],
    normals: number[] = [],
    points: number[] = [],
    tex: number[] = [],
    ns: number[] = [],
    indices: number[] = [];
  const unique = new Map<string, number>();
  let hasUV = false,
    hasNormals = false,
    missingUV = false,
    missingNormal = false;
  const index = (id: string | undefined, n: number) => {
    const v = Number(id);
    const i = v < 0 ? n + v : v - 1;
    if (!Number.isInteger(i) || i < 0 || i >= n) throw Error('OBJ 顶点索引无效');
    return i;
  };
  const vertex = (token: string) => {
    const [p, t, n] = token.split('/');
    const a = index(p, pos.length / 3),
      b = t ? index(t, uv.length / 2) : -1,
      c = n ? index(n, normals.length / 3) : -1;
    const key = a + '/' + b + '/' + c;
    const hit = unique.get(key);
    if (hit !== undefined) return hit;
    const id = unique.size;
    if (id >= 500000) throw Error('模型最多 50 万顶点');
    unique.set(key, id);
    points.push(pos[a * 3]!, pos[a * 3 + 1]!, pos[a * 3 + 2]!);
    if (b >= 0) {
      hasUV = true;
      tex.push(uv[b * 2]!, 1 - uv[b * 2 + 1]!);
    } else {
      missingUV = true;
      tex.push(NaN, NaN);
    }
    if (c >= 0) {
      hasNormals = true;
      ns.push(normals[c * 3]!, normals[c * 3 + 1]!, normals[c * 3 + 2]!);
    } else {
      missingNormal = true;
      ns.push(NaN, NaN, NaN);
    }
    return id;
  };
  for (const match of source.matchAll(/[^\r\n]+/g)) {
    if (match[0].length > 65536) throw Error('OBJ 行过长');
    const line = match[0].split('#', 1)[0]!.trim();
    if (!line) continue;
    const [type, ...values] = line.split(/\s+/);
    if (type === 'v' || type === 'vt' || type === 'vn') {
      const into = type === 'v' ? pos : type === 'vt' ? uv : normals;
      const fields = type === 'vt' ? 2 : 3;
      if (into.length >= fields * 500000) throw Error('OBJ 属性数量超限');
      const v = values.slice(0, fields).map(Number);
      if (v.length !== fields || !v.every((x) => Number.isFinite(Math.fround(x)))) throw Error('OBJ 顶点数据无效');
      into.push(...v);
    } else if (type === 'f') {
      if (values.length < 3) throw Error('OBJ 面至少需要三个顶点');
      const ids = values.map(vertex);
      for (let i = 2; i < ids.length; i++) {
        if (indices.length >= 1500000) throw Error('模型最多 50 万三角面');
        indices.push(ids[0]!, ids[i - 1]!, ids[i]!);
      }
    }
  }
  if (!indices.length) throw Error('未找到 OBJ 三角面');
  const views: BufferView[] = [],
    parts: Uint8Array[] = [],
    accessors: object[] = [];
  let length = 0;
  function add(data: number[] | Float32Array, size: number) {
    const values = data instanceof Float32Array ? data : size === 1 ? new Uint32Array(data) : new Float32Array(data);
    const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
    const id = parts.length;
    views.push({ buffer: 0, byteOffset: length, byteLength: bytes.length });
    parts.push(bytes);
    length += bytes.length;
    const bounds: { min?: number[]; max?: number[] } = {};
    if (id === 0) {
      bounds.min = [Infinity, Infinity, Infinity];
      bounds.max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < data.length; i++) {
        bounds.min[i % 3] = Math.min(bounds.min[i % 3]!, data[i]!);
        bounds.max[i % 3] = Math.max(bounds.max[i % 3]!, data[i]!);
      }
    }
    accessors.push({
      bufferView: id,
      count: data.length / size,
      type: size === 1 ? 'SCALAR' : 'VEC' + size,
      componentType: size === 1 ? 5125 : 5126,
      ...bounds,
    });
    return id;
  }
  const texCoords = new Float32Array(tex),
    normalData = new Float32Array(ns);
  if ((hasUV && missingUV) || (hasNormals && missingNormal)) {
    const normalized = new Float32Array(points);
    normalizeMesh(normalized);
    completeAttributes(normalized, indices, normalData, texCoords);
  }
  const attributes = {
    POSITION: add(points, 3),
    ...(hasUV ? { TEXCOORD_0: add(texCoords, 2) } : {}),
    ...(hasNormals ? { NORMAL: add(normalData, 3) } : {}),
  };
  const primitive = { attributes, indices: add(indices, 1) };
  return glb(
    {
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [primitive] }],
      buffers: [{ byteLength: length }],
      bufferViews: views,
      accessors,
    },
    parts,
  );
}
function decode64(uri: string) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const comma = uri.indexOf(',');
  if (comma < 0 || !uri.slice(0, comma).endsWith(';base64')) throw Error('glTF 内嵌数据需要使用 base64');
  const value = uri.slice(comma + 1).replace(/=+$/, '');
  if (value.length % 4 === 1) throw Error('glTF base64 数据无效');
  const result = new Uint8Array(Math.floor((value.length * 3) / 4));
  let n = 0,
    bits = 0,
    pos = 0;
  for (const c of value) {
    const part = alphabet.indexOf(c);
    if (part < 0) throw Error('glTF base64 数据无效');
    n = (n << 6) | part;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      result[pos++] = (n >> bits) & 255;
    }
  }
  return result;
}
// Only read files explicitly selected in the same operation. Never fetch referenced URLs.
async function combine(doc: Document, read: Reader) {
  if (
    doc.asset?.version !== '2.0' ||
    !Array.isArray(doc.buffers) ||
    !doc.buffers.length ||
    !Array.isArray(doc.bufferViews)
  )
    throw Error('需要 glTF 2.0 静态网格');
  if (doc.extensionsRequired?.some((e) => e === 'KHR_draco_mesh_compression' || e === 'EXT_meshopt_compression'))
    throw Error('请导出未压缩的 glTF 模型');
  const parts: Uint8Array[] = [],
    offsets: number[] = [];
  let length = 0;
  async function append(uri: string, declared?: number) {
    const source = uri.startsWith('data:')
      ? decode64(uri)
      : new Uint8Array(await read(decodeURIComponent(uri).split(/[\\/]/).pop()!));
    if (declared !== undefined && source.length < declared) throw Error('glTF 附件长度不足');
    const bytes = declared === undefined || declared === source.length ? source : source.slice(0, declared);
    checkSize(bytes.length);
    const at = length;
    length += align(bytes.length);
    checkSize(length);
    parts.push(bytes);
    return { at, bytes };
  }
  for (const buffer of doc.buffers) {
    if (!buffer.uri) throw Error('glTF 缺少二进制附件');
    checkSize(buffer.byteLength);
    const { at } = await append(buffer.uri, buffer.byteLength);
    offsets.push(at);
  }
  for (const b of doc.bufferViews) {
    const offset = b.byteOffset ?? 0,
      buffer = doc.buffers[b.buffer];
    if (
      !buffer ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isSafeInteger(b.byteLength) ||
      b.byteLength < 0 ||
      offset + b.byteLength > buffer.byteLength
    )
      throw Error('glTF 数据范围无效');
    b.byteOffset = offsets[b.buffer]! + offset;
    b.buffer = 0;
  }
  for (const image of doc.images ?? []) {
    if (!image.uri) continue;
    const { at, bytes } = await append(image.uri);
    image.bufferView = doc.bufferViews.length;
    image.mimeType ??= bytes[0] === 137 ? 'image/png' : bytes[0] === 255 ? 'image/jpeg' : 'image/webp';
    doc.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: bytes.length });
    delete image.uri;
  }
  doc.buffers = [{ byteLength: length }];
  return glb(doc, parts);
}
export async function importModel(
  data: ArrayBuffer,
  read: Reader = async (name) => {
    throw Error('请同时选取 glTF 附件 ' + name);
  },
) {
  checkSize(data.byteLength);
  if (data.byteLength >= 4 && new DataView(data).getUint32(0, true) === 0x46546c67) return data;
  const text = new TextDecoder().decode(new Uint8Array(data)).trim();
  return text.startsWith('{') ? combine(JSON.parse(text), read) : obj(text);
}
export async function readModelFiles(files: readonly File[]) {
  const models = files.filter((f) => /\.(glb|gltf|obj)$/i.test(f.name));
  if (models.length !== 1) throw Error('请选择一个 OBJ、GLB 或 glTF 模型，可同时选择 BIN 与纹理附件');
  const file = models[0]!;
  checkSize(file.size);
  return importModel(await file.arrayBuffer(), async (name) => {
    const list = files.filter((f) => f.name === name && f !== file);
    if (list.length !== 1) throw Error('请一并选取 glTF 所需的唯一附件 ' + name);
    checkSize(list[0]!.size);
    return list[0]!.arrayBuffer();
  });
}
