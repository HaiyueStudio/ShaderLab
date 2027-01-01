import { utf8Bytes } from '../../shared/dist/domain/engineExport.js';
import { unzipSync } from '../../vendor/model-codecs/zip.js';
const max = 32 * 1024 ** 2;
export const modelName = /\.(obj|gltf|glb|stl|ply)$/i;
export function archive(data: ArrayBuffer) {
  let total = 0,
    count = 0;
  const seen = new Set<string>();
  const parts = unzipSync(new Uint8Array(data), {
    filter({ name, originalSize }) {
      if (++count > 256 || !Number.isSafeInteger(originalSize) || (total += originalSize) > max)
        throw Error('ZIP 解压总量不能超过 32 MiB 或 256 个文件');
      if (/(^|[\\/])\.\.?([\\/]|$)|^[/\\]|:|\0/.test(name) || seen.has(name.replaceAll('\\', '/')))
        throw Error('ZIP 路径无效或重复');
      seen.add(name.replaceAll('\\', '/'));
      return !/(__MACOSX|\/\._|^\._)/.test(name) && /\.(obj|gltf|glb|stl|ply|mtl|bin|png|webp|jpe?g)$/i.test(name);
    },
  });
  const names = Object.keys(parts),
    models = names.filter((n) => modelName.test(n));
  if (models.length !== 1) throw Error('ZIP 内应有一个模型及对应附件');
  return {
    data: parts[models[0]!]!.slice().buffer,
    read: async (name: string, relative = name) => {
      if (/^[/\\]|:|\0/.test(relative)) throw Error('ZIP 附件路径无效');
      const path = models[0]!.split(/[\\/]/).slice(0, -1);
      for (const segment of relative.split(/[\\/]/)) {
        if (!segment || segment === '.') continue;
        if (segment === '..') {
          if (!path.length) throw Error('ZIP 附件路径超出根目录');
          path.pop();
        } else path.push(segment);
      }
      const exact = names.find((k) => k.replaceAll('\\', '/') === path.join('/'));
      if (exact) return parts[exact]!.slice().buffer;
      const matches = names.filter((k) => k.split(/[\\/]/).pop() === name);
      if (!matches.length && /\.mtl$/i.test(name)) return new ArrayBuffer(0);
      if (matches.length !== 1) throw Error('ZIP 附件缺失或重名 ' + name);
      return parts[matches[0]!]!.slice().buffer;
    },
  };
}
export type SimpleMesh = { p: number[]; i: number[]; n: number[]; uv: number[]; color: number[] };
const mesh = (): SimpleMesh => ({ p: [], i: [], n: [], uv: [], color: [] });
export function stl(data: ArrayBuffer, text?: string) {
  const out = mesh();
  function facet(nx: number, ny: number, nz: number, v: number[]) {
    if (v.length !== 9 || out.p.length + 9 > 1500000) throw Error('STL 三角面无效或超过顶点上限');
    const k = out.p.length / 3;
    out.p.push(...v);
    out.i.push(k, k + 1, k + 2);
    for (let i = 0; i < 3; i++) out.n.push(nx, ny, nz);
  }
  if (text) {
    for (const part of text.split(/endfacet/i)) {
      const values = part.match(/(?:normal|vertex)\s+[+\-\d.eE]+\s+[+\-\d.eE]+\s+[+\-\d.eE]+/gi);
      if (!values) continue;
      const numbers = values.flatMap((l) => l.trim().split(/\s+/).slice(1).map(Number));
      facet(numbers[0]!, numbers[1]!, numbers[2]!, numbers.slice(3));
    }
  } else {
    const view = new DataView(data);
    for (let k = 84; k < data.byteLength; k += 50) {
      const f = (j: number) => view.getFloat32(k + j * 4, true);
      facet(
        f(0),
        f(1),
        f(2),
        Array.from({ length: 9 }, (_, j) => f(j + 3)),
      );
    }
  }
  if (out.n.every((n) => n === 0)) out.n = [];
  return out;
}
export function ply(bytes: Uint8Array) {
  const head = new TextDecoder().decode(bytes.subarray(0, 65536)).match(/^ply\r?\n[\s\S]*?end_header\r?\n/);
  if (!head) throw Error('PLY 头无效');
  const little = head[0].includes('binary_little_endian'),
    ascii = head[0].includes('format ascii');
  if (!ascii && !little && !head[0].includes('binary_big_endian')) throw Error('PLY 编码不支持');
  const out = mesh(),
    view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let cursor = utf8Bytes(head[0]).length;
  const words = ascii ? new TextDecoder().decode(bytes.subarray(cursor)).matchAll(/\S+/g) : undefined;
  const types: Record<string, [number, (i: number) => number]> = {
    char: [1, (i) => view.getInt8(i)],
    uchar: [1, (i) => view.getUint8(i)],
    short: [2, (i) => view.getInt16(i, little)],
    ushort: [2, (i) => view.getUint16(i, little)],
    int: [4, (i) => view.getInt32(i, little)],
    uint: [4, (i) => view.getUint32(i, little)],
    float: [4, (i) => view.getFloat32(i, little)],
    double: [8, (i) => view.getFloat64(i, little)],
  };
  const aliases: Record<string, string> = {
    int8: 'char',
    uint8: 'uchar',
    int16: 'short',
    uint16: 'ushort',
    int32: 'int',
    uint32: 'uint',
    float32: 'float',
    float64: 'double',
  };
  const read = (kind: string) => {
    const type = types[aliases[kind] ?? kind];
    if (!type) throw Error('未知 PLY 属性 ' + kind);
    const v = words ? Number(words.next().value?.[0]) : type[1](cursor);
    cursor += type[0];
    if (!Number.isFinite(v)) throw Error('PLY 数据不完整');
    return v;
  };
  for (const block of head[0].split(/\r?\nelement\s+/).slice(1)) {
    const [first, ...lines] = block.split(/\r?\n/),
      [element, num] = first!.trim().split(/\s+/),
      count = Number(num);
    if (!Number.isSafeInteger(count) || count < 0 || count > 500000) throw Error('PLY 元素超限');
    const props = lines.filter((l) => l.startsWith('property ')).map((l) => l.trim().split(/\s+/).slice(1));
    for (let k = 0; k < count; k++) {
      const item: Record<string, number> = Object.create(null);
      for (const [type, key, index, name] of props) {
        if (type === 'list') {
          const length = read(key!);
          if (!Number.isInteger(length) || length < 0 || length > 65536) throw Error('PLY 面无效');
          const face = Array.from({ length }, () => read(index!));
          if (element === 'face' && /^vertex_(indices|index)$/.test(name!))
            for (let j = 2; j < length; j++) {
              if (out.i.length >= 1500000) throw Error('PLY 三角面超限');
              out.i.push(face[0]!, face[j - 1]!, face[j]!);
            }
        } else item[key!] = read(type!);
      }
      if (element === 'vertex') {
        out.p.push(item.x!, item.y!, item.z!);
        if ('nx' in item) out.n.push(item.nx, item.ny!, item.nz!);
        if ('red' in item)
          out.color.push(item.red / 255, item.green! / 255, item.blue! / 255, (item.alpha ?? 255) / 255);
        if ('u' in item || 's' in item) out.uv.push(item.u ?? item.s!, 1 - (item.v ?? item.t!));
      }
    }
  }
  return out;
}
