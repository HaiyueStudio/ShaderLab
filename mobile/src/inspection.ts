import { mask } from '../../web/src/projectAnalysis.js';
export function injectWatch(source: string, line: number, expressions: string[]) {
  if (!expressions.length || expressions.length > 4) throw Error('请填写 1–4 个标量表达式');
  const text = mask(source),
    main = /\bfn\s+mainImage\s*\(/.exec(text);
  if (!main) throw Error('找不到 mainImage');
  const offset = line
    ? source
        .split('\n')
        .slice(0, line - 1)
        .join('\n').length + (line === 1 ? 0 : 1)
    : text.lastIndexOf('return');
  if (offset < 0 || offset >= source.length) throw Error('请指定有效插入行');
  let variable = 'slCapture';
  while (source.includes(variable)) variable += '_';
  const values = [0, 1, 2, 3].map((i) => (expressions[i] ? 'f32(' + expressions[i] + ')' : '0.0'));
  const body = source.slice(0, offset) + variable + '=vec4f(' + values.join(',') + ');' + source.slice(offset);
  const hit = /\bfn\s+mainImage\s*\(/.exec(mask(body));
  if (!hit) throw Error('请选择函数体内的行');
  const at = hit.index + hit[0].indexOf('mainImage');
  return (
    body.slice(0, at) +
    variable +
    'Entry' +
    body.slice(at + 9) +
    '\nvar<private> ' +
    variable +
    ':vec4f;\nfn mainImage(p:vec2f)->vec4f{let result=' +
    variable +
    'Entry(p);return ' +
    variable +
    ';}'
  );
}
type ImageData = { width: number; height: number; pixels: Uint8Array; raw?: Float32Array };
export function grading(data: ImageData, space: string, ev: number, gamma: number, tone: string, component: string) {
  const pixels = data.pixels.slice();
  for (let i = 0; i < pixels.length; i += 4) {
    for (let k = 0; k < 3; k++) {
      const j = i + (component === 'RGBA' ? k : 'RGBA'.indexOf(component));
      let v = Math.max(0, (data.raw?.[j] ?? data.pixels[j]! / 255) * 2 ** ev);
      if (tone === 'Reinhard') v /= 1 + v;
      if (tone === 'ACES') v = (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14);
      if (space === 'sRGB') v = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
      pixels[i + k] = Math.round(255 * Math.min(1, v) ** (1 / gamma));
    }
    if (component !== 'RGBA') pixels[i + 3] = 255;
  }
  return { ...data, pixels };
}
export function mip(data: ImageData, level: number) {
  while (level-- > 0 && (data.width > 1 || data.height > 1)) {
    const width = Math.max(1, data.width >> 1),
      height = Math.max(1, data.height >> 1),
      pixels = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        for (let c = 0; c < 4; c++) {
          const offset = (2 * y * data.width + 2 * x) * 4 + c,
            dx = data.width > 1 ? 4 : 0,
            dy = data.height > 1 ? 4 * data.width : 0;
          pixels[(y * width + x) * 4 + c] = Math.round(
            (data.pixels[offset]! +
              data.pixels[offset + dx]! +
              data.pixels[offset + dy]! +
              data.pixels[offset + dx + dy]!) /
              4,
          );
        }
    data = { width, height, pixels };
  }
  return data;
}

/** Select the adjacent time on the requested FPS grid, even after live playback. */
export function stepFrame(time: number, fps: number, direction: number) {
  const position = time * fps;
  return Math.max(0, direction < 0 ? Math.ceil(position - 1e-6) - 1 : Math.floor(position + 1e-6) + 1);
}

export function magnify(data: ImageData, x: number, y: number) {
  const width = 135,
    pixels = new Uint8Array(width * width * 4);
  for (let j = 0; j < width; j++)
    for (let i = 0; i < width; i++) {
      const u = Math.max(0, Math.min(data.width - 1, x + Math.floor(i / 15) - 4));
      const v = Math.max(0, Math.min(data.height - 1, y + Math.floor(j / 15) - 4));
      const from = 4 * (v * data.width + u),
        at = 4 * (j * width + i);
      if (Math.max(Math.abs(i - 67), Math.abs(j - 67)) === 8) pixels.set([255, 165, 30, 255], at);
      else if (
        data.raw &&
        (!Number.isFinite(data.raw[from]) ||
          !Number.isFinite(data.raw[from + 1]) ||
          !Number.isFinite(data.raw[from + 2]) ||
          !Number.isFinite(data.raw[from + 3]))
      )
        pixels.set([255, 0, 255, 255], at);
      else pixels.set(data.pixels.subarray(from, from + 4), at);
    }
  return { width, height: width, pixels };
}
export function shaderCost(code: string) {
  const src = mask(code);
  const count = (re: RegExp) => src.match(re)?.length ?? 0;
  return (
    '采样调用 ' +
    count(/\b(?:texture\w*|channel[0-3])\s*\(/g) +
    ' · 循环 ' +
    count(/\b(?:for|while|loop)\b/g) +
    ' · 分支 ' +
    count(/\b(?:if|switch)\b/g)
  );
}
