import type { ShaderProject } from './model.js';
import { ShaderRuntime } from './runtime.js';
import { previewHya } from './hyaPreview.js';
import { movie } from './movie.js';
import { productElement as el, type ProductPorts } from './toolDialog.js';
import { FrameArchive } from '../../shared/dist/domain/sharing.js';
import { metric } from './diagnosticTools.js';
import type { HyaExportOptions } from '../../shared/dist/domain/hyaExport.js';

export function difference(a: Uint8Array, b: Uint8ClampedArray) {
  let sum = 0,
    max = 0,
    changed = 0;
  for (let i = 0; i < a.length; i += 4) {
    let peak = 0;
    for (let j = 0; j < 4; j++) {
      const d =
        j === 3 ? Math.abs(a[i + j]! - b[i + j]!) : Math.abs(a[i + j]! * a[i + 3]! - b[i + j]! * b[i + 3]!) / 255;
      sum += d;
      peak = Math.max(peak, d);
    }
    if (peak > 3) changed++;
    max = Math.max(peak, max);
  }
  return { mae: +(sum / a.length).toFixed(4), max: +max.toFixed(2), changed };
}
export async function verify(
  p: ProductPorts,
  project: ShaderProject,
  asset: { bytes: Uint8Array; filename: string },
  options: HyaExportOptions,
  offset: number,
  replay: boolean,
  pack: boolean,
  controller: AbortController,
  host: HTMLElement,
  current: () => boolean,
) {
  const signal = controller.signal,
    main = p.runtime();
  if (!main) throw Error('请先运行作品');
  const track = replay ? main.input.track.slice() : [];
  if (replay && !track.length) throw Error('请先录制交互输入');
  const preview = el('canvas'),
    cover = el('canvas'),
    frame = el('canvas'),
    info = el('pre');
  const { width, height } = options;
  const scale = Math.min(1, 720 / Math.max(width, height));
  frame.width = Math.max(2, Math.round((width * scale) / 2) * 2);
  frame.height = Math.max(2, Math.round((height * scale) / 2) * 2);
  const fps = 30,
    count = Math.max(3, Math.round(Math.min(3, options.unlimited ? 3 : options.duration) * fps));
  const points = new Set([0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * (count - 1))));
  const ctx = cover.getContext('2d', { willReadFrequently: true })!,
    g = frame.getContext('2d')!;
  const runner = new ShaderRuntime(el('canvas'), 'manual');
  let encoder: Awaited<ReturnType<typeof movie>>;
  host.replaceChildren(info);
  try {
    if (pack) {
      encoder = await movie(frame, fps, undefined, () => signal.aborted);
      if (!encoder) throw Error('交付包预览视频需要 WebCodecs VP8，可单独下载 HYA 或检测报告');
    }
    const check = () => {
      if (signal.aborted || !current()) throw Error('任务取消或作品已变化');
    };
    project.sound.enabled = false;
    project.preview.mode = 'canvas';
    await runner.initialize();
    check();
    runner.setVisible(false);
    runner.setExportSize({ width, height });
    runner.commit(await runner.prepare(project));
    runner.input.sim = true;
    let gyro: readonly [number, number, number] = [0, 0, 0];
    const results = [],
      times: number[] = [];
    const draw = await previewHya(
      preview,
      main.engine.device,
      asset.bytes,
      signal,
      () => gyro,
      el('canvas'),
      () => {},
      undefined,
      undefined,
      true,
    );
    check();
    if (!draw) throw Error('播放器初始化失败');
    cover.width = width;
    cover.height = height;
    let index = 0;
    const png = () => new Promise<Blob>((ok, no) => cover.toBlob((b) => (b ? ok(b) : no(Error('PNG 编码失败')))));
    let poster: Blob | undefined;
    for (let i = 0; i < count; i++) {
      check();
      const time = i / fps;
      while (track[index + 1] && track[index + 1]!.t <= time + offset) index++;
      const sample = track[index];
      const mouse = sample?.mouse ?? [0, 0, 0, 0];
      gyro = sample?.gyro ?? [0, 0, 0];
      runner.input.mouse = mouse;
      runner.input.spin = [...gyro];
      const start = performance.now();
      draw(time, mouse);
      if (points.has(i) || encoder) {
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(preview, 0, 0);
      }
      await main.engine.device.queue.onSubmittedWorkDone();
      times.push(performance.now() - start);
      runner.renderComparison(time, offset);
      if (points.has(i)) {
        const data = await runner.readImage();
        const diff = difference(data.pixels, ctx.getImageData(0, 0, width, height).data);
        results.push({ time, ...diff });
        if (i === 0 && pack) poster = await png();
      }
      if (encoder) {
        g.clearRect(0, 0, frame.width, frame.height);
        g.drawImage(cover, 0, 0, frame.width, frame.height);
        await encoder.add(i);
      }
      info.textContent = '检测 ' + (i + 1) + ' / ' + count;
      if (i % 5 === 0) await new Promise((ok) => setTimeout(ok, 0));
    }
    const stats = {
      width,
      height,
      offset,
      fps,
      count,
      replay,
      results,
      metric: 'premultiplied RGBA / 255, affected pixels above 3',
      hyaSubmissionAndWaitMs: {
        mean: times.reduce((x, y) => x + y, 0) / times.length,
        p95: times.sort((x, y) => x - y)[Math.ceil(times.length * 0.95) - 1],
      },
      workbench: metric(main),
    };
    const json = new TextEncoder().encode(JSON.stringify(stats, null, 2));
    check();
    info.textContent =
      '时间 · RGBA MAE / 255 · 最大差异 · 偏差 > 3 像素数\n' +
      results.map((x) => x.time.toFixed(3) + ' s · ' + x.mae + ' · ' + x.max + ' · ' + x.changed).join('\n');
    if (pack && encoder && poster) {
      const archive = new FrameArchive(),
        video = await encoder.finish(count);
      archive.add(asset.filename, asset.bytes);
      archive.add('cover.png', new Uint8Array(await poster.arrayBuffer()));
      archive.add('preview.webm', new Uint8Array(await video.arrayBuffer()));
      archive.add('performance.json', json);
      archive.add(
        'parameters.json',
        new TextEncoder().encode(
          JSON.stringify({ parameters: project.parameters ?? [], presets: project.parameterPresets ?? [] }, null, 2),
        ),
      );
      archive.add(
        'README.md',
        new TextEncoder().encode(
          '# ' +
            project.name +
            '\n\n' +
            (project.parameters ?? [])
              .map(
                (q) =>
                  '- ' +
                  q.name +
                  ' · iParams[' +
                  q.slot +
                  '] · ' +
                  q.kind +
                  ' · 默认 ' +
                  q.initial +
                  ' ' +
                  (q.unit ?? '') +
                  (q.kind === 'float' ? ' · ' + q.min + '…' + q.max : ''),
              )
              .join('\n') +
            '\n\nperformance.json 中时间单位为毫秒，workbench.bytes 为纹理估算字节，GPU 不可用时为 null。',
        ),
      );
      check();
      p.download(archive.finish(), asset.filename + '-delivery.zip', 'application/zip');
    } else p.download(json, asset.filename + '-check.json', 'application/json');
  } finally {
    controller.abort();
    encoder?.dispose();
    await runner.dispose();
  }
}
