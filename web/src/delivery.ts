import { ShaderRuntime } from './runtime.js';
import { productElement as el, type ProductPorts } from './toolDialog.js';
import type { ShaderProject } from './model.js';
export async function reference(
  project: ShaderProject,
  source: HTMLCanvasElement,
  size: { width: number; height: number },
  offset: number,
  signal: AbortSignal,
  root: HTMLElement,
) {
  const runtime = new ShaderRuntime(el('canvas'), 'manual');
  const stop = () => {
    void runtime.dispose();
  };
  signal.addEventListener('abort', stop, { once: true });
  const ref = el('canvas'),
    heat = el('canvas'),
    label = el('output'),
    snap = el('canvas');
  root.replaceChildren(el('p', '工作台 / HYA 差异 ×4'), ref, heat, label);
  for (const c of [ref, heat, snap]) {
    c.width = size.width;
    c.height = size.height;
    c.style.width = '49%';
  }
  project.sound.enabled = false;
  project.preview.mode = 'canvas';
  try {
    await runtime.initialize();
    if (signal.aborted) return;
    runtime.setVisible(false);
    runtime.setExportSize(size);
    runtime.commit(await runtime.prepare(project));
    runtime.input.sim = true;
  } catch (e) {
    if (!signal.aborted) stop();
    throw e;
  }
  let next = 0,
    busy = false;
  return (time: number, mouse: number[], gyro: readonly [number, number, number]) => {
    if (signal.aborted) return;
    runtime.input.mouse = mouse;
    runtime.input.spin = [...gyro];
    runtime.renderComparison(time, offset);
    if (busy || performance.now() < next) return;
    next = performance.now() + 500;
    busy = true;
    const g = snap.getContext('2d', { willReadFrequently: true })!;
    g.clearRect(0, 0, size.width, size.height);
    g.drawImage(source, 0, 0);
    void runtime
      .readImage()
      .then(({ pixels, width, height }) => {
        if (signal.aborted) return;
        const b = g.getImageData(0, 0, width, height);
        ref.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
        let sum = 0,
          edges = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          // Canvas loses hidden RGB on fully transparent pixels.
          const a = pixels[i + 3]!,
            alpha = b.data[i + 3]!;
          let d = Math.abs(a - alpha);
          for (let j = i; j < i + 3; j++) d += Math.abs(pixels[j]! * a - b.data[j]! * alpha) / 255;
          if (
            b.data[i + 3]! > 0 &&
            b.data[i + 3]! < 245 &&
            (i < 4 * width ||
              i >= pixels.length - 4 * width ||
              i % (4 * width) === 0 ||
              i % (4 * width) === 4 * width - 4)
          )
            edges++;
          sum += d;
          b.data[i] = d;
          b.data[i + 1] = d * 0.35;
          b.data[i + 2] = 0;
          b.data[i + 3] = 255;
        }
        heat.getContext('2d')!.putImageData(b, 0, 0);
        label.textContent =
          time.toFixed(2) + 's · MAE ' + (sum / pixels.length).toFixed(2) + '/255 · 边界半透明像素 ' + edges;
      })
      .catch((e) => {
        if (!signal.aborted) label.textContent = String(e);
      })
      .finally(() => (busy = false));
  };
}
export async function previewMovie(canvas: HTMLCanvasElement, p: ProductPorts, signal: AbortSignal) {
  if (!window.MediaRecorder) throw Error('MediaRecorder unavailable');
  const stream = canvas.captureStream(30),
    parts: Blob[] = [];
  try {
    const rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => parts.push(e.data);
    await new Promise<void>((ok, no) => {
      const stop = () => {
        if (rec.state !== 'inactive') rec.stop();
      };
      rec.onstop = () => ok();
      rec.onerror = no;
      rec.start();
      signal.addEventListener('abort', stop, { once: true });
      setTimeout(stop, 3000);
    });
    if (!signal.aborted)
      p.download(
        new Blob(parts, { type: rec.mimeType }),
        rec.mimeType.includes('mp4') ? 'preview.mp4' : 'preview.webm',
        rec.mimeType,
      );
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}
