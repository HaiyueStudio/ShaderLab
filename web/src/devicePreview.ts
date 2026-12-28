import { ShaderRuntime } from './runtime.js';
import { action, input, productDialog, productElement as el, type ProductPorts } from './toolDialog.js';
import { validateProject } from './model.js';
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
async function send(route: string, token: string, body: BodyInit = '') {
  const response = await fetch('/lan/' + route, {
    method: 'POST',
    headers: { 'X-ShaderLab': '1', Authorization: 'Bearer ' + token },
    body,
    cache: 'no-store',
  });
  if (!response.ok) throw Error('连接已结束或未启动局域网服务');
  return response;
}
type Device = {
  id: string;
  fps: number;
  width: number;
  height: number;
  mouse: number[];
  gyro: [number, number, number];
  diff: number | null;
  local: boolean;
  active: boolean;
};
function frameCanvas() {
  const raw = el('canvas');
  return (out: Awaited<ReturnType<ShaderRuntime['readImage']>>) => {
    if (raw.width !== out.width || raw.height !== out.height) {
      raw.width = out.width;
      raw.height = out.height;
    }
    raw.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(out.pixels), out.width, out.height), 0, 0);
    return raw;
  };
}
export async function hostPreview(p: ProductPorts) {
  const r = p.runtime();
  if (!r) throw Error('请先运行作品');
  const { session } = p.app.state;
  const v = productDialog('局域网预览');
  v.body.append(
    el('p', '仅在可信局域网使用。二维码持有者可查看画面，允许交互后可传入触摸与运动。关闭面板即停止。'),
    el('code', 'npm run preview:lan'),
  );
  let token = '';
  try {
    const room = (await (await send('start', '')).json()) as {
      token: string;
      links: { url: string; qr: string }[];
      tls: boolean;
    };
    token = room.token;
    if (!room.links.length) throw Error('没有可用的局域网地址');
    const report = el('pre'),
      share = input('共享源码与资源 · 手机 WebGPU 对比（需 HTTPS）', '', 'checkbox'),
      control = input('接受手机输入', '', 'checkbox');
    share.field.disabled = !room.tls;
    const thumb = el('canvas'),
      draw = frameCanvas();
    for (const link of room.links) {
      const img = el('img');
      img.src = link.qr;
      img.width = 165;
      img.alt = '扫码预览';
      v.body.append(img, el('code', new URL(link.url).host));
    }
    v.body.append(
      control.row,
      share.row,
      report,
      action('收起并继续编辑', () => {
        const box = el('aside', '', 'parameter-card');
        box.style.cssText = 'position:fixed;bottom:8px;right:8px;z-index:1200;background:#112132;max-width:340px';
        box.append(
          report,
          action('停止局域网预览', () => {
            box.remove();
            v.root.close();
          }),
        );
        document.body.append(box);
        v.root.close();
        compact = box;
      }),
    );
    let compact: HTMLElement | undefined;
    const original = { sim: r.input.sim, spin: r.input.spin, mouse: r.input.mouse };
    let version = -1,
      hadControl = false;
    const connected = () => session === p.app.state.session && (compact?.isConnected ?? v.root.open);
    try {
      while (connected()) {
        if ((share.field.checked && version !== p.app.state.revision) || (!share.field.checked && version !== -1)) {
          const next = share.field.checked ? p.app.state.revision : -1;
          const project = p.app.snapshot();
          if (next !== -1 && project.passes.some((pass) => pass.channels.some((c) => c.kind === 'camera')))
            throw Error('相机工程仅支持画面传输');
          await send('project', token, next !== -1 ? JSON.stringify(project) : '');
          version = next;
        }
        const frame = draw(await r.readImage());
        if (!connected()) break;
        thumb.width = Math.min(720, frame.width);
        thumb.height = Math.round((frame.height * thumb.width) / frame.width);
        const g = thumb.getContext('2d')!;
        g.drawImage(frame, 0, 0, thumb.width, thumb.height);
        const data = await new Promise<Blob>((ok, no) =>
          thumb.toBlob((b) => (b ? ok(b) : no(Error('编码失败'))), 'image/jpeg', 0.86),
        );
        if (!connected()) break;
        const devices = (await (await send('push', token, data)).json()) as Device[];
        const status = r.status();
        report.textContent = [
          'PC ' + status.width + '×' + status.height + ' · ' + status.fps.toFixed(1) + ' FPS',
          ...devices.map(
            (d, i) =>
              '#' +
              (i + 1) +
              ' ' +
              d.width +
              '×' +
              d.height +
              ' · ' +
              Number(d.fps).toFixed(1) +
              (d.local ? ' GPU 采样 FPS' : ' 接收 FPS') +
              (Number.isFinite(d.diff) ? ' · 画面差 ' + Number(d.diff).toFixed(2) : ''),
          ),
        ].join('\n');
        const device = devices.find((d) => d.active);
        if (!connected()) break;
        if (
          control.field.checked &&
          device &&
          Array.isArray(device.mouse) &&
          device.mouse.length === 4 &&
          Array.isArray(device.gyro) &&
          device.gyro.length === 3 &&
          [...device.mouse, ...device.gyro].every((v) => Number.isFinite(v) && Math.abs(v) < 1000)
        ) {
          r.input.sim = true;
          r.input.mouse = device.mouse;
          r.input.spin = device.gyro;
          r.invalidateInput();
          hadControl = true;
        } else if (hadControl) {
          Object.assign(r.input, original);
          r.invalidateInput();
          hadControl = false;
        }
        await sleep(100);
      }
    } finally {
      compact?.remove();
      if (hadControl && p.runtime() === r && session === p.app.state.session) {
        Object.assign(r.input, original);
        r.invalidateInput();
      }
    }
  } catch (e) {
    v.error.textContent = String(e) + ' · 请从 npm run preview:lan 输出的 localhost 地址打开工作台。';
  } finally {
    if (token) await send('close', token).catch(() => {});
  }
}
export async function devicePreview(token: string) {
  const view = el('main'),
    canvas = el('canvas'),
    label = el('p', '正在连接…'),
    motion = el('button', '启用运动传感器'),
    status = el('small');
  document.body.replaceChildren(view);
  view.style.cssText = 'display:grid;justify-items:center;gap:10px;padding:12px;color:white;background:#091620';
  canvas.style.cssText = 'max-width:95vw;max-height:70vh;touch-action:none';
  view.append(canvas, label, motion, status);
  const data: Device = {
    id: Math.random().toString(36).slice(2),
    mouse: [0, 0, 0, 0],
    gyro: [0, 0, 0],
    fps: 0,
    width: 0,
    height: 0,
    diff: null,
    local: false,
    active: false,
  };
  function point(e: PointerEvent) {
    const b = canvas.getBoundingClientRect(),
      x = (e.clientX - b.left) / b.width,
      y = 1 - (e.clientY - b.top) / b.height;
    if (e.type === 'pointerdown') {
      canvas.setPointerCapture(e.pointerId);
      data.mouse = [x, y, Math.max(0.0001, x), y];
      data.active = true;
    } else {
      data.mouse[0] = x;
      data.mouse[1] = y;
      if (e.type !== 'pointermove') {
        data.mouse[2] = -Math.abs(data.mouse[2]!);
        data.mouse[3] = -Math.abs(data.mouse[3]!);
      }
    }
  }
  canvas.onpointerdown = canvas.onpointerup = canvas.onpointermove = canvas.onpointercancel = point;
  motion.onclick = async () => {
    try {
      const ctor = window.DeviceMotionEvent as typeof DeviceMotionEvent & { requestPermission?: () => Promise<string> };
      if (!isSecureContext || !ctor || (ctor.requestPermission && (await ctor.requestPermission()) !== 'granted'))
        throw Error('需要 HTTPS 与运动权限');
      window.addEventListener('devicemotion', (e) => {
        const v = e.rotationRate,
          k = Math.PI / 180;
        data.gyro = [(v?.beta ?? 0) * k, (v?.gamma ?? 0) * k, (v?.alpha ?? 0) * k];
        data.active = true;
      });
      motion.disabled = true;
    } catch (e) {
      status.textContent = String(e);
    }
  };
  let runtime: ShaderRuntime | undefined,
    rev = '',
    last = performance.now(),
    n = 0,
    localStart = last;
  const draw = frameCanvas(),
    probe = el('canvas');
  probe.width = probe.height = 32;
  const pixels = (image: CanvasImageSource) => {
    const g = probe.getContext('2d', { willReadFrequently: true })!;
    g.clearRect(0, 0, 32, 32);
    g.drawImage(image, 0, 0, 32, 32);
    return g.getImageData(0, 0, 32, 32).data;
  };
  try {
    while (view.isConnected) {
      const result = await send('poll', token, JSON.stringify(data));
      if (result.status === 204) {
        await sleep(200);
        continue;
      }
      const frame = await createImageBitmap(await result.blob());
      try {
        const id = result.headers.get('X-Project') ?? '0';
        if (id !== rev) {
          rev = id;
          if (runtime) await runtime.dispose();
          runtime = undefined;
          data.local = false;
          data.diff = null;
          if (id !== '0' && navigator.gpu) {
            try {
              const project = validateProject(await (await send('source', token)).json());
              project.sound.enabled = false;
              project.preview.mode = 'canvas';
              runtime = new ShaderRuntime(el('canvas'), 'manual');
              await runtime.initialize();
              runtime.setVisible(false);
              runtime.setExportSize({ width: frame.width, height: frame.height });
              runtime.commit(await runtime.prepare(project));
              data.local = true;
              localStart = performance.now();
            } catch (e) {
              await runtime?.dispose();
              runtime = undefined;
              status.textContent = '手机编译失败，已使用串流 ' + String(e);
            }
          }
        }
        let image: CanvasImageSource = frame;
        if (runtime) {
          runtime.input.sim = true;
          runtime.input.mouse = data.mouse;
          runtime.input.spin = data.gyro;
          runtime.renderComparison((performance.now() - localStart) / 1000, 0);
          const raw = draw(await runtime.readImage()),
            a = pixels(raw),
            b = pixels(frame);
          data.diff = a.reduce((sum, v, i) => sum + Math.abs(v - b[i]!), 0) / a.length;
          image = raw;
        }
        canvas.width = data.width = image.width as number;
        canvas.height = data.height = image.height as number;
        canvas.getContext('2d')!.drawImage(image, 0, 0);
        n++;
        const now = performance.now();
        if (now - last >= 1000) {
          data.fps = (n * 1000) / (now - last);
          last = now;
          n = 0;
        }
        label.textContent =
          (runtime ? 'WebGPU · 采样回读' : 'PC 串流') +
          ' ' +
          data.width +
          '×' +
          data.height +
          ' · ' +
          data.fps.toFixed(1) +
          ' FPS';
      } finally {
        frame.close();
      }
      await sleep(110);
    }
  } catch (e) {
    label.textContent = String(e);
  } finally {
    await runtime?.dispose();
  }
}
