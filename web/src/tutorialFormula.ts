// CPU-side diagrams remain interactive even when WebGPU is unavailable.
export function formulaDiagram(id: string) {
  const kind = ['functions', 'circle', 'noise-1d-smooth'].includes(id)
    ? 'edge'
    : ['coordinates', 'color', 'mouse-position', 'textures'].includes(id)
      ? 'uv'
      : ['lighting', 'normals', 'reflection', 'rays'].includes(id)
        ? 'normal'
        : ['sdf', 'circle-distance', 'sdf3d', 'sphere-distance'].includes(id)
          ? 'distance'
          : undefined;
  if (!kind) return;
  const figure = document.createElement('figure');
  figure.className = 'lesson-plot';
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 212;
  const ctx = canvas.getContext('2d')!;
  const caption = document.createElement('figcaption');
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '0';
  slider.max = '100';
  slider.value = '60';
  slider.setAttribute('aria-label', { edge: '过渡半宽', uv: '横坐标', normal: '法线角度', distance: '采样位置' }[kind]);
  figure.append(canvas, caption, slider);
  function line(x: number, y: number, u: number, v: number, color = '#334454') {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(u, v);
    ctx.stroke();
  }
  function dot(x: number, y: number, color: string, r = 5) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const green = '#b9f55b',
    blue = '#51d8f2';
  function draw() {
    const t = Number(slider.value) / 100;
    ctx.clearRect(0, 0, 720, 212);
    ctx.font = '20px monospace';
    ctx.fillStyle = '#d4e0ef';
    for (let x = 24; x < 702; x += 42) line(x, 20, x, 192);
    for (let y = 22; y <= 192; y += 42) line(24, y, 696, y);
    if (kind === 'edge') {
      const w = 0.005 + t * 0.32;
      const coverage = (d: number) => {
        const u = Math.max(0, Math.min(1, (d + w) / (2 * w)));
        return 1 - u * u * (3 - 2 * u);
      };
      let y = 32;
      for (let i = 1; i <= 390; i++) {
        const next = 180 - 148 * coverage(i / 390 - 0.5);
        line(31 + i, y, 32 + i, next, green);
        y = next;
      }
      line(227, 24, 227, 188, blue);
      const image = ctx.createImageData(206, 206);
      for (let y = 0; y < 206; y++)
        for (let x = 0; x < 206; x++) {
          const a = coverage(Math.hypot(x - 103, y - 103) / 100 - 0.62),
            i = (y * 206 + x) * 4;
          image.data[i] = 14 + 40 * a;
          image.data[i + 1] = 21 + 195 * a;
          image.data[i + 2] = 30 + 160 * a;
          image.data[i + 3] = 255;
        }
      ctx.putImageData(image, 478, 3);
      caption.textContent = '过渡半宽 w = ' + w.toFixed(3) + '　·　1 − smoothstep(−w, w, d)　·　蓝线是圆的边界 d = 0';
    } else if (kind === 'uv') {
      const x = 40 + 352 * t;
      for (let i = 0; i < 352; i += 2) {
        ctx.fillStyle = 'rgb(' + Math.round((i * 255) / 352) + ',128,64)';
        ctx.fillRect(40 + i, 30, 2, 152);
      }
      line(x, 20, x, 192, blue);
      dot(x, 106, green);
      ctx.fillStyle = '#fff';
      ctx.fillText('uv = (' + t.toFixed(2) + ', 0.50)', 435, 92);
      ctx.fillText('R = ' + t.toFixed(2), 435, 131);
      caption.textContent =
        '横坐标 ' + Math.round(352 * t) + ' ÷ 352 = ' + t.toFixed(2) + '　·　保持绿色不变，观察红色分量。';
    } else if (kind === 'normal') {
      const a = (t - 0.5) * Math.PI,
        x = 202 + 132 * Math.sin(a),
        y = 165 - 132 * Math.cos(a),
        d = Math.cos(a + Math.PI / 4);
      line(202, 165, 109, 72, blue);
      line(202, 165, x, y, green);
      dot(x, y, green);
      dot(109, 72, blue);
      ctx.fillStyle = '#fff';
      ctx.fillText('dot(N, L) = ' + d.toFixed(2), 404, 90);
      ctx.fillText('max(0, dot) = ' + Math.max(0, d).toFixed(2), 404, 130);
      caption.textContent = '绿色向量为单位法线 N，蓝色为指向光源的单位向量 L。拖动法线，观察漫反射强度。';
    } else {
      const x = 180 + 158 * t;
      dot(180, 106, '#21484a', 76);
      dot(180, 106, blue);
      line(180, 106, 256, 106, blue);
      line(x, 106, 256, 106, green);
      dot(x, 106, green);
      ctx.fillStyle = '#fff';
      ctx.fillText('r = 1.00', 394, 80);
      ctx.fillText('d = ' + ((x - 256) / 76).toFixed(2), 394, 126);
      caption.textContent =
        'd = length(p) − r　·　采样点在圆' +
        (x < 256 ? '内，距离为负。' : x > 256 ? '外，距离为正。' : '上，距离为零。');
    }
  }
  slider.oninput = draw;
  draw();
  return figure;
}
