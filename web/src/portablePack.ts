import { utf8Bytes } from '../../shared/dist/domain/engineExport.js';
import { crc32 } from '../../shared/dist/domain/sharing.js';
import type { VersionFiles } from '../../shared/dist/application/project-archive.js';
import type { GyroVector } from '../../shared/dist/domain/gyroscope.js';
export type NativeFrame = {
  hit?: import('./scenePointer.js').Hit | null | undefined;
  t: number;
  mouse: number[];
  gyro: GyroVector;
  gesture: GyroVector;
  signals?: Float32Array;
  keyboard: Uint8Array;
};
export type Take = { name: string; frames: NativeFrame[] };
// Keep the original 144 / 272 byte rows for old takes. A 40 byte V1
// extension preserves a miss independently from a legacy frame without input.
const hitStride = 312;
const strideFor = (bytes: number, count: number) =>
  count && bytes === hitStride * count ? hitStride : bytes === 272 * count ? 272 : 144;
function writeHit(row: Float32Array, hit: NativeFrame['hit']) {
  row[0] = 1;
  row[1] = hit === undefined ? -1 : hit === null ? 0 : 1;
  if (hit) {
    row.set(hit.point, 2);
    row.set(hit.normal, 5);
    row.set(hit.uv, 8);
  }
}
function readHit(row: Float32Array): NativeFrame['hit'] {
  if (row[1] === -1) return undefined;
  if (row[1] === 0) return null;
  return { point: Array.from(row.subarray(2, 5)), normal: Array.from(row.subarray(5, 8)), uv: [row[8]!, row[9]!] };
}
export function pack(takes: Take[]) {
  const total = takes.reduce((n, t) => n + t.frames.length, 0);
  if (takes.length > 12 || takes.some((t) => t.frames.length > 18000)) throw Error('录制最多 12 条，每条最多 18000 帧');
  const stride = takes.some((t) => t.frames.some((f) => f.hit !== undefined))
    ? hitStride
    : takes.some((t) => t.frames.some((f) => f.signals))
      ? 272
      : 144;
  const buffer = new ArrayBuffer(total * stride);
  let pos = 0;
  for (const t of takes)
    for (const f of t.frames) {
      new Float64Array(buffer, pos, 1)[0] = f.t;
      new Float32Array(buffer, pos + 8, 10).set([...f.mouse, ...f.gyro, ...f.gesture]);
      new Uint8Array(buffer, pos + 48, 96).set(f.keyboard);
      if (stride === hitStride) writeHit(new Float32Array(buffer, pos + 272, 10), f.hit);
      if (stride >= 272 && f.signals) new Float32Array(buffer, pos + 144, 32).set(f.signals);
      pos += stride;
    }
  return buffer;
}
export function validateTrack(items: { name: string; count: number }[], buffer: ArrayBuffer) {
  if (
    !Array.isArray(items) ||
    items.length > 12 ||
    items.some((t) => typeof t.name !== 'string' || !Number.isInteger(t.count) || t.count < 0 || t.count > 18000)
  )
    throw Error('录制附件损坏');
  const total = items.reduce((n, t) => n + t.count, 0),
    stride = strideFor(buffer.byteLength, total);
  if (total * stride !== buffer.byteLength) throw Error('录制附件损坏');
  const times = new Float64Array(buffer);
  const values = new Float32Array(buffer);
  let pos = 0;
  for (const item of items) {
    let last = -1;
    for (let i = 0; i < item.count; i++, pos += stride) {
      const t = times[pos / 8]!;
      if (!Number.isFinite(t) || t < 0 || t < last) throw Error('录制数据无效');
      last = t;
      if (stride === hitStride && (values[pos / 4 + 68] !== 1 || ![-1, 0, 1].includes(values[pos / 4 + 69]!)))
        throw Error('录制命中版本或标志无效');
      for (let j = 36; j < stride / 4; j++) if (!Number.isFinite(values[pos / 4 + j])) throw Error('录制数据无效');
      for (let j = 2; j < 12; j++) if (!Number.isFinite(values[pos / 4 + j])) throw Error('录制数据无效');
    }
  }
}
export function unpack(items: { name: string; count: number }[], buffer: ArrayBuffer) {
  validateTrack(items, buffer);
  const stride = strideFor(
    buffer.byteLength,
    items.reduce((n, t) => n + t.count, 0),
  );
  let pos = 0;
  return items.map((item) => {
    const frames = Array.from({ length: item.count }, (): NativeFrame => {
      const t = new Float64Array(buffer, pos, 1)[0]!,
        v = new Float32Array(buffer, pos + 8, 10),
        keyboard = new Uint8Array(buffer, pos + 48, 96);
      pos += stride;
      return {
        t,
        mouse: Array.from(v.subarray(0, 4)),
        gyro: [v[4]!, v[5]!, v[6]!],
        gesture: [v[7]!, v[8]!, v[9]!],
        keyboard,
        ...(stride === hitStride ? { hit: readHit(new Float32Array(buffer, pos - stride + 272, 10)) } : {}),
        ...(stride > 144 ? { signals: new Float32Array(buffer, pos - stride + 144, 32) } : {}),
      };
    });
    return { name: item.name, frames };
  });
}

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
        useModel?: boolean;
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
    (saved.useModel !== undefined && typeof saved.useModel !== 'boolean') ||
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
