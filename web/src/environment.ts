// Radiance RGBE scanlines, equirectangular -Y +X. Keep scene-linear values above one.
export function decodeHDR(bytes: Uint8Array) {
  let at = 0;
  const line = () => {
    const end = bytes.indexOf(10, at);
    if (end < 0 || end > 65536) throw Error('Invalid Radiance header');
    const value = new TextDecoder().decode(bytes.subarray(at, end)).trim();
    at = end + 1;
    return value;
  };
  if (!/^#\?(RADIANCE|RGBE)$/.test(line())) throw Error('Expected Radiance .hdr');
  while (line()) {}
  const match = /^-Y (\d+) \+X (\d+)$/.exec(line());
  if (!match) throw Error('Expected -Y +X panorama');
  const h = Number(match[1]),
    w = Number(match[2]);
  if (!w || !h || w !== 2 * h || w > 8192) throw Error('Expected 2:1 HDR up to 8192 × 4096');
  const pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    if (bytes[at] !== 2 || bytes[at + 1] !== 2 || bytes[at + 2]! * 256 + bytes[at + 3]! !== w) {
      if (at + 4 * w > bytes.length) throw Error('Truncated HDR');
      pixels.set(bytes.subarray(at, at + 4 * w), y * w * 4);
      at += 4 * w;
      continue;
    }
    at += 4;
    for (let channel = 0; channel < 4; channel++)
      for (let x = 0; x < w;) {
        const code = bytes[at++]!,
          run = code > 128,
          count = run ? code - 128 : code;
        if (!count || count > w - x || at + (run ? 1 : count) > bytes.length) throw Error('Invalid HDR run');
        for (let i = 0; i < count; i++) pixels[(y * w + x++) * 4 + channel] = bytes[at + (run ? 0 : i)]!;
        at += run ? 1 : count;
      }
  }
  return { pixels, w, h };
}
function half(x: number) {
  if (x < 2 ** -14) return Math.round(x * 2 ** 24);
  if (x >= 65504) return 31743;
  const e = Math.floor(Math.log2(x));
  return (e + 15) * 1024 + Math.round((x / 2 ** e - 1) * 1024);
}
// Synthetic linear light probes encoded in RGBE, using the same path as imported HDRs.
function probe(name: string) {
  const w = 512,
    h = 256,
    pixels = new Uint8Array(w * h * 4);
  const tint = name === 'Dusk' ? [1, 0.46, 0.21] : name === 'Ice' ? [0.35, 0.72, 1] : [1, 0.97, 0.91];
  for (let i = 0; i < w * h; i++) {
    const u = (i % w) / w,
      v = Math.floor(i / w) / h,
      d = Math.hypot(u - 0.35, v - 0.3);
    const energy =
      0.12 +
      0.8 * (1 - v) +
      (name === 'Studio' ? (Math.abs(u - 0.3) < 0.065 && v < 0.44 ? 6 : 0) : 20 * Math.exp(-800 * d * d));
    const exponent = Math.ceil(Math.log2(energy));
    tint.forEach((t, k) => (pixels[i * 4 + k] = Math.round((255 * t * energy) / 2 ** exponent)));
    pixels[4 * i + 3] = 128 + exponent;
  }
  return { w, h, pixels };
}
export function environmentMap(device: GPUDevice, bytes: Uint8Array | string) {
  const { w, h, pixels } = typeof bytes === 'string' ? probe(bytes) : decodeHDR(bytes),
    size = 256;
  const texture = device.createTexture({
    size: [size, size, 6],
    format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  const face = new Uint16Array(size * size * 4);
  try {
    for (let i = 0; i < 6; i++) {
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const a = ((x + 0.5) * 2) / size - 1,
            b = ((y + 0.5) * 2) / size - 1;
          const dir = [
            [1, -b, -a],
            [-1, -b, a],
            [a, 1, b],
            [a, -1, -b],
            [a, -b, 1],
            [-a, -b, -1],
          ][i]!;
          const u = Math.floor(w * (0.5 + Math.atan2(dir[2]!, dir[0]!) / (2 * Math.PI))) % w;
          const v = Math.min(h - 1, Math.floor((h * Math.acos(dir[1]! / Math.hypot(...dir))) / Math.PI));
          const src = 4 * (v * w + u),
            dst = 4 * (y * size + x),
            scale = 2 ** (pixels[src + 3]! - 136);
          for (let k = 0; k < 3; k++) face[dst + k] = half(pixels[src + k]! * scale);
          face[dst + 3] = 15360;
        }
      device.queue.writeTexture({ texture, origin: [0, 0, i] }, face, { bytesPerRow: size * 8 }, [size, size]);
    }
    return texture;
  } catch (e) {
    texture.destroy();
    throw e;
  }
}
