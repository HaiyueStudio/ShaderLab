import { action, select, productDialog, productElement, type ProductPorts } from './toolDialog.js';
import { localizeText as L } from '../../shared/dist/views/i18n.js';
import { pixelLab } from './pixelLab.js';
import { graphPanel } from './passGraph.js';
import { inspectPixel, passDependencies } from '../../shared/dist/domain/inspection.js';
import type { PassId } from './model.js';
export async function inspection(p: ProductPorts) {
  const session = () => p.app.state.session;
  const r = p.runtime();
  if (!r) throw Error(L('请先运行作品', 'Run the project first'));
  const owner = session(),
    view = productDialog(L('画面与 Pass 调试', 'Pixels & passes'));
  view.root.id = 'inspection-dialog';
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
    ['RGBA', 'R', 'G', 'B', 'A', 'NaN / Inf', '< 0', '> 1', 'UV', 'Normal', 'Depth · R', 'SDF · R'],
    'RGBA',
  );
  const points: number[][] = [],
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

  const update = async () => {
    if (owner !== session()) return;
    const token = ++serial,
      pixels = await r.readImage(pass.field.value as PassId, true);
    if (!view.root.isConnected || token !== serial) return;
    const display = new Uint8ClampedArray(pixels.pixels),
      channel = channels.field.selectedIndex;
    if (channel)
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
        } else if (channel >= 5) {
          if (
            pixels.raw &&
            [0, 1, 2, 3].some((k) => {
              const x = pixels.raw![i + k]!;
              return channel === 5 ? !Number.isFinite(x) : channel === 6 ? x < 0 : x > 1;
            })
          )
            display.set([255, 0, 128, 255], i);
          else {
            display[i] = display[i]! / 4;
            display[i + 1] = display[i + 1]! / 4;
            display[i + 2] = display[i + 2]! / 4;
            display[i + 3] = 255;
          }
        } else {
          const n = display[i + channel - 1]!;
          display[i] = display[i + 1] = display[i + 2] = n;
          display[i + 3] = 255;
        }
      }
    image.width = pixels.width;
    image.height = pixels.height;
    image.dataset.ready = 'true';
    image.getContext('2d')!.putImageData(new ImageData(display, pixels.width, pixels.height), 0, 0);
    image.dispatchEvent(new Event('pixels-updated'));
    const refresh = () => {
      probes.textContent = points
        .map(([x, y], i) => '#' + (i + 1) + ' ' + JSON.stringify(inspectPixel(pixels, x!, y!)))
        .join('\n');
    };
    refresh();
    image.onclick = (event) => {
      const rect = image.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width,
        y = (event.clientY - rect.top) / rect.height;
      if (points.length === 6) points.shift();
      points.push([x, y]);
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
  channels.field.onchange = pass.field.onchange = () => {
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
    if (points.length && !reading && r.status().playing) {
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
      r.profiler.enabled = false;
      r.viewed = 'image';
    },
    { once: true },
  );
  view.body.append(
    pass.row,
    channels.row,
    action(L('刷新画面', 'Refresh pixels'), update),
    productElement(
      'p',
      L(
        '点击图像查看左下角坐标、UV 与颜色。浮点 Buffer 预览会限制到 0–1。',
        'Click to inspect bottom-left coordinates, UV and color. Float Buffer previews are clamped to 0–1.',
      ),
      'muted',
    ),
    image,
    info,
    probes,
    action('清空采样点', () => {
      points.length = 0;
      probes.textContent = info.textContent = '';
    }),
    plot,
    productElement('h3', L('Pass 耗时', 'Pass timings')),
    timing,
    productElement('h3', L('通道依赖', 'Channel dependencies')),
    graph,
  );
  await pixelLab(p, r, pass.field, image, view.body);
  graphPanel(p, r, view, pass.field);
  tick();
  await update();
}
