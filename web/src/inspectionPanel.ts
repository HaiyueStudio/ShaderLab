import {grading} from './colorPreview.js'
import { dock } from './controlWidgets.js';
import { ShaderRuntime } from './runtime.js';
import { action, input, select, productDialog, productElement, type ProductPorts } from './toolDialog.js';
import { localizeText as L } from '../../shared/dist/views/i18n.js';
import { pixelLab } from './pixelLab.js';
import { graphPanel } from './passGraph.js';
import { inspectPixel, passDependencies } from '../../shared/dist/domain/inspection.js';
import type { PassId } from './model.js';
import { devices, highlight } from './diagnosticTools.js';
export async function inspection(p: ProductPorts) {
  const session = () => p.app.state.session;
  const r = p.runtime();
  if (!r) throw Error(L('请先运行作品', 'Run the project first'));
  const owner = session(),
    view = productDialog(L('画面与 Pass 调试', 'Pixels & passes'));
  view.root.id = 'inspection-dialog';
  dock(view.root, p);
  const pass = select(
      L('单独查看', 'Isolate pass'),
      p.app.state.project.passes.filter((v) => v.enabled).map((v) => v.id),
      r.viewed,
    ),
    image = productElement('canvas'),
    info = productElement('pre'),
    timing = productElement('pre'),
    graph = productElement('pre');
  image.className = 'inspection-image';
  image.width = image.height = 0;
  const channels = select(
    L('颜色通道', 'Channels'),
    ['RGBA', 'R', 'G', 'B', 'A', 'NaN / Inf', '< 0', '> 1', 'UV', 'Normal', 'Depth · R', 'SDF · R', '异常总览'],
    'RGBA',
  );
  const device = select('模拟分辨率 · 快照', devices, devices[0]!);
  const legend = productElement('output');
  const points: { x: number; y: number; values: number[][] }[] = [],
    probes = productElement('pre'),
    plot = productElement('canvas'),
    trend: number[] = [];
  plot.width = 500;
  plot.height = 72;
  plot.className = 'studio-chart';
  let serial = 0,
    reading = false;
  const samples = () =>
    JSON.stringify(
      { time: r.status().time, frame: r.status().frame, resolution: [image.width, image.height], ...r.input.last },
      (k, v) => (k === 'keyboard' ? undefined : v),
    );

  const surface = productElement('div', '', 'pixel-surface'),
    pins = productElement('div', '', 'probe-pins');
  surface.append(image, pins);
  const palette = ['#ff865e', '#68f599', '#669fff', '#e5b7ff', '#ffd950', '#fff'];
  const placePins = () => {
    surface.style.width = 'min(100%, ' + Math.max(1, (400 * image.width) / image.height) + 'px)';
    pins.replaceChildren(
      ...points.map(({ x, y }, i) => {
        const mark = productElement('span', String(i + 1));
        mark.style.cssText = 'left:' + x * 100 + '%;top:' + y * 100 + '%;color:' + palette[i];
        return mark;
      }),
    );
  };
  image.addEventListener('pixels-updated', placePins);
  const traces = productElement('div');
  const probeChannel = select('探针曲线 · 2 Hz', ['R', 'G', 'B', 'A'], 'R');
  function chart() {
    traces.replaceChildren();
    const lists = points.map((pt) => pt.values.map((v) => v[probeChannel.field.selectedIndex]!));
    const values = lists.flat().filter(Number.isFinite),
      min = Math.min(0, ...values),
      max = Math.max(1, ...values);
    if (!lists.length) return;
    const c = productElement('canvas', '', 'studio-chart');
    c.width = 500;
    c.height = 104;
    const g = c.getContext('2d')!;
    g.font = '13px monospace';
    lists.forEach((list, i) => {
      g.fillStyle = g.strokeStyle = palette[i]!;
      g.fillText('#' + (i + 1), i * 80 + 10, 14);
      g.beginPath();
      list.forEach((v, k) => {
        if (Number.isFinite(v)) g.lineTo(4 + k * 4.9, 100 - ((v - min) / (max - min)) * 78);
      });
      g.stroke();
    });
    traces.append(
      c,
      productElement('small', min.toPrecision(4) + ' … ' + max.toPrecision(4) + ' · 最近 100 次实时采样'),
    );
  }
  probeChannel.field.onchange = chart;
  type Frame = Awaited<ReturnType<ShaderRuntime['readImage']>>;
  const frames: { n: number; pixels: Frame }[] = [];
  const rec = input('记录历史快照 · 2 Hz', '', 'checkbox'),
    freeze = input('冻结时间、鼠标和陀螺仪', '', 'checkbox'),
    history = input('回看 · 0 为实时', '0', 'range'),
    counter = productElement('output');
  let resume = false;
  freeze.field.onchange = () => {
    if (freeze.field.checked) {
      resume = r.status().playing;
      r.input.frozen = structuredClone(r.input.last);
      p.app.dispatch({ type: 'preview.play', value: false });
    } else release();
  };
  function release() {
    delete r!.input.frozen;
    if (resume && session() === owner) p.app.dispatch({ type: 'preview.play', value: true });
    resume = false;
  }
  history.field.max = '0';
  history.field.oninput = () => void update().catch((e) => (view.error.textContent = String(e)));
  function tempFormat(project: ReturnType<typeof p.app.snapshot>, id: PassId) {
    const pass = project.passes.find((v) => v.id === id);
    if (pass?.target?.format === 'rgba8unorm') pass.target.format = 'rgba16float';
  }
  const scan = action('重放前 120 帧 · 查找首个 NaN / Inf', async () => {
    const id = pass.field.value as PassId,
      project = p.app.renderingSnapshot().snapshot;
    tempFormat(project, id);
    if (project.passes.some((v) => v.enabled && v.channels.some((c) => c.kind === 'camera' || c.kind === 'video')))
      throw Error('不支持实时媒体');
    const temp = new ShaderRuntime(productElement('canvas'), 'manual'),
      cancel = () => !view.root.open || owner !== session();
    project.sound.enabled = false;
    project.preview.mode = 'canvas';
    try {
      temp.inspectFloat = true;
      await temp.initialize();
      temp.setVisible(false);
      temp.input.frozen = structuredClone(r.input.last);
      temp.setExportSize({ width: r.status().width, height: r.status().height });
      temp.commit(await temp.prepare(project));
      for (let n = 0; n < 120 && !cancel(); n++) {
        await temp.renderMediaFrame(n, 60, cancel);
        const data = await temp.readImage(id, true);
        if (!data.raw) throw Error('需要浮点数据');
        const at = data.raw.findIndex((v) => !Number.isFinite(v));
        counter.textContent = id + ' · ' + n + '/119';
        if (at !== -1) {
          counter.textContent +=
            ' · (' +
            (Math.floor(at / 4) % data.width) +
            ', ' +
            (data.height - 1 - Math.floor(at / 4 / data.width)) +
            ') ' +
            'RGBA'[at % 4] +
            ' = ' +
            data.raw[at];
          return;
        }
      }
      counter.textContent += ' · 未发现异常';
    } finally {
      await temp.dispose();
    }
  });
  const snapshot = async (id: PassId, token: number) => {
    const project = p.app.renderingSnapshot().snapshot;
    if (project.passes.some((v) => v.enabled && v.channels.some((c) => c.kind === 'camera' || c.kind === 'video')))
      throw Error('模拟和截断前检测不支持实时媒体');
    tempFormat(project, id);
    project.sound.enabled = false;
    project.preview.mode = 'canvas';
    const temp = new ShaderRuntime(productElement('canvas'), 'manual');
    const cancel = () => !view.root.open || owner !== session() || token !== serial;
    const size = device.field.value.match(/(\d+)×(\d+)/);
    try {
      temp.inspectFloat = true;
      await temp.initialize();
      temp.setVisible(false);
      temp.input.frozen = structuredClone(r.input.last);
      temp.setExportSize(
        size ? { width: +size[1]!, height: +size[2]! } : { width: r.status().width, height: r.status().height },
      );
      temp.commit(await temp.prepare(project));
      await temp.seek(Math.min(3600, r.status().time), 60, cancel);
      if (!cancel()) return await temp.readImage(id, true);
    } finally {
      await temp.dispose();
    }
  };
  const replay = () => {
    const id = pass.field.value,
      channel = channels.field.selectedIndex;
    return (
      !!device.field.selectedIndex ||
      ([5, 6, 7, 12].includes(channel) &&
        (id === 'image' || p.app.state.project.passes.find((v) => v.id === id)?.target?.format === 'rgba8unorm'))
    );
  };
  const colors=grading(()=>void update().catch(e=>view.error.textContent=String(e)));
  const update = async () => {
    if (owner !== session()) return;
    const token = ++serial,
      past = frames[frames.length - Number(history.field.value)],
      id = pass.field.value as PassId,
      pixels = past?.pixels ?? (replay() ? await snapshot(id, token) : await r.readImage(id, true));
    if (!pixels) return;
    if (!view.root.isConnected || token !== serial) return;
    if (!past && rec.field.checked) {
      const bytes = pixels.pixels.byteLength + (pixels.raw?.byteLength ?? 0);
      while (
        frames.length &&
        frames.reduce((n, v) => n + v.pixels.pixels.byteLength + (v.pixels.raw?.byteLength ?? 0), bytes) > 33554432
      )
        frames.shift();
      if (bytes <= 33554432) frames.push({ n: r.status().frame, pixels });
      if (frames.length > 24) frames.shift();
      history.field.max = String(frames.length);
      history.field.title = frames.length ? '' : '单帧超过 32 MiB';
    }
    history.row.dataset.frame = String(past?.n ?? r.status().frame);
    if (!past)
      for (const point of points) {
        const at = 4 * (Math.floor(point.y * pixels.height) * pixels.width + Math.floor(point.x * pixels.width));
        point.values.push(
          pixels.raw
            ? Array.from(pixels.raw.slice(at, at + 4))
            : Array.from(pixels.pixels.slice(at, at + 4), (v) => v / 255),
        );
        if (point.values.length > 100) point.values.shift();
      }
    chart();
    const display = new Uint8ClampedArray(pixels.pixels),
      channel = channels.field.selectedIndex;
    legend.textContent = replay() ? '独立浮点快照 · ' + pixels.width + '×' + pixels.height + ' · 点击刷新更新 ' : '';
    if ([5, 6, 7, 12].includes(channel)) {
      if (!pixels.raw) throw Error('当前帧缺少浮点数据');
      legend.textContent += highlight(
        pixels.raw,
        display,
        channel === 5 ? 3 : channel === 6 ? 4 : channel === 7 ? 8 : 0,
      );
    } else if (channel)
      for (let i = 0; i < display.length; i += 4) {
        if (channel >= 8) {
          const val = (j: number) => pixels.raw?.[i + j] ?? display[i + j]! / 255,
            x = val(0);
          const values =
            channel === 8
              ? [((i / 4) % pixels.width) / pixels.width, 1 - Math.floor(i / 4 / pixels.width) / pixels.height, 0]
              : channel === 9
                ? [0, 1, 2].map((j) => val(j) * 0.5 + 0.5)
                : channel === 10
                  ? [x, x, x]
                  : [Math.max(0, x) * 5, Math.exp(-Math.abs(x) * 200), Math.max(0, -x) * 5];
          display.set([...values.map((v) => v * 255), 255], i);
        } else {
          const n = display[i + channel - 1]!;
          display[i] = display[i + 1] = display[i + 2] = n;
          display[i + 3] = 255;
        }
      }
    image.width = pixels.width;
    image.height = pixels.height;
    delete image.dataset.expression;
    image.dataset.ready = 'true';
    if(!channel)colors.apply(display,pixels.raw);
    image.getContext('2d')!.putImageData(new ImageData(display, pixels.width, pixels.height), 0, 0);
    image.dispatchEvent(new Event('pixels-updated'));
    const refresh = () => {
      probes.textContent = points
        .map(({ x, y }, i) => '#' + (i + 1) + ' ' + JSON.stringify(inspectPixel(pixels, x!, y!)))
        .join('\n');
    };
    refresh();
    image.onclick = (event) => {
      const rect = image.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width,
        y = (event.clientY - rect.top) / rect.height;
      if (points.length === 6) points.shift();
      points.push({ x: Math.min(0.999999, Math.max(0, x)), y: Math.min(0.999999, Math.max(0, y)), values: [] });
      placePins();
      chart();
      refresh();
      info.textContent =
        samples() +
        '\n' +
        JSON.stringify(
          inspectPixel(pixels, (event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height),
          null,
          2,
        );
    };
  };
  device.field.onchange =
    channels.field.onchange =
    pass.field.onchange =
      () => {
        frames.length = 0;
        for (const point of points) point.values = [];
        history.field.max = history.field.value = '0';
        r.viewed = pass.field.value as PassId;
        void update().catch((e) => (view.error.textContent = String(e)));
      };
  r.profiler.enabled = true;
  graph.textContent = passDependencies(p.app.state.project)
    .map(
      (v) =>
        v.id +
        '\n' +
        v.channels
          .map(
            (c) =>
              `  iChannel${c.index} ← ${c.source}${c.timing ? ' · ' + L(c.timing === 'current' ? '当前帧' : '上一帧', c.timing + ' frame') : ''}`,
          )
          .join('\n'),
    )
    .join('\n\n');
  const tick = () => {
    if (!view.root.open || owner !== session() || r !== p.runtime() || document.hidden) return;
    if (!replay() && (points.length || rec.field.checked) && !+history.field.value && !reading && r.status().playing) {
      reading = true;
      void update()
        .catch((e) => (view.error.textContent = String(e)))
        .finally(() => (reading = false));
    }
    const g = plot.getContext('2d')!,
      total = r.profiler.timings.reduce((n, t) => n + t.milliseconds, 0);
    trend.push(total);
    if (trend.length > 100) trend.shift();
    const max = Math.max(16.67, ...trend);
    g.clearRect(0, 0, 500, 72);
    g.strokeStyle = '#6ee7d3';
    g.beginPath();
    trend.forEach((v, i) => g.lineTo(i * 5, 70 - (v / max) * 55));
    g.stroke();
    g.fillStyle = '#bbe1f0';
    g.fillText('Σ ' + total.toFixed(2) + ' ms  ·  peak ' + Math.max(...trend).toFixed(2) + ' ms', 8, 13);
    timing.textContent =
      (r.profiler.timings.length
        ? r.profiler.timings
            .map(
              (v) =>
                v.pass +
                ': ' +
                v.milliseconds.toFixed(3) +
                ' ms ' +
                (v.kind === 'gpu' ? 'GPU' : L('CPU 编码', 'CPU encoding')),
            )
            .join('\n')
        : L('计时采样中…', 'Sampling timings…')) +
      (r.profiler.supported
        ? ''
        : '\n' +
          L(
            '设备未启用 GPU 时间戳，仅显示 CPU 命令编码耗时。',
            'GPU timestamps are unavailable. Showing CPU command encoding time.',
          ));
  };
  const timer = setInterval(tick, 500);
  view.root.addEventListener(
    'close',
    () => {
      clearInterval(timer);
      release();
      r.profiler.enabled = false;
      r.viewed = 'image';
    },
    { once: true },
  );
  view.body.append(
    pass.row,
    channels.row,colors.panel,
    device.row,
    legend,
    action(L('刷新画面', 'Refresh pixels'), update),
    productElement(
      'p',
      L(
        '点击图像查看左下角坐标、UV 与颜色。浮点 Buffer 预览会限制到 0–1。',
        'Click to inspect bottom-left coordinates, UV and color. Float Buffer previews are clamped to 0–1.',
      ),
      'muted',
    ),
    surface,
    info,
    probes,
    probeChannel.row,
    traces,
    action('清空采样点', () => {
      points.length = 0;
      placePins();
      chart();
      probes.textContent = info.textContent = '';
    }),
    plot,
    freeze.row,
    rec.row,
    history.row,
    scan,
    counter,
    productElement('h3', L('Pass 耗时', 'Pass timings')),
    timing,
    productElement('h3', L('通道依赖', 'Channel dependencies')),
    graph,
  );
  const debug = await pixelLab(p, r, pass.field, image, view.body);
  graphPanel(p, r, view, pass.field,async(id,step)=>{
    if(owner!==session())return;
    p.app.dispatch({type:'preview.play',value:false});
    pass.field.value=id;r.viewed=id;frames.length=0;history.field.value=history.field.max='0';
    const fps=r.timelineFps;
    const frame=Math.max(0,Math.round(r.status().time*fps)+step);
    if(!await r.seek(frame/fps,fps,()=>owner!==session()||!view.root.open))return;
    await update();image.scrollIntoView({block:'nearest'});
  });
  tick();
  await update();
  if (view.root.open) debug?.click();
}
