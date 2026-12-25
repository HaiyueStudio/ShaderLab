import { action, input, select, productDialog, productElement, type ProductPorts } from './toolDialog.js';
import { localizeText as L, t } from '../../shared/dist/views/i18n.js';
import { encodeShare, FrameArchive, type ExportShape } from '../../shared/dist/domain/sharing.js';
import { ShaderRuntime } from './runtime.js';
import { exportPlan } from './exportPlan.js';

// Uncaptured WebGPU errors can arrive after a readback. Check scoped errors
// before handing a frame to either encoder, even if old pixels remain readable.
export async function checkedFrame<T>(runtime: ShaderRuntime, operation: () => Promise<T>) {
  const device = runtime.engine.device;
  const scopes: GPUErrorFilter[] = ['validation', 'out-of-memory', 'internal'];
  for (const filter of scopes) device.pushErrorScope(filter);
  let value: T;
  try {
    value = await operation();
  } finally {
    const errors = await Promise.all(scopes.map(() => device.popErrorScope()));
    const error = errors.find(Boolean);
    if (error) throw Error(error.message);
  }
  runtime.assertReady();
  return value;
}

export function sharing(p: ProductPorts, target: 'frames' | 'video' | 'png' | 'share' = 'share') {
  p.flush();
  const view = productDialog(L('分享与展示', 'Share & showcase'));
  view.root.id = 'sharing-dialog';
  view.body.append(
    action(L('复制只读链接', 'Copy read-only link'), async () => {
      const payload = encodeShare(p.app.snapshot());
      await navigator.clipboard.writeText(location.href.split('#')[0] + '#view/' + payload);
      view.error.textContent = L(
        '链接已复制。链接包含作品内容，请分享给可信的人。',
        'Link copied. The link contains the project.',
      );
    }),
    action(L('全屏播放', 'Fullscreen playback'), () => {
      view.root.close();
      void document.getElementById('viewport')!.requestFullscreen();
    }),
  );
  const shape = select<ExportShape>(L('画幅', 'Aspect'), ['landscape', 'portrait', 'square'], 'landscape'),
    seconds = input(L('时长（秒）', 'Seconds'), '3', 'number'),
    fps = select(L('帧率', 'FPS'), ['15', '24', '30', '60'], '30'),
    progress = productElement('p', '', 'muted');
  seconds.field.min = '0.001';
  seconds.field.step = 'any';
  seconds.field.max = '60';
  view.body.append(
    shape.row,
    seconds.row,
    fps.row,
    productElement(
      'p',
      L(
        '导出指定时间段的 Image 画面，不含音轨；相机和视频作品请使用系统录屏。',
        'Export selected Image range without audio. Use screen recording for live camera/video projects.',
      ),
      'muted',
    ),
  );
  const quality = select(L('分辨率', 'Resolution'), ['SD', 'HD', 'Full HD'], target === 'share' ? 'SD' : 'HD'),
    start = input(L('开始时间（秒）', 'Start (seconds)'), '0', 'number');
  start.field.min = '0';
  start.field.step = '0.01';
  start.field.max = '3600';
  const w = input(L('宽度', 'Width'), '1920', 'number'),
    h = input(L('高度', 'Height'), '1080', 'number');
  view.body.append(quality.row, start.row);
  const interval = p.runtime()?.loop;
  if (interval && target === 'video') {
    start.field.value = String(interval.start);
    seconds.field.value = String(Number((interval.end - interval.start).toFixed(6)));
  }
  if (target === 'video') view.root.querySelector('h2')!.textContent = t('视频与序列帧');
  if (target !== 'share') for (const el of Array.from(view.body.children).slice(0, 2)) el.remove();
  if (target === 'png') {
    view.root.querySelector('h2')!.textContent = L('导出高清 PNG', 'Export PNG');
    view.body.replaceChildren(
      w.row,
      h.row,
      start.row,
      productElement(
        'p',
        L(
          '独立渲染 Image，保留透明度。每边最多 4096，总计最多 8 MP。',
          'Render Image with alpha. Up to 4096 per side and 8 MP total.',
        ),
        'muted',
      ),
    );
  }
  const recorded = input(L('使用录制的交互输入', 'Use input recording'), '', 'checkbox');
  if (p.runtime()?.input.track.length) view.body.append(recorded.row);
  let cached:
    | { canvas: HTMLCanvasElement; runtime: ShaderRuntime; revision: number; session: typeof p.app.state.session }
    | undefined;
  let cancelled = false,
    busy = false;
  const cancel = action(L('取消导出', 'Cancel export'), () => {
    cancelled = true;
  });
  cancel.hidden = true;
  const estimate = productElement('p', '', 'muted');
  view.root.addEventListener(
    'close',
    () => {
      cancelled = true;
      if (cached) {
        const old = cached;
        cached = undefined;
        void old.runtime.dispose().finally(() => old.canvas.remove());
      }
    },
    { once: true },
  );
  const exportMedia = async (kind: 'frames' | 'video' | 'png') => {
    if (busy) return;
    p.flush();
    const { snapshot } = p.app.renderingSnapshot();
    if (snapshot.passes.some((v) => v.enabled && v.channels.some((c) => c.kind === 'camera' || c.kind === 'video')))
      throw Error(L('实时相机与视频输入请使用系统录屏。', 'Use screen recording for live camera and video inputs.'));
    const rate = kind === 'png' ? 60 : Number(fps.field.value),
      duration = Number(seconds.field.value),
      begin = Number(start.field.value);
    if (
      !Number.isFinite(duration) ||
      duration <= 0 ||
      duration > 60 ||
      !Number.isFinite(begin) ||
      begin < 0 ||
      begin > 3600
    )
      throw Error('0 < duration ≤ 60 s · start 0–3600 s');
    const scale = quality.field.selectedIndex,
      wide = [640, 1280, 1920][scale]!,
      short = [360, 720, 1080][scale]!;
    const spec = {
      ...(kind === 'png'
        ? { width: Number(w.field.value), height: Number(h.field.value) }
        : shape.field.value === 'square'
          ? { width: scale ? short : 512, height: scale ? short : 512 }
          : shape.field.value === 'portrait'
            ? { width: short, height: wide }
            : { width: wide, height: short }),
      frames: kind === 'png' ? 1 : Math.max(1, Math.round((begin + duration) * rate) - Math.round(begin * rate)),
      fps: rate,
    };
    if (kind === 'frames' && spec.frames > 300) throw Error(L('序列帧最多 300 帧', 'Up to 300 PNG frames'));
    if (
      ![spec.width, spec.height].every((n) => Number.isInteger(n) && n > 0 && n <= 4096) ||
      spec.width * spec.height > 8388608
    )
      throw Error('1–4096 px · ≤ 8 MP');
    const { timing, targetMiB, replay, warn } = exportPlan(
      snapshot.passes,
      spec,
      begin,
      p.runtime()?.status().bufferFormat ?? 'rgba32float',
    );
    estimate.textContent = L(
      `${spec.frames} 帧 · 实际起点 ${timing.start.toFixed(4)} 秒（第 ${timing.startFrame} 帧） · 渲染目标约 ${targetMiB} MiB · 首帧需渲染 ${replay} 帧`,
      `${spec.frames} frames · Start ${timing.start.toFixed(4)} s (frame ${timing.startFrame}) · Targets ≈ ${targetMiB} MiB · ${replay} frames to first image`,
    );
    view.error.textContent = progress.textContent = '';
    if (warn && !confirm(estimate.textContent + '\n' + L('资源消耗较高，继续导出？', 'Expensive export. Continue?')))
      return;
    cancelled = false;
    cancel.hidden = false;
    busy = true;
    const previous = cached;
    cached = undefined;
    const { revision, session } = p.app.state;
    const canvas = previous?.canvas ?? productElement('canvas', '', 'export-surface'),
      output = productElement('canvas');
    // The GPU renders into explicit offscreen targets. Keep the unused surface small.
    canvas.style.width = canvas.style.height = '1px';
    output.width = spec.width;
    output.height = spec.height;
    document.body.append(canvas);
    const runtime = previous?.runtime ?? new ShaderRuntime(canvas, 'manual');
    let success = false;
    const download: ProductPorts['download'] = (...args) => {
      runtime.assertReady();
      if (!cancelled) p.download(...args);
    };
    let offline: Awaited<ReturnType<typeof import('./movie.js').movie>>,
      recorder: MediaRecorder | undefined,
      stream: MediaStream | undefined;
    try {
      if (!previous) await runtime.initialize();
      runtime.setVisible(false);
      runtime.setExportSize(spec);
      runtime.input.track = recorded.field.checked ? (p.runtime()?.input.track.slice() ?? []) : [];
      runtime.input.replay = runtime.input.track.length > 0;
      snapshot.preview.scale = 1;
      snapshot.preview.mode = 'canvas';
      snapshot.sound.enabled = false;
      if (cancelled) return;
      const first = await checkedFrame(runtime, async () => {
        if (!previous || previous.revision !== revision || previous.session !== session)
          runtime.commit(await runtime.prepare(snapshot));
        const complete = await runtime.seek(
          timing.start,
          rate,
          () => cancelled,
          (done, total) => {
            progress.textContent = L('重放反馈帧 ', 'Replaying feedback ') + done + ' / ' + total;
          },
        );
        if (!complete) throw Error(L('已取消导出', 'Export cancelled'));
        return runtime.readImage();
      });
      if (cancelled) return;
      const archive = new FrameArchive(),
        chunks: BlobPart[] = [];
      let stopped: Promise<void> | undefined;
      if (kind === 'video') offline = await (await import('./movie.js')).movie(output, spec.fps);
      if (kind === 'video' && !offline) {
        progress.textContent = L(
          '使用实时录制，导出时长受渲染速度影响。',
          'Using real-time recording. Duration depends on render speed.',
        );
        const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/mp4'].find(
          (v) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(v),
        );
        if (!mime)
          throw Error(
            L('当前浏览器不支持视频编码，请导出序列帧。', 'Video encoding is unavailable. Export frames instead.'),
          );

        output
          .getContext('2d')!
          .putImageData(new ImageData(new Uint8ClampedArray(first.pixels.buffer, first.pixels.byteOffset, first.pixels.byteLength), first.width, first.height), 0, 0);
        stream = output.captureStream(spec.fps);
        recorder = new MediaRecorder(stream, { mimeType: mime });
        recorder.ondataavailable = (e) => {
          if (e.data.size) chunks.push(e.data);
        };
        stopped = new Promise((resolve, reject) => {
          recorder!.onstop = () => resolve();
          recorder!.onerror = () => reject(Error('Video encoding failed'));
        });
        void stopped.catch(() => {});
        recorder.start();
      }
      for (let i = 0; i < spec.frames; i++) {
        if (cancelled) return;
        const pixels =
          i === 0
            ? first
            : await checkedFrame(runtime, async () => {
                runtime.renderExportFrame(i, spec.fps);
                return runtime.readImage();
              });
        if (cancelled) return;
        runtime.assertReady();
        output
          .getContext('2d')!
          .putImageData(new ImageData(new Uint8ClampedArray(pixels.pixels.buffer, pixels.pixels.byteOffset, pixels.pixels.byteLength), pixels.width, pixels.height), 0, 0);
        if (kind !== 'video') {
          const blob = await new Promise<Blob>((resolve, reject) =>
            output.toBlob((b) => (b ? resolve(b) : reject(Error('PNG encoding failed'))), 'image/png'),
          );
          if (cancelled) return;
          if (kind === 'png') {
            download(blob, snapshot.name + '.png', 'image/png');
            view.error.textContent = L('导出完成', 'Export complete');
            return;
          }
          archive.add(`frame-${String(i).padStart(4, '0')}.png`, new Uint8Array(await blob.arrayBuffer()));
        } else if (offline) await offline.add(i);
        else await new Promise((resolve) => setTimeout(resolve, 1000 / spec.fps));
        progress.textContent = `${i + 1} / ${spec.frames}`;
      }
      if (cancelled) return;
      const safe = snapshot.name.replace(/[^\w\u4e00-\u9fff-]/g, '_');
      if (offline) {
        const video = await offline.finish(spec.frames);
        if (cancelled) return;
        download(video, safe + '.webm', video.type);
      } else if (recorder) {
        recorder.stop();
        await stopped;
        if (cancelled) return;
        download(
          new Blob(chunks),
          safe + (recorder.mimeType.startsWith('video/mp4') ? '.mp4' : '.webm'),
          recorder.mimeType,
        );
      } else {
        archive.add(
          'manifest.json',
          new TextEncoder().encode(
            JSON.stringify({ ...spec, ...timing, origin: 'top-left', source: 'Image', audio: false }),
          ),
        );
        download(archive.finish(), safe + '-frames.zip', 'application/zip');
      }
      success = true;
      progress.textContent = L('导出完成', 'Export complete');
    } catch (error) {
      if (!cancelled) throw error;
    } finally {
      if (cancelled) progress.textContent = L('已取消导出', 'Export cancelled');
      try {
        offline?.dispose();
        if (recorder && recorder.state !== 'inactive') recorder.stop();
        stream?.getTracks().forEach((v) => v.stop());
      } finally {
        try {
          if (success && !cancelled && view.root.open) cached = { runtime, canvas, revision, session };
          else await runtime.dispose();
        } finally {
          if (!cached) canvas.remove();
          cancel.hidden = true;
          busy = false;
        }
      }
    }
  };
  if (target === 'png')
    view.body.append(
      action(L('导出 PNG', 'Export PNG'), () => exportMedia('png')),
      progress,
    );
  else
    view.body.append(
      action(L('导出 PNG 序列 ZIP', 'Export PNG sequence ZIP'), () => exportMedia('frames')),
      action(L('导出短视频', 'Export short video'), () => exportMedia('video')),
      progress,
    );
  view.body.append(estimate, cancel);
}
