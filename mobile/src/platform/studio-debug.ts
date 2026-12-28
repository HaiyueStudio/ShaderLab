import { ApplicationSettings, Image, TextView } from '@nativescript/core';
import { hasFeedback } from '../../../web/src/exportPlan.js';
import { stepFrame, magnify, shaderCost } from '../inspection';
import { linkModules, type Module } from '../../../web/src/moduleLinker.js';
import { urls } from '../../../web/src/projectAnalysis.js';
import { languageOf } from '../../../shared/dist/domain/sourceLanguage.js';
import { inspectPixel } from '../../../shared/dist/domain/inspection.js';
import { NativeStudio } from '../studio';
import { number, previewSource, type StudioUI, type Pixels } from './studio-ui';
import { injectWatch, grading, mip } from '../inspection';
import { plot } from './timeline';
export function modules(u: StudioUI) {
  const key = 'shaderlab.modules.v1',
    items = JSON.parse(ApplicationSettings.getString(key, '[]')) as Module[];
  const name = u.input('模块名', 'Helper'),
    deps = u.input('依赖 · 逗号分隔');
  const code = new TextView();
  code.height = 170;
  code.text = u.p.selection();
  code.autocorrect = false;
  u.add(code);
  function save(list: Module[]) {
    linkModules(
      '',
      list,
      list.map((m) => m.name),
    );
    ApplicationSettings.setString(key, JSON.stringify(list));
    u.show(modules);
  }
  u.button('保存模块', () => {
    const label = name.text?.trim();
    if (!label || !/^\w+$/.test(label) || !code.text?.trim() || code.text.includes('@shaderlab-module'))
      throw Error('请填写英文模块名和 WGSL 片段');
    save([
      ...items.filter((m) => m.name !== label),
      {
        name: label,
        code: code.text,
        deps: (deps.text ?? '')
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean),
      },
    ]);
  });
  const insert = (names: string[]) =>
    u.change((d) => {
      if (languageOf(d, 'common') !== 'wgsl') throw Error('请将 Common 切换为 WGSL');
      d.common = linkModules(d.common, items, names);
      d.tabs = [...new Set([...(d.tabs ?? []), 'common' as const])];
    });
  u.button('更新 Common 已引用模块', () => insert([]));
  for (const m of items) {
    u.label(m.name + ' → ' + m.deps.join(', '), 'section');
    u.button('编辑 ' + m.name, () => {
      name.text = m.name;
      deps.text = m.deps.join(',');
      code.text = m.code;
    });
    u.button('插入含依赖的代码', () => insert([m.name]));
    u.button('移除 ' + m.name, () => save(items.filter((i) => i !== m)));
  }
}
function view(u: StudioUI) {
  const image = new Image();
  image.height = 220;
  image.stretch = 'aspectFit';
  u.add(image);
  const lens = new Image();
  lens.height = 135;
  lens.stretch = 'aspectFit';
  u.add(lens);
  u.label('轻点画面取样，放大周围 9 × 9 像素。浮点无效值标为洋红。');
  const info = u.label(''),
    x = u.input('U', 0.5),
    y = u.input('V', 0.5);
  const space = u.select('输出空间', ['Linear', 'sRGB'], 'Linear'),
    ev = u.input('曝光 EV', 0),
    gamma = u.input('Gamma', 1),
    tone = u.select('色调映射', ['无', 'Reinhard', 'ACES'], '无'),
    channel = u.select('通道', ['RGBA', 'R', 'G', 'B', 'A'], 'RGBA');
  const xy = () => [number(x, 0, 1), number(y, 0, 1)] as const;
  let current: Pixels | undefined;
  const draw = (data: Pixels) => {
    current = data;
    const point = inspectPixel(data, ...xy());
    lens.imageSource = previewSource(u.r, magnify(data, point.x, data.height - 1 - point.y));
    info.text = data.width + ' × ' + data.height + ' · ' + JSON.stringify(point);
    image.imageSource = previewSource(
      u.r,
      grading(data, space(), number(ev, -16, 16), number(gamma, 0.1, 5), tone(), channel()),
    );
  };
  image.on('tap', (raw) => {
    if (!current || u.closed) return;
    const e = raw as import('@nativescript/core').TapGestureEventData;
    const bounds = image.getActualSize(),
      scale = Math.min(bounds.width / current.width, bounds.height / current.height);
    if (!(scale > 0)) return;
    const a = (e.getX() - bounds.width / 2) / (current.width * scale) + 0.5,
      b = (e.getY() - bounds.height / 2) / (current.height * scale) + 0.5;
    if (a < 0 || b < 0 || a > 1 || b > 1) return;
    x.text = a.toFixed(6);
    y.text = b.toFixed(6);
    try {
      draw(current);
    } catch (e) {
      u.note(String(e));
    }
  });
  u.button('刷新取样和显示', () => {
    if (current) draw(current);
  });
  return { draw, xy };
}
export function debuggerPanel(u: StudioUI) {
  const r = u.r,
    s = u.s,
    ids = u.app.state.project.passes.filter((p) => p.enabled).map((p) => p.id);
  const pass = u.select('输出', ids, 'image'),
    preview = view(u),
    fps = u.input('步进 FPS', 30);
  const render = async () => preview.draw(await r.readImage(pass()));
  u.button('读取当前帧', render);
  u.button('比较两个 Pass · 左右分隔', async () => {
    const a = await r.readImage(pass()),
      b = await r.readImage('image');
    if (a.width !== b.width || a.height !== b.height) throw Error('请选择与 Image 相同分辨率的 Pass');
    const pixels = b.pixels.slice();
    for (let j = 0; j < a.height; j++) {
      const pos = j * a.width * 4;
      pixels.set(a.pixels.subarray(pos, pos + 4 * Math.floor(a.width / 2)), pos);
    }
    preview.draw({ width: a.width, height: a.height, pixels });
    u.note('左侧 ' + pass() + ' · 右侧 Image');
  });
  u.button('分析各 Pass 的源码与 CPU 编码耗时', async () => {
    const enabled = r.profiler.enabled;
    r.profiler.enabled = true;
    try {
      await new Promise((done) => setTimeout(done, 400));
      u.assert();
      u.label('静态统计不展开循环。运行预览时采集 CPU 耗时。');
      for (const p of u.app.state.project.passes.filter((p) => p.enabled)) {
        const time = r.profiler.timings.find((t) => t.pass === p.id);
        u.label(p.id + ' · ' + shaderCost(p.code) + (time ? ' · ' + time.milliseconds.toFixed(3) + ' ms' : ''));
      }
    } finally {
      r.profiler.enabled = enabled;
    }
  });
  const step = async (delta: number) => {
    const rate = number(fps, 10, 120),
      status = r.status(),
      target = stepFrame(status.time, rate, delta);
    const replay =
      hasFeedback(u.app.state.project.passes) &&
      !(delta > 0 && status.frame === target && Math.abs(status.time * rate - target + 1) < 1e-6);
    if (replay && target > 900) throw Error('反馈重算最多支持 900 帧，请先定位时间轴');
    u.app.dispatch({ type: 'preview.play', value: false });
    if (!replay) r.renderExportFrame(target, rate);
    else
      for (let i = 0; i <= target; i++) {
        r.renderExportFrame(i, rate);
        if (i % 12 === 11) {
          await new Promise((ok) => setTimeout(ok, 0));
          u.assert();
        }
      }
    await render();
    u.note('帧 ' + (r.status().frame - 1) + ' · ' + r.status().time.toFixed(4) + ' s');
  };
  u.button('上一帧', () => step(-1));
  u.button('下一帧', () => step(1));
  u.button('冻结 / 释放当前输入', () => {
    s.frozen = s.frozen ? undefined : s.last;
    u.note(s.frozen ? '已冻结' : '实时输入');
  });
  const line = u.input('插入行 · 留空表示最后一个 return 前');
  const expressions = u.input('WGSL 标量表达式 · 分号分隔', 'iTime; iGesture.x');
  const values = u.label('');
  let live = false,
    closed = false;
  u.leave(() => {
    closed = true;
    live = false;
  });
  const watch = async (continuous: boolean) => {
    const list = (expressions.text ?? '')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    const project = u.app.snapshot(),
      id = pass(),
      target = project.passes.find((p) => p.id === id)!;
    if (languageOf(project, id) !== 'wgsl') throw Error('表达式监视支持 WGSL');
    if (project.passes.some((p) => p.enabled && p.channels.some((c) => c.kind === 'video' || c.kind === 'camera')))
      throw Error('请先断开实时媒体输入');
    project.sound.enabled = false;
    target.code = injectWatch(target.code, line.text ? number(line, 1) : 0, list);
    live = continuous;
    const history: number[] = [];
    try {
      await r.isolated(
        project,
        async (temp) => {
          const studio = (temp.studio = new NativeStudio(project.id, () => {}));
          temp.setExportSize(r.status());
          do {
            if (closed || u.app.disposed) break;
            studio.frozen = s.frozen ?? s.last;
            temp.seek(r.status().time);
            const out = await temp.readImage(id);
            if (closed) break;
            const [x, y] = preview.xy(),
              at =
                4 *
                (Math.min(out.height - 1, Math.floor(y * out.height)) * out.width +
                  Math.min(out.width - 1, Math.floor(x * out.width)));
            if (!out.raw) throw Error('无法读取浮点监视数据，请检查通道格式');
            const data = out.raw.slice(at, at + list.length);
            values.text = list.map((name, i) => name + ' = ' + data[i]!.toPrecision(6)).join('\n');
            if (Number.isFinite(data[0])) history.push(data[0]!);
            if (history.length > 160) history.shift();
            if (!live) preview.draw(out);
            else await new Promise((ok) => setTimeout(ok, 200));
          } while (live);
        },
        id,
      );
    } finally {
      live = false;
      if (!closed && history.length > 1) plot(u, history);
    }
  };
  u.button('监视一次并显示表达式', () => watch(false));
  u.button('连续采样', () => watch(true));
  u.button('停止并绘制第一路曲线', () => (live = false), true);
}
export function texturePanel(u: StudioUI) {
  const preview = view(u),
    level = u.input('模拟 Mip 层级', 0),
    mode = u.select('显示', ['原图', 'UV 网格', '法线长度误差'], '原图');
  for (const asset of u.app.state.project.assets) {
    if (asset.kind === 'video') continue;
    for (const [i, url] of urls(asset).entries())
      u.button(
        asset.name + (asset.kind === 'cubemap' ? ' · ' + ['+X', '−X', '+Y', '−Y', '+Z', '−Z'][i] : ''),
        async () => {
          const data = mip(await u.r.image(url), Math.floor(number(level, 0, 12)));
          const { width, height, pixels } = data;
          if (mode() !== '原图')
            for (let y = 0; y < height; y++)
              for (let x = 0; x < width; x++) {
                const offset = (y * width + x) * 4;
                if (mode() === '法线长度误差') {
                  const length = Math.hypot(
                    pixels[offset]! / 127.5 - 1,
                    pixels[offset + 1]! / 127.5 - 1,
                    pixels[offset + 2]! / 127.5 - 1,
                  );
                  pixels.set([Math.min(255, Math.abs(length - 1) * 1024), 0, 0, 255], offset);
                } else if ((x * 8) % width < 8 || (y * 8) % height < 8) pixels.set([0, 250, 230, 255], offset);
              }
          preview.draw(data);
        },
      );
  }
}
