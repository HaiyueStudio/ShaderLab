import { loadQueue, saveQueue } from './studioExtras.js';
import { exportName } from './exportName.js';
import { audioEdit } from './audioEdit.js';
import { action, input, select, productDialog, productElement, type ProductPorts } from './toolDialog.js';
import { localizeText as L, t } from '../../shared/dist/views/i18n.js';
import { encodeShare, FrameArchive, type ExportShape } from '../../shared/dist/domain/sharing.js';
import { ShaderRuntime } from './runtime.js';
import { sceneModelBytes } from './preparedModel.js';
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
    fps = select(L('帧率', 'FPS'), ['15', '24', '25', '30', '60', '120'], '30'),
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
        '按时间轴逐帧导出 Image。相机输入请使用系统录屏。',
        'Frame-accurate Image export. Use screen recording for live camera inputs.',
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
  // Settings, presets, input and shader code must come from a single revision, even
  // if an IPC client switches the active project while a GPU readback is pending.
  const { session, revision } = p.app.state;
  const { snapshot: source } = p.app.renderingSnapshot();
  const initialScene = p.runtime()?.sceneSnapshot();
  const capture = p.runtime()?.input;
  const track = capture?.track.slice() ?? [];
  const bufferFormat = p.runtime()?.status().bufferFormat ?? 'rgba32float';
  const recorded = input(L('使用录制的交互输入', 'Use input recording'), '', 'checkbox');
  if (track.length) view.body.append(recorded.row);
  const sound = select(L('视频音轨', 'Video soundtrack'), ['None', 'Sound', 'File'], 'None');
  const file = input(L('音频文件', 'Audio file'), '', 'file');
  file.field.accept = 'audio/*';
  file.row.hidden = true;
  sound.field.onchange = () => (file.row.hidden = sound.field.value !== 'File');
  const presets = source.parameterPresets ?? [];
  const preset = select(L('参数预设', 'Parameters'), ['Current', ...presets.map((x) => x.name)], 'Current');
  if (presets.length) view.body.append(preset.row);
  if (target !== 'png') view.body.append(sound.row, file.row);
  const scene = select('输出内容', ['Image', '3D'], 'Image'),
    audioTools = audioEdit(file.field);
  const modelBytes = (current: typeof initialScene, passes: typeof source.passes) =>
    sceneModelBytes(current?.saved.shape==='GLB'?current.model:undefined,current?.saved.options,passes,scene.field.value==='3D');
  view.body.append(scene.row);
  if (target !== 'png') view.body.append(audioTools.root);
  const controls = [
    shape.field,
    seconds.field,
    fps.field,
    quality.field,
    start.field,
    preset.field,
    sound.field,
    w.field,
    h.field,
    scene.field,
    ...audioTools.controls,
  ];
  type Job = {
    sheet?: boolean;
    sourceKey: string;
    values: string[];
    replay: boolean;
    file?: File | undefined;
    kind: 'png' | 'frames' | 'video';
    alpha: boolean;
    template: string;
  };
  const jobs: Job[] = [];
  const sheetMode = input('导出 Sprite Sheet 图集与帧坐标（保留 Image 透明度）', '', 'checkbox');
  if (target !== 'png') view.body.append(sheetMode.row);
  const pattern = input('文件名模板', '{name}');
  pattern.field.maxLength = 120;
  pattern.field.id = 'export-filename';
  const alpha = input('透明 WebM · 保留 Image Alpha', '', 'checkbox');
  alpha.field.disabled = true;
  if (target !== 'png') {
    view.body.append(alpha.row);
    if (typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined') {
      void VideoEncoder.isConfigSupported({ codec: 'vp8', width: 640, height: 360, framerate: 30, bitrate: 2000000 })
        .then((v) => (alpha.field.disabled = !v.supported))
        .catch(() => {});
    }
  }
  view.body.append(
    pattern.row,
    productElement('small', '{name} · {width} · {height} · {fps} · {index} · {preset} · {date}'),
  );
  const queueKey = (target === 'png' ? 'png-queue:' : 'media-queue:') + source.id;
  const originalSource = { source, track, initialScene };
  type Bundle = typeof originalSource;
  const currentKey = crypto.randomUUID();
  const sources = new Map<string, Bundle>([[currentKey, originalSource]]);
  const chooseSource = (key: string) => {
    const b = sources.get(key)!;
    const items = b.source.parameterPresets ?? [];
    preset.field.replaceChildren(...['Current', ...items.map((q) => q.name)].map((x) => new Option(x, x)));
    preset.row.hidden = !items.length;
    recorded.row.hidden = !b.track.length;
    if (!b.track.length) recorded.field.checked = false;
  };
  let queueVersion: string | undefined;
  const state = productElement('small', '正在读取本机队列…');
  view.body.append(state);
  let editing: Job | undefined;
  let ready = false;
  const loaded = (async () => {
    try {
      if (track.length) await capture?.flushHits();
      const saved = await loadQueue<Job, Bundle | Map<string, Bundle>>(source.id, queueKey);
      const stored = saved.jobs;
      queueVersion = saved.version;
      if (stored?.length && view.root.open) {
        const prior = saved.source;
        for (const job of stored) {
          job.sourceKey ??= 'legacy';
          const b = prior instanceof Map ? prior.get(job.sourceKey) : prior;
          if (!b?.source || b.source.id !== source.id) throw Error('缺少队列快照');
          sources.set(job.sourceKey, b);
        }
        jobs.push(...stored);
        renderJobs();
        state.textContent = '已恢复 ' + jobs.length + ' 项，按各自入队版本导出。新增任务使用当前版本。';
        chooseSource(currentKey);
        if (!recorded.row.isConnected) view.body.append(recorded.row);
        if (!preset.row.isConnected) view.body.append(preset.row);
      } else state.textContent = '队列保存在本机，关闭窗口后可继续。';
      ready = true;
    } catch (e) {
      state.textContent = '读取队列失败，将使用当前面板中的临时队列。' + String(e);
      ready = true;
    }
  })();
  let writes = Promise.resolve();
  function persist() {
    const list = jobs.slice(),
      bundle = new Map(list.map((job) => [job.sourceKey, sources.get(job.sourceKey)!]));
    for (const key of sources.keys()) if (key !== currentKey && !bundle.has(key)) sources.delete(key);
    writes = writes
      .then(async () => {
        queueVersion = await saveQueue(source.id, queueKey, queueVersion, list, bundle);
      })
      .catch((e) => {
        state.textContent = '本机队列写入失败，暂时仅保留在当前面板。' + String(e);
      });
    return writes;
  }
  let running = false,
    jobFile: File | undefined,
    serial = 0;
  let cached:
    | {
        canvas: HTMLCanvasElement;
        runtime: ShaderRuntime;
        variant: string;
        revision: number;
        session: typeof p.app.state.session;
      }
    | undefined;
  let cancelled = false,
    busy = false;
  let keepOriginal = false;
  const resume = action(L('继续导出原版本', 'Continue original revision'), async () => {
    if (running || busy || !jobs.length) return;
    keepOriginal = true;
    resume.hidden = true;
    await runQueue();
  });
  resume.hidden = true;
  function requireSource() {
    if ((running && keepOriginal) || (session === p.app.state.session && revision === p.app.state.revision)) return;
    resume.hidden = !jobs.length;
    progress.textContent = '';
    throw Error(
      jobs.length
        ? L(
            '作品版本已变化，队列已暂停。可继续导出原版本，或重新打开面板使用新版本。',
            'Project changed. Queue paused. Continue the original revision or reopen to use the latest.',
          )
        : L('作品版本已变化，请重新打开导出面板。', 'Project changed. Reopen export.'),
    );
  }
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
  function specification(kind: 'png' | 'frames' | 'video') {
    const rate = kind === 'png' ? 60 : Number(fps.field.value),
      duration = +seconds.field.value,
      begin = +start.field.value;
    const scale = quality.field.selectedIndex,
      wide = [640, 1280, 1920][scale]!,
      short = [360, 720, 1080][scale]!;
    return {
      ...(kind === 'png'
        ? { width: +w.field.value, height: +h.field.value }
        : shape.field.value === 'square'
          ? { width: scale ? short : 512, height: scale ? short : 512 }
          : shape.field.value === 'portrait'
            ? { width: short, height: wide }
            : { width: wide, height: short }),
      frames: kind === 'png' ? 1 : Math.max(1, Math.round((begin + duration) * rate) - Math.round(begin * rate)),
      fps: rate,
    };
  }
  function forecast(kind: 'png' | 'frames' | 'video') {
    const spec = specification(kind),
      px = spec.width * spec.height;
    if (!(px > 0 && px <= 8388608 && spec.frames <= 7200)) return (estimate.textContent = '请检查尺寸与时长');
    try {
      const { targetMiB, replay } = exportPlan(source.passes, spec, +start.field.value, bufferFormat,false,true,initialScene?.saved.options,modelBytes(initialScene,source.passes));
      const video = kind === 'video',
        alphaCost = video && alpha.field.checked ? 2 : 1;
      const bytes = video
        ? ((Math.min(24000000, px * spec.fps * 0.2) * alphaCost + (sound.field.value === 'None' ? 0 : 128000)) *
            spec.frames) /
          spec.fps /
          8
        : px * spec.frames * 2;
      const seconds =
        (spec.frames + replay - 1) / Math.max(1, p.runtime()?.status().fps || 30) +
        (spec.frames * px * (video ? 0.006 * alphaCost : 0.02)) / 1e6;
      const memory = targetMiB + (px * (video ? 24 * alphaCost : 16) + bytes) / 1048576;
      estimate.textContent =
        spec.width +
        '×' +
        spec.height +
        ' · ' +
        spec.frames +
        ' 帧 · 预计文件 ' +
        (bytes / 1048576).toFixed(2) +
        ' MiB · 约 ' +
        seconds.toFixed(1) +
        ' s · 内存约 ' +
        Math.ceil(memory) +
        ' MiB（按预览帧率、码率及 PNG 50% 压缩估算）';
    } catch {
      estimate.textContent = '请检查导出参数';
    }
  }
  const refreshEstimate = () => {
    if (!busy) forecast(editing?.kind ?? (target === 'png' ? 'png' : target === 'frames' ? 'frames' : 'video'));
  };
  view.body.addEventListener('input', refreshEstimate);
  view.body.addEventListener('change', refreshEstimate);
  refreshEstimate();
  const exportMedia = async (kind: 'frames' | 'video' | 'png') => {
    if (busy) return;
    p.flush();
    requireSource();
    if (editing) throw Error('请先保存单项修改');
    const key = running ? jobs[0]!.sourceKey : currentKey;
    const bundle = sources.get(key)!;
    const snapshot = structuredClone(bundle.source);
    const selected = snapshot.parameterPresets?.find((q) => q.name === preset.field.value);
    const transparent = kind === 'video' && alpha.field.checked;
    if (transparent && scene.field.value === '3D') throw Error('透明视频仅适用于 Image');
    if (selected)
      for (const param of snapshot.parameters ?? []) {
        const value = selected.values[param.slot];
        if (value !== undefined) param.value = structuredClone(value);
      }
    const audio = kind === 'video' ? sound.field.value : 'None',
      isScene = scene.field.value === '3D',
      variant = JSON.stringify([isScene, audio, preset.field.value, key]);
    const sourceFile = running ? jobFile : file.field.files?.[0];
    if (audio === 'Sound' && !snapshot.sound.enabled) throw Error(L('请先启用 Sound', 'Enable Sound first'));
    if (audio === 'File' && !sourceFile) throw Error(L('请选择音频文件', 'Choose an audio file'));
    if (snapshot.passes.some((v) => v.enabled && v.channels.some((c) => c.kind === 'camera')))
      throw Error(L('实时相机输入请使用系统录屏。', 'Use screen recording for live camera inputs.'));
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
    const spec = specification(kind);
    const safe = exportName(pattern.field.value, snapshot.name, spec, serial, running, preset.field.value);
    const sprite = kind === 'frames' && sheetMode.field.checked;
    const columns = Math.min(
      Math.ceil(Math.sqrt((spec.frames * spec.height) / spec.width)),
      Math.floor(8192 / spec.width),
      spec.frames,
    );
    const rows = Math.ceil(spec.frames / columns);
    if (sprite && (spec.height * rows > 8192 || spec.width * spec.height * rows * columns > 16777216))
      throw Error('图集须在 8192×8192 且总计 1600 万像素以内，请减小帧尺寸或数量');
    if (kind === 'frames' && spec.frames > 300) throw Error(L('序列帧最多 300 帧', 'Up to 300 PNG frames'));
    if (
      ![spec.width, spec.height].every((n) => Number.isInteger(n) && n > 0 && n <= 4096) ||
      spec.width * spec.height > 8388608
    )
      throw Error('1–4096 px · ≤ 8 MP');
    const { timing, targetMiB, replay, warn } = exportPlan(snapshot.passes, spec, begin, bufferFormat,false,true,bundle.initialScene?.saved.options,modelBytes(bundle.initialScene,snapshot.passes));
    estimate.textContent = L(
      `${spec.frames} 帧 · 实际起点 ${timing.start.toFixed(4)} 秒（第 ${timing.startFrame} 帧） · 渲染目标与模型约 ${targetMiB} MiB · 首帧需渲染 ${replay} 帧`,
      `${spec.frames} frames · Start ${timing.start.toFixed(4)} s (frame ${timing.startFrame}) · Targets and model ≈ ${targetMiB} MiB · ${replay} frames to first image`,
    );
    view.error.textContent = progress.textContent = '';
    if (warn && !confirm(estimate.textContent + '\n' + L('资源消耗较高，继续导出？', 'Expensive export. Continue?'))) {
      cancelled = true;
      return;
    }
    cancelled = false;
    cancel.hidden = false;
    busy = true;
    const previous = cached;
    cached = undefined;
    const canvas = previous?.canvas ?? productElement('canvas', '', 'export-surface'),
      output = productElement('canvas');
    // Only scene output needs a full-size presentation surface.
    canvas.style.width = (isScene ? spec.width : 1) + 'px';
    canvas.style.height = (isScene ? spec.height : 1) + 'px';
    let theta = 0;
    output.width = spec.width;
    output.height = spec.height;
    const sheet = productElement('canvas');
    if (sprite) {
      sheet.width = spec.width * columns;
      sheet.height = spec.height * rows;
    }
    document.body.append(canvas);
    const runtime = previous?.runtime ?? new ShaderRuntime(canvas, 'manual');
    let success = false;
    const download: ProductPorts['download'] = (...args) => {
      runtime.assertReady();
      if (!cancelled) {
        requireSource();
        p.download(...args);
      }
    };
    let offline: Awaited<ReturnType<typeof import('./movie.js').movie>>,
      recorder: MediaRecorder | undefined,
      stream: MediaStream | undefined;
    try {
      if (!previous) await runtime.initialize();
      runtime.setVisible(false);
      runtime.setExportSize(spec);
      runtime.input.track = recorded.field.checked ? bundle.track : [];
      runtime.input.replay = runtime.input.track.length > 0;
      snapshot.preview.scale = 1;
      snapshot.preview.mode = isScene ? 'scene' : 'canvas';
      snapshot.sound.enabled = audio === 'Sound';
      if (cancelled) return;
      const first = await checkedFrame(runtime, async () => {
        if (!previous || previous.variant !== variant || previous.revision !== revision || previous.session !== session)
          runtime.commit(await runtime.prepare(snapshot));
        if (isScene||runtime.spatialOutput&&bundle.initialScene) {
          if (!bundle.initialScene) throw Error('请先运行作品');
          theta = runtime.copyScene(bundle.initialScene);
        }
        const complete = await runtime.seek(
          timing.start,
          rate,
          () => cancelled,
          (done, total) => {
            progress.textContent = L('重放反馈帧 ', 'Replaying feedback ') + done + ' / ' + total;
          },
        );
        if (!complete) throw Error(L('已取消导出', 'Export cancelled'));
        if (isScene) {
          runtime.drawScene(output, theta);
          return;
        }
        return runtime.readImage();
      });
      if (cancelled) return;
      const archive = new FrameArchive(),
        chunks: BlobPart[] = [];
      let stopped: Promise<void> | undefined;
      if (kind === 'video') {
        let buffer: AudioBuffer | undefined;
        if (audio !== 'None') {
          const duration = spec.frames / rate;
          const ctx = new OfflineAudioContext(2, Math.round(48000 * duration), 48000);
          const source = ctx.createBufferSource();
          if (audio === 'Sound') {
            const clip = await runtime.soundClip(timing.start, duration, () => cancelled);
            const data = ctx.createBuffer(2, clip.left.length, clip.sampleRate);
            data.getChannelData(0).set(clip.left);
            data.getChannelData(1).set(clip.right);
            source.buffer = data;
          } else {
            if (sourceFile!.size > 64 * 1024 ** 2) throw Error('Audio ≤ 64 MiB');
            source.buffer = await ctx.decodeAudioData(await sourceFile!.arrayBuffer());
          }
          if (audio === 'File') audioTools.start(ctx, source, duration);
          else {
            source.connect(ctx.destination);
            source.start(0);
          }
          buffer = await ctx.startRendering();
        }
        if (cancelled) return;
        offline = await (await import('./movie.js')).movie(output, spec.fps, buffer, () => cancelled, transparent);
        if (transparent && !offline) throw Error('当前配置不支持透明 WebM');
        if (buffer && !offline) throw Error(L('含音轨的视频需要 WebCodecs', 'Audio requires WebCodecs'));
      }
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

        if (first)
          output
            .getContext('2d')!
            .putImageData(
              new ImageData(
                new Uint8ClampedArray(first.pixels.buffer, first.pixels.byteOffset, first.pixels.byteLength),
                first.width,
                first.height,
              ),
              0,
              0,
            );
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
        requireSource();
        const pixels =
          i === 0
            ? first
            : await checkedFrame(runtime, async () => {
                await runtime.renderMediaFrame(timing.startFrame + i, spec.fps, () => cancelled);
                if (isScene) {
                  runtime.drawScene(output, theta);
                  return;
                }
                return runtime.readImage();
              });
        if (cancelled) return;
        runtime.assertReady();
        if (pixels)
          output
            .getContext('2d')!
            .putImageData(
              new ImageData(
                new Uint8ClampedArray(pixels.pixels.buffer, pixels.pixels.byteOffset, pixels.pixels.byteLength),
                pixels.width,
                pixels.height,
              ),
              0,
              0,
            );
        if (sprite) {
          sheet.getContext('2d')!.drawImage(output, (i % columns) * spec.width, Math.floor(i / columns) * spec.height);
        } else if (kind !== 'video') {
          const blob = await new Promise<Blob>((resolve, reject) =>
            output.toBlob((b) => (b ? resolve(b) : reject(Error('PNG encoding failed'))), 'image/png'),
          );
          if (cancelled) return;
          if (kind === 'png') {
            download(blob, safe + '.png', 'image/png');
            success = true;
            view.error.textContent = L('导出完成', 'Export complete');
            return true;
          }
          archive.add(`frame-${String(i).padStart(4, '0')}.png`, new Uint8Array(await blob.arrayBuffer()));
        } else if (offline) await offline.add(i);
        else await new Promise((resolve) => setTimeout(resolve, 1000 / spec.fps));
        progress.textContent = `${i + 1} / ${spec.frames}`;
      }
      if (cancelled) return;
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
        if (sprite) {
          const blob = await new Promise<Blob>((ok, no) =>
            sheet.toBlob((b) => (b ? ok(b) : no(Error('图集编码失败')))),
          );
          archive.add('atlas.png', new Uint8Array(await blob.arrayBuffer()));
        }
        archive.add(
          'manifest.json',
          new TextEncoder().encode(
            JSON.stringify({
              ...spec,
              ...timing,
              ...(sprite
                ? {
                    columns,
                    rows,
                    rects: Array.from({ length: spec.frames }, (_, i) => [
                      (i % columns) * spec.width,
                      Math.floor(i / columns) * spec.height,
                      spec.width,
                      spec.height,
                    ]),
                  }
                : {}),
              origin: 'top-left',
              source: isScene ? '3D' : 'Image',
              audio: false,
            }),
          ),
        );
        download(archive.finish(), safe + (sprite ? '-atlas.zip' : '-frames.zip'), 'application/zip');
      }
      success = true;
      progress.textContent = L('导出完成', 'Export complete');
      return true;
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
          if (success && !cancelled && view.root.open) cached = { runtime, canvas, revision, session, variant };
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
  const list = productElement('ol'),
    batch = productElement('p', '', 'muted');
  const assign = (job: Job) => {
    sheetMode.field.checked = !!job.sheet;
    chooseSource(job.sourceKey);
    controls.forEach((x, i) => (x.value = job.values[i]!));
    pattern.field.value = job.template;
    alpha.field.checked = job.alpha;
    recorded.field.checked = job.replay;
    file.row.hidden = sound.field.value !== 'File';
  };
  const settings = (kind: Job['kind']): Job => ({
    kind,
    sheet: sheetMode.field.checked,
    sourceKey: editing?.sourceKey ?? currentKey,
    values: controls.map((x) => x.value),
    replay: recorded.field.checked,
    alpha: alpha.field.checked,
    template: pattern.field.value,
    file: file.field.files?.[0] ?? editing?.file,
  });
  function renderJobs() {
    list.replaceChildren();
    jobs.forEach((job, i) => {
      const v = job.values,
        row = productElement(
          'li',
          [
            job.kind,
            'v·' + job.sourceKey.slice(0, 6),
            job.kind === 'png' ? v[7] + '×' + v[8] : v[3] + ' · ' + v[0] + ' · ' + v[1] + 's · ' + v[2] + 'fps',
            '@' + v[4],
            v[5],
            job.template,
            job.file?.name,
          ]
            .filter(Boolean)
            .join(' · '),
        );
      const change = (label: string, fn: () => void) =>
        action(label, () => {
          if (running || busy || !jobs.includes(job)) return;
          fn();
          renderJobs();
          return persist();
        });
      const move = (delta: number) => {
        jobs.splice(i, 1);
        jobs.splice(i + delta, 0, job);
      };
      if (i > 0) row.append(change('上移', () => move(-1)));
      if (i + 1 < jobs.length) row.append(change('下移', () => move(1)));
      row.append(
        change(editing === job ? '保存修改' : '编辑', () => {
          if (editing === job) {
            jobs[i] = settings(job.kind);
            chooseSource(currentKey);
            editing = undefined;
          } else {
            if (editing) throw Error('请先保存单项修改');
            editing = job;
            file.field.value = '';
            assign(job);
            forecast(job.kind);
            view.body.scrollTop = 0;
          }
        }),
        change('删除', () => {
          jobs.splice(i, 1);
          if (editing === job) {
            editing = undefined;
            chooseSource(currentKey);
          }
        }),
      );
      list.append(row);
    });
    if (!jobs.length) {
      chooseSource(currentKey);
      resume.hidden = true;
      keepOriginal = false;
    }
  }
  const enqueue = async (kind: Job['kind']) => {
    await loaded;
    if (running || busy || !ready) return;
    requireSource();
    if (editing) throw Error('请先保存单项修改');
    if (jobs.length >= 20) throw Error('≤ 20 jobs');
    jobs.push(settings(kind));
    editing = undefined;
    renderJobs();
    return persist();
  };
  if (target === 'png') view.body.append(action('+ PNG', () => enqueue('png')));
  else
    view.body.append(
      action('+ WebM', () => enqueue('video')),
      action('+ PNG ZIP', () => enqueue('frames')),
    );
  async function runQueue() {
    await loaded;
    await writes;
    if (editing) throw Error('请先保存单项修改');
    if (busy || running || !jobs.length) return;
    running = true;
    cancelled = false;
    serial = 0;
    const total = jobs.length,
      original = settings('png');
    try {
      while (jobs.length && view.root.open && !cancelled) {
        const job = jobs[0]!;
        batch.textContent = ++serial + ' / ' + total;
        assign(job);
        recorded.field.checked = job.replay;
        jobFile = job.file;
        const complete = await exportMedia(job.kind);
        if (cancelled || !complete) break;
        jobs.shift();
        renderJobs();
        await persist();
      }
    } finally {
      assign(original);
      running = false;
      jobFile = undefined;
      if (!jobs.length) keepOriginal = false;
    }
  }
  view.body.append(
    list,
    batch,
    action(L('依次导出队列', 'Run queue'), runQueue),
    resume,
    action(L('清空队列', 'Clear queue'), () => {
      if (!running && ready) {
        jobs.length = 0;
        editing = undefined;
        renderJobs();
        void persist();
        keepOriginal = false;
        resume.hidden = true;
        list.replaceChildren();
        batch.textContent = '';
      }
    }),
  );
}
