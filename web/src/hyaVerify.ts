import { controlSource, type CheckOptions } from './deliveryOptions.js';
import type { ShaderProject } from './model.js';
import { ShaderRuntime } from './runtime.js';
import { previewHya } from './hyaPreview.js';
import { movie } from './movie.js';
import { productElement as el, type ProductPorts } from './toolDialog.js';
import { FrameArchive } from '../../shared/dist/domain/sharing.js';
import { metric } from './diagnosticTools.js';
import type { HyaExportOptions } from '../../shared/dist/domain/hyaExport.js';

export function difference(a: Uint8Array, b: Uint8ClampedArray, threshold = 3) {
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
    if (peak > threshold) changed++;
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
  policy: CheckOptions,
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
    count = Math.max(1, Math.ceil(policy.duration * fps));
  const points = new Set(
    Array.from({ length: policy.samples }, (_, i) => Math.round((i * (count - 1)) / (policy.samples - 1))),
  );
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
        const diff = difference(data.pixels, ctx.getImageData(0, 0, width, height).data, policy.threshold);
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
    const status = results.some((d) => d.mae > policy.threshold || d.changed > width * height * 0.05)
      ? 'fail'
      : results.some((d) => d.changed)
        ? 'warning'
        : 'pass';
    const mean = times.reduce((a, b) => a + b, 0) / times.length;
    const scaleHint = Math.min(1, Math.sqrt(1000 / 30 / Math.max(1, mean)));
    const recommendation =
      scaleHint < 1
        ? '建议 30 FPS 试用 ' +
          Math.max(1, Math.floor(width * scaleHint)) +
          '×' +
          Math.max(1, Math.floor(height * scaleHint)) +
          '，降低反馈分辨率或采样数'
        : '本机平均提交等待在 30 FPS 预算内';
    const stats = {
      status,
      threshold: policy.threshold,
      recommendation,
      width,
      height,
      offset,
      fps,
      count,
      replay,
      results,
      metric: 'premultiplied RGBA / 255, affected pixels above ' + policy.threshold,
      hyaSubmissionAndWaitMs: {
        mean: times.reduce((x, y) => x + y, 0) / times.length,
        p95: times.sort((x, y) => x - y)[Math.ceil(times.length * 0.95) - 1],
      },
      workbench: metric(main),
    };
    const json = new TextEncoder().encode(JSON.stringify(stats, null, 2));
    check();
    info.textContent =
      { pass: '通过', warning: '警告', fail: '失败' }[status] +
      ' · ' +
      recommendation +
      '\n时间 · RGBA MAE / 255 · 最大差异 · 偏差 > ' +
      policy.threshold +
      ' 像素数\n' +
      results.map((x) => x.time.toFixed(3) + ' s · ' + x.mae + ' · ' + x.max + ' · ' + x.changed).join('\n');
    if (pack && encoder && poster) {
      const archive = new FrameArchive(),
        video = await encoder.finish(count);
      archive.add(asset.filename, asset.bytes);
      const { cover, ...metadata } = policy.metadata;
      archive.add(
        'cover.png',
        cover
          ? Uint8Array.from(atob(cover.split(',')[1]!), (c) => c.charCodeAt(0))
          : new Uint8Array(await poster.arrayBuffer()),
      );
      archive.add(
        'metadata.json',
        new TextEncoder().encode(JSON.stringify({ ...metadata, cover: 'cover.png' }, null, 2)),
      );
      archive.add('controls.mjs', new TextEncoder().encode(controlSource(project)));
      archive.add(
        'example.html',
        new TextEncoder().encode(
          '<!doctype html><meta charset="UTF-8"><title>ShaderLab</title><img src="cover.png" width="320"><section id="controls"></section><output></output><script type="module">import {mount} from "./controls.mjs";mount(document.querySelector("section"),{setParameter(slot,value){document.querySelector("output").textContent=JSON.stringify({slot,value})}})</script>',
        ),
      );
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
            '\n\n通过 HTTP 打开 example.html 查看面板事件。接入时将示例中的事件记录对象替换为已初始化的 AnimationShaderEffect 实例。\n\nperformance.json 中时间单位为毫秒，workbench.bytes 为纹理估算字节，GPU 不可用时为 null。',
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
