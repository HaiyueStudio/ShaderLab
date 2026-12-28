import { utf8Bytes } from '../../shared/dist/domain/engineExport.js';
import { crc32 } from '../../shared/dist/domain/sharing.js';
import type { VersionFiles } from '../../shared/dist/application/project-archive.js';
import { validateTrack } from './studio';
export const PACK_LIMIT = 128 * 1024 * 1024;
const magic = 0x31424c53; // SLB1, little endian
type Pack = { records: readonly unknown[]; entries: Map<string, unknown> };
export function packParts({ records, entries }: Pack) {
  const values: [string, unknown][] = [],
    parts: ArrayBuffer[] = [],
    binary: [string, number][] = [];
  let size = 12;
  for (const [key, v] of entries) {
    if (v instanceof ArrayBuffer) {
      if (v.byteLength > 64 * 1024 * 1024) throw Error('工程包的单个附件不能超过 64 MiB');
      parts.push(v);
      binary.push([key, v.byteLength]);
      size += v.byteLength;
    } else values.push([key, v]);
  }
  const json = utf8Bytes(JSON.stringify({ records, values, binary }));
  size += json.byteLength;
  if (size > PACK_LIMIT) throw Error('工程包超过 128 MiB，请分批导出');
  const head = new DataView(new ArrayBuffer(12));
  head.setUint32(0, magic, true);
  head.setUint32(4, json.length, true);
  const payload = [json, ...parts.map((part) => new Uint8Array(part))];
  head.setUint32(
    8,
    payload.reduce((crc, bytes) => crc32(bytes, crc), 0),
    true,
  );
  return { size, parts: [new Uint8Array(head.buffer), ...payload] };
}

// The native writer consumes each part independently. Keep the contiguous codec for small callers.
export function encodePack(pack: Pack) {
  const { size, parts } = packParts(pack);
  const data = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    data.set(part, offset);
    offset += part.length;
  }
  return data;
}
export function decodePack(buffer: ArrayBuffer) {
  let pos = 0;
  return readPack(buffer.byteLength, (size) => {
    const start = pos;
    pos += size;
    return buffer.slice(start, pos);
  });
}

export function readPack(length: number, read: (size: number) => ArrayBuffer): Pack {
  const fail = (): never => {
    throw Error('工程包格式无效、损坏或不完整');
  };
  if (!Number.isSafeInteger(length) || length < 12 || length > PACK_LIMIT) fail();
  const head = new DataView(read(12));
  if (head.byteLength !== 12 || head.getUint32(0, true) !== magic) fail();
  let crc = 0,
    remaining = length - 12;
  const take = (size: number) => {
    if (!Number.isSafeInteger(size) || size < 0 || size > remaining) fail();
    const data = read(size);
    if (data.byteLength !== size) fail();
    remaining -= size;
    crc = crc32(new Uint8Array(data), crc);
    return data;
  };
  let metadata;
  try {
    metadata = JSON.parse(new TextDecoder().decode(new Uint8Array(take(head.getUint32(4, true)))));
  } catch {
    return fail();
  }
  const { records, values, binary } = metadata ?? {};
  if (!Array.isArray(records) || !records.length || !Array.isArray(values) || !Array.isArray(binary)) return fail();
  const entries = new Map<string, unknown>();
  for (const pair of values) {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || entries.has(pair[0])) return fail();
    entries.set(pair[0], pair[1]);
  }
  for (const pair of binary) {
    if (!Array.isArray(pair) || pair.length !== 2) return fail();
    const [k, size] = pair;
    if (!Number.isSafeInteger(size) || size < 0 || size > 64 * 1024 * 1024 || typeof k !== 'string' || entries.has(k))
      return fail();
    entries.set(k, take(size));
  }
  if (remaining || crc !== head.getUint32(8, true)) return fail();
  return { records, entries };
}
export function validateAttachments(files: VersionFiles) {
  const saved = files.saved as
    | {
        camera: { radius: number; theta: number; phi: number };
        uv: { x: number; y: number; u: number; v: number; angle: number; wire: boolean };
        intensity: number;
        takes: { name: string; count: number }[];
        index: number;
      }
    | undefined;
  if (!saved) {
    if (Object.keys(files).length) throw Error('缺少场景信息');
    return;
  }
  const { camera, uv, takes, index, intensity } = saved;
  if (
    !camera ||
    !uv ||
    ![camera.theta, camera.phi, camera.radius, uv.x, uv.y, uv.u, uv.v, uv.angle, intensity].every(Number.isFinite) ||
    camera.radius <= 0 ||
    typeof uv.wire !== 'boolean' ||
    !Array.isArray(takes) ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= Math.max(1, takes.length)
  )
    throw Error('场景参数错误');
  for (const data of [files.model, files.sky, files.track])
    if (data !== undefined && !(data instanceof ArrayBuffer)) throw Error('二进制附件错误');
  validateTrack(takes, (files.track as ArrayBuffer) ?? new ArrayBuffer(0));
}
