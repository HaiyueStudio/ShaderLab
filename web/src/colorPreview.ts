import { input, select, action, productElement as el, productDialog } from './toolDialog.js';
export function grading(refresh: () => void) {
  const panel = el('details'),
    space = select('输出空间', ['原始', 'Linear', 'sRGB'], '原始'),
    ev = input('曝光 EV', '0', 'number'),
    gamma = input('Gamma', '1', 'number'),
    map = select('色调映射', ['无', 'Reinhard', 'ACES'], '无');
  panel.append(el('summary', '色彩管理 · 仅影响 RGBA 预览'), space.row, ev.row, gamma.row, map.row);
  for (const c of [space, ev, gamma, map]) c.field.onchange = refresh;
  return {
    panel,
    apply: (data: Uint8ClampedArray, raw?: Float32Array) => {
      if (!space.field.selectedIndex) return;
      const gain = 2 ** Math.max(-16, Math.min(16, +ev.field.value)),
        power = 1 / Math.max(0.1, Math.min(5, +gamma.field.value)),
        tone = map.field.selectedIndex,
        srgb = space.field.selectedIndex === 2;
      for (let i = 0; i < data.length; i++) {
        if (i % 4 === 3) continue;
        let v = Math.max(0, (raw?.[i] ?? data[i]! / 255) * gain);
        if (tone === 1) v /= 1 + v;
        if (tone === 2) v = (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14);
        if (srgb) v = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
        data[i] = 255 * Math.min(1, v) ** power;
      }
    },
  };
}
export function inspectTexture(sources: string[]) {
  const view = productDialog('纹理调试'),
    face = select(
      '面',
      sources.map((_, i) => String(i)),
      '0',
    ),
    mip = input('Mip 层级（缩小预览）', '0', 'range'),
    mode = select('显示', ['原图', 'UV 网格', '法线方向'], '原图'),
    canvas = el('canvas'),
    summary = el('output');
  canvas.style.width = '100%';
  canvas.style.imageRendering = 'pixelated';
  const image = new Image();
  const draw = () => {
    if (!image.naturalWidth) return;
    const level = +mip.field.value,
      w = (canvas.width = Math.max(1, image.naturalWidth >> level)),
      h = (canvas.height = Math.max(1, image.naturalHeight >> level));
    const g = canvas.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(image, 0, 0, w, h);
    summary.textContent = image.naturalWidth + '×' + image.naturalHeight + ' → L' + level + ' · ' + w + '×' + h;
    if (mode.field.selectedIndex === 1) {
      g.strokeStyle = '#ffb854';
      g.lineWidth = Math.max(1, w / 600);
      for (let i = 0; i < 10; i++)
        for (let j = 0; j < 10; j++) g.strokeRect((i * w) / 10, (j * h) / 10, w / 10, h / 10);
    }
    if (mode.field.selectedIndex === 2) {
      const data = g.getImageData(0, 0, w, h).data;
      g.strokeStyle = '#5ff';
      g.lineWidth = Math.max(1, w / 500);
      const step = Math.max(4, Math.floor(Math.max(w, h) / 24));
      for (let y = step >> 1; y < h; y += step)
        for (let x = step >> 1; x < w; x += step) {
          const i = (y * w + x) * 4;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + (data[i]! / 127.5 - 1) * step * 0.7, y - (data[i + 1]! / 127.5 - 1) * step * 0.7);
          g.stroke();
        }
    }
  };
  image.onload = () => {
    mip.field.max = String(Math.floor(Math.log2(Math.max(image.width, image.height))));
    mip.field.value = '0';
    draw();
  };
  image.onerror = () => (view.error.textContent = '纹理解码失败');
  face.field.onchange = () => (image.src = sources[face.field.selectedIndex]!);
  mip.field.oninput = mode.field.onchange = draw;
  if (sources.length > 1) view.body.append(face.row);
  view.body.append(
    mip.row,
    mode.row,
    summary,
    canvas,
    action('回到基础层', () => {
      mip.field.value = '0';
      draw();
    }),
  );
  image.src = sources[0]!;
}
