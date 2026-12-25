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
  const channels = select(L('颜色通道', 'Channels'), ['RGBA', 'R', 'G', 'B', 'A', 'NaN / Inf', '< 0', '> 1'], 'RGBA');
  let serial = 0;
  const update = async () => {
    if (owner !== session()) return;
    const token = ++serial,
      pixels = await r.readImage(pass.field.value as PassId, true);
    if (!view.root.isConnected || token !== serial) return;
    const display = new Uint8ClampedArray(pixels.pixels),
      channel = channels.field.selectedIndex;
    if (channel)
      for (let i = 0; i < display.length; i += 4) {
        if (channel >= 5) {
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
    image.onclick = (event) => {
      const rect = image.getBoundingClientRect();
      info.textContent = JSON.stringify(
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
    productElement('h3', L('Pass 耗时', 'Pass timings')),
    timing,
    productElement('h3', L('通道依赖', 'Channel dependencies')),
    graph,
  );
  pixelLab(p, r, pass.field, image, view.body);
  graphPanel(p, r, view, pass.field);
  tick();
  await update();
}
