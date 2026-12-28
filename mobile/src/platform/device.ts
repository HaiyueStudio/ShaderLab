import { Application, Http, Image, type TouchGestureEventData } from '@nativescript/core';
import { deviceLink, compareFrames } from '../delivery-plan';
import { startGyroscope } from '../gyroscope';
import { parseProject } from '../project';
import { NativeStudio } from '../studio';
import type { NativeShaderRuntime } from '../gpu-runtime';
import { previewSource, type StudioUI } from './studio-ui';
export function device(u: StudioUI) {
  u.label('在桌面端启动局域网预览，粘贴设备链接。连接后会向这台主机回传触控和帧率。仅连接你信任的设备。');
  const link = u.input('设备链接'),
    motion = u.toggle('回传陀螺仪'),
    compile = u.toggle('通过 HTTPS 接收并本机编译工程');
  const image = new Image();
  image.height = 260;
  image.stretch = 'aspectFit';
  u.add(image);
  const stats = u.label('');
  const state = {
    id: crypto.randomUUID(),
    fps: 0,
    width: 0,
    height: 0,
    active: false,
    mouse: [0, 0, 0, 0],
    gyro: [0, 0, 0] as readonly [number, number, number],
    diff: null as number | null,
    local: false,
  };
  let connected = false,
    gyro: ReturnType<typeof startGyroscope> | undefined;
  let touched = false;
  const syncMotion = () => {
    if (!connected || !motion.checked) {
      gyro?.stop();
      gyro = undefined;
      state.gyro = [0, 0, 0];
    } else if (!gyro) {
      try {
        gyro = startGyroscope();
      } catch (error) {
        motion.checked = false;
        stats.text = String(error);
      }
    }
    state.active = touched || !!gyro;
  };
  motion.on('checkedChange', syncMotion);
  const stop = () => {
    connected = false;
    touched = false;
    state.mouse = [0, 0, 0, 0];
    syncMotion();
    image.src = '';
  };
  Application.on(Application.suspendEvent, stop);
  u.leave(() => {
    stop();
    Application.off(Application.suspendEvent, stop);
  });
  image.on('touch', (raw) => {
    const e = raw as TouchGestureEventData,
      size = image.getActualSize();
    if (!state.width || !state.height) return;
    const scale = Math.min(size.width / state.width, size.height / state.height);
    const unit = (a: number, b: number, n: number) => Math.max(0, Math.min(1, 0.5 + (a - b * 0.5) / (n * scale)));
    const x = unit(e.getX(), size.width, state.width),
      y = 1 - unit(e.getY(), size.height, state.height);
    touched = state.active = true;
    if (e.action === 'down') state.mouse = [x, y, Math.max(0.0001, x), Math.max(0.0001, y)];
    else {
      state.mouse[0] = x;
      state.mouse[1] = y;
      if (e.action === 'up' || e.action === 'cancel') {
        state.mouse[2] = -Math.abs(state.mouse[2]!);
        state.mouse[3] = -Math.abs(state.mouse[3]!);
      }
    }
  });
  u.button('连接', async () => {
    const { origin, token } = deviceLink(link.text ?? '');
    const send = async (method: 'poll' | 'source') => {
      const response = await Http.request({
        url: origin + '/lan/' + method,
        method: 'POST',
        headers: {
          Origin: origin,
          Authorization: 'Bearer ' + token,
          'X-ShaderLab': '1',
          'Content-Type': 'application/json',
        },
        content: method === 'poll' ? JSON.stringify(state) : '',
        timeout: 5000,
        dontFollowRedirects: true,
      });
      if (response.statusCode !== 200 && response.statusCode !== 204) throw Error('连接失败 · ' + response.statusCode);
      return response;
    };
    let revision = '',
      last = Date.now(),
      warning = '';
    const local = compile.checked && origin.startsWith('https:');
    connected = true;
    const poll = async (r?: NativeShaderRuntime) => {
      while (connected) {
        state.gyro = motion.checked && gyro ? gyro.read() : [0, 0, 0];
        const res = await send('poll');
        if (!connected) return;
        const rev = String(Object.entries(res.headers).find(([k]) => k.toLowerCase() === 'x-project')?.[1] ?? '0');
        if (local && revision !== rev) {
          revision = rev;
          return;
        }
        if (res.statusCode === 200) {
          const frame = await res.content!.toImage();
          if (!connected) return;
          state.width = frame.width;
          state.height = frame.height;
          state.local = !!r;
          state.diff = null;
          if (r) {
            if (frame.width > 2048 || frame.height > 2048) throw Error('预览尺寸超限');
            r.setExportSize({ width: frame.width, height: frame.height });
            r.studio!.remote = { mouse: state.mouse, gyro: state.gyro };
            r.renderLiveFrame(Math.max(10, state.fps || 30));
            const pixels = await r.readImage(),
              other = await r.image('data:image/png;base64,' + frame.toBase64String('png'));
            if (!connected) return;
            state.diff = compareFrames(pixels.pixels, other.pixels).mean;
            image.imageSource = previewSource(r, pixels);
          } else image.imageSource = frame;
          const now = Date.now();
          state.fps = 1000 / Math.max(1, now - last);
          last = now;
          stats.text =
            (r ? '本机 · 平均差异 ' + state.diff?.toFixed(2) : '串流') +
            ' · ' +
            state.fps.toFixed(1) +
            ' FPS ' +
            warning;
        }
        await new Promise((ok) => setTimeout(ok, res.statusCode === 204 ? 200 : 50));
      }
    };
    try {
      syncMotion();
      while (connected) {
        if (local && revision && revision !== '0') {
          try {
            const doc = parseProject((await send('source')).content!.toString());
            if (!connected) return;
            doc.sound.enabled = false;
            doc.preview.mode = 'canvas';
            if (doc.passes.some((p) => p.channels.some((c) => c.kind === 'camera' || c.kind === 'video')))
              throw Error('不支持实时通道');
            await u.r.isolated(doc, async (r) => {
              r.studio = new NativeStudio(doc.id, () => {});
              await poll(r);
            });
            continue;
          } catch (e) {
            warning = '已回退到串流 ' + String(e);
          }
        }
        await poll();
      }
    } finally {
      stop();
      stats.text = '已断开';
    }
  });
  u.button('断开连接', stop, true);
}
