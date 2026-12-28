import { action, input, select, productElement as el, type ProductPorts, type productDialog } from './toolDialog.js';
import { localizeText as L } from '../../shared/dist/views/i18n.js';
import { BUFFER_CODE, codeTabs, PASS_LABELS, usesCurrentFrame, type PassId, type BufferId } from './model.js';
import type { ShaderRuntime } from './runtime.js';
import type { PassTiming } from '../../shared/dist/domain/inspection.js';
import type { BufferPreview } from './bufferPreviews.js';

import { adviceList, mapGraph, regression } from './diagnosticTools.js';
const baselines = new WeakMap<ShaderRuntime, Map<string, PassTiming[]>>();
export function graphPanel(
  p: ProductPorts,
  r: ShaderRuntime,
  view: ReturnType<typeof productDialog>,
  isolate: HTMLSelectElement,
  browse:(pass:PassId,step:number)=>unknown,
) {
  const owner = p.app.state.session;
  const active = () => view.root.open && owner === p.app.state.session;
  const graph = el('div', '', 'pass-graph'),
    history = el('canvas'),
    report = el('output'),
    summary = el('pre');
  history.width = 360;
  history.height = 60;
  history.className = 'studio-fps';
  const fps: number[] = [];
  const budget = select('目标 FPS', ['24', '30', '60', '120'], '60'),
    stats = el('pre'),
    advice = el('pre');
  const selected = new Set<BufferId>(),
    positions = new Map<PassId, [number, number]>();
  const zoom = input('节点缩放', '1', 'range');
  zoom.field.min = '.1';
  zoom.field.max = '1.8';
  zoom.field.step = '.01';
  zoom.field.value = '1';
  const viewport = el('div', '', 'node-viewport');
  viewport.append(graph);
  zoom.field.oninput = () => {
    graph.style.zoom = zoom.field.value;
    wires();
  };
  const reset = action('自动排列', () => {
    positions.clear();
    draw();
  });
  const duplicate = action('复制所选 Buffer 及连线', async () => {
    const all = p.app.state.project.passes,
      free = all.filter(
        (v) =>
          v.id !== 'image' &&
          !v.enabled &&
          !codeTabs(p.app.state.project).includes(v.id) &&
          v.code === BUFFER_CODE &&
          !v.target &&
          !v.channels.some((c) => c.kind !== 'none'),
      );
    if (!selected.size || free.length < selected.size) throw Error('请选择节点并保留足够的空 Buffer');
    const map = new Map([...selected].map((id, i) => [id, free[i]!.id as BufferId]));
    p.app.change((project) => {
      for (const [src, id] of map) {
        const from = structuredClone(project.passes.find((v) => v.id === src)!);
        from.id = id;
        for (const c of from.channels) if (c.kind === 'buffer') c.pass = map.get(c.pass) ?? c.pass;
        project.passes[project.passes.findIndex((v) => v.id === id)] = from;
      }
    });
    selected.clear();
    p.changed();
    await p.compile();
    draw();
  });
  const assess = () => adviceList(p, view.root, advice);
  const regressionPanel = regression(p, r);
  const minimap = mapGraph(viewport, graph, zoom.field);
  assess();
  const adaptive = input(L('自适应分辨率（调整时重置反馈）', 'Adaptive resolution (resets feedback)'), '', 'checkbox');
  adaptive.field.checked = r.adaptive;
  adaptive.field.onchange = () => (r.adaptive = adaptive.field.checked);
  const context = history.getContext('2d')!;
  const labels = new Map<PassId, HTMLElement>();
  const tick = () => {
    if (!active()) return;
    regressionPanel.refresh();
    fps.push(r.status().fps);
    if (fps.length > 90) fps.shift();
    context.clearRect(0, 0, 360, 60);
    context.beginPath();
    context.strokeStyle = '#4cebd7';
    context.lineWidth = 2;
    fps.forEach((v, i) => context.lineTo(i * 4, 59 - Math.min(58, v * 0.8)));
    context.stroke();
    summary.textContent =
      r.status().fps.toFixed(1) +
      ' FPS · ' +
      L('纹理估算 ', 'Textures ≈ ') +
      (r.textureBytes / 1048576).toFixed(1) +
      ' MiB';
    const q = r.profiler.distribution,
      resources = r.resources;
    const summaryText = q
      ? L('帧耗时 ', 'Frame time ') +
        'P50 / P95 / P99  ' +
        q.map((v) => v.toFixed(1)).join(' / ') +
        ' ms\n' +
        L('建议相对分辨率 ', 'Suggested resolution ') +
        Math.round(100 * Math.min(1, Math.sqrt(1000 / +budget.field.value / Math.max(1, q[1]!)))) +
        '%'
      : L('采样中，需 30 个帧间隔', 'Collecting 30 frame intervals');
    stats.textContent =
      summaryText +
      '\n' +
      resources
        .map(
          (v) =>
            v.label.replace('ShaderEditor.', '') +
            ' ' +
            v.width +
            '×' +
            v.height +
            ' ' +
            v.format +
            ' ' +
            (v.bytes / 1048576).toFixed(2) +
            ' MiB',
        )
        .join('\n');
    for (const [id, label] of labels) {
      if (!r.profiler.timings.some((t) => t.pass === id)) label.textContent = '';
      const targets = resources.filter((t) => t.label.startsWith('ShaderEditor.' + id + '.'));
      const first = targets[0];
      if (first)
        label.title =
          first.width +
          '×' +
          first.height +
          ' · ' +
          (targets.reduce((sum, t) => sum + t.bytes, 0) / 1048576).toFixed(2) +
          ' MiB';
    }
    const base = baselines.get(r)?.get(r.profileKey);
    const timings = r.profiler.timings,
      total = timings.reduce((n, t) => n + t.milliseconds, 0);
    for (const t of timings) {
      const label = labels.get(t.pass),
        before = base?.find((v) => v.pass === t.pass && v.kind === t.kind);
      if (label)
        label.textContent =
          t.milliseconds.toFixed(2) +
          ' ms · ' +
          Math.round((t.milliseconds / Math.max(total, 0.00001)) * 100) +
          '% · ' +
          label.title +
          (before ? ' · Δ ' + (t.milliseconds - before.milliseconds).toFixed(2) + ' ms' : '');
    }
  };
  const timer = setInterval(tick, 500);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('pass-wires');
  const wires = () => {
    minimap.draw();
    svg.replaceChildren();
    const origin = graph.getBoundingClientRect();
    for (const slot of graph.querySelectorAll<HTMLElement>('[data-from]')) {
      const src = graph.querySelector('[data-pass="' + slot.dataset.from + '"] .pass-thumb');
      if (!src) continue;
      const a = src.getBoundingClientRect(),
        b = slot.getBoundingClientRect();
      const x = a.left - origin.left,
        y = a.top + a.height / 2 - origin.top,
        u = b.left - origin.left,
        v = b.top + b.height / 2 - origin.top;
      const path = document.createElementNS(svg.namespaceURI!, 'path');
      const lane = 8 + Number(slot.dataset.channel) * 3;
      const across = Math.abs(x - u) > 30;
      const d = across
        ? 'M ' +
          (a.right - origin.left) +
          ' ' +
          y +
          ' C ' +
          (u - 12) +
          ' ' +
          y +
          ' ' +
          (u - 12) +
          ' ' +
          v +
          ' ' +
          u +
          ' ' +
          v
        : 'M ' + x + ' ' + y + ' C ' + (x - lane) + ' ' + y + ' ' + (u - lane) + ' ' + v + ' ' + u + ' ' + v;
      path.setAttribute('transform', 'scale(' + 1 / +zoom.field.value + ')');
      path.setAttribute('d', d);
      path.setAttribute('stroke', slot.dataset.frame === 'current' ? '#4cebd7' : '#ffb274');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke-width', '1.6');
      if (slot.dataset.frame !== 'current') path.setAttribute('stroke-dasharray', '3 3');
      svg.append(path);
    }
  };
  const observer = new ResizeObserver(wires);
  observer.observe(graph);
  const draw = () => {
    graph.replaceChildren();
    labels.clear();
    const previews: BufferPreview[] = [];
    for (const pass of p.app.state.project.passes.filter((v) => v.enabled)) {
      const card = el('section', '', 'pass-node'),
        id = pass.id,
        thumb = el('div', '', 'pass-thumb'),
        canvas = el('canvas');
      const title = action(PASS_LABELS[id], () => {
          view.root.close();
          p.selectPass?.(id);
        }),
        timing = el('small');
      card.dataset.pass = id;
      const handle = el('strong', '⠿ ' + PASS_LABELS[id], 'node-handle');
      let drag: number[] | undefined;
      const move = () => {
        const [x, y] = positions.get(id) ?? [0, 0];
        card.style.transform = 'translate(' + x + 'px,' + y + 'px)';
        wires();
      };
      handle.onpointerdown = (e) => {
        const [x, y] = positions.get(id) ?? [0, 0];
        drag = [e.clientX, e.clientY, x, y];
        handle.setPointerCapture(e.pointerId);
      };
      handle.onpointermove = (e) => {
        if (drag) {
          positions.set(id, [
            Math.max(-card.offsetLeft, drag[2]! + (e.clientX - drag[0]!) / +zoom.field.value),
            Math.max(-card.offsetTop, drag[3]! + (e.clientY - drag[1]!) / +zoom.field.value),
          ]);
          move();
        }
      };
      handle.onlostpointercapture = () => (drag = undefined);
      card.append(handle);
      if (positions.has(id)) move();
      labels.set(id, timing);
      thumb.append(canvas);
      thumb.title = L('点击单独查看，拖动至输入通道连线', 'Click to isolate or drag to an input');
      previews.push({ pass: id, canvas });
      thumb.onclick = () => {
        isolate.value = id;
        isolate.dispatchEvent(new Event('change'));
      };
      if (id !== 'image') {
        thumb.draggable = true;
        thumb.ondragstart = (e) => e.dataTransfer!.setData('application/x-shaderlab-buffer', id);
        const mute = input(L('暂时禁用', 'Bypass'), '', 'checkbox');
        mute.field.checked = r.muted.has(id);
        mute.field.onchange = () => {
          if (mute.field.checked) r.muted.add(id);
          else r.muted.delete(id);
          r.reset();
        };
        const pick = input('复制组', '', 'checkbox');
        pick.field.dataset.pick = '';
        pick.field.checked = selected.has(id);
        pick.field.onchange = () => {
          if (pick.field.checked) selected.add(id);
          else selected.delete(id);
        };
        const size = select(
          '尺寸',
          ['100%', '50%', '25%', '固定'],
          pass.target?.width ? '固定' : (pass.target?.scale ?? 1) * 100 + '%',
        );
        const fmt = select('格式', ['auto', 'rgba8unorm', 'rgba16float', 'rgba32float'], pass.target?.format ?? 'auto');
        const w = input('W', String(pass.target?.width ?? 256), 'number'),
          h = input('H', String(pass.target?.height ?? 256), 'number');
        const toggle = () => (w.row.hidden = h.row.hidden = size.field.value !== '固定');
        size.field.onchange = toggle;
        toggle();
        const settings = el('details');
        settings.append(
          el('summary', '渲染目标'),
          size.row,
          fmt.row,
          w.row,
          h.row,
          action('应用', async () => {
            p.app.change((project) => {
              const current = project.passes.find((v) => v.id === id)!;
              current.target =
                size.field.value === '固定'
                  ? { width: +w.field.value, height: +h.field.value }
                  : { scale: parseInt(size.field.value) / 100 };
              if (fmt.field.value !== 'auto')
                current.target.format = fmt.field.value as 'rgba8unorm' | 'rgba16float' | 'rgba32float';
            });
            p.changed();
            await p.compile();
            draw();
          }),
        );
        card.append(mute.row, pick.row, settings,action('前一帧',()=>browse(id,-1)),action('后一帧',()=>browse(id,1)));
      }
      card.append(title, thumb, timing);
      pass.channels.forEach((channel, index) => {
        const name =
          channel.kind === 'buffer'
            ? channel.pass
            : 'assetId' in channel
              ? channel.assetId
              : channel.kind === 'builtin'
                ? channel.texture
                : channel.kind;
        const slot = el('div', 'i' + index + ' ← ' + name, 'pass-slot');
        if (channel.kind === 'buffer') {
          slot.dataset.from = channel.pass;
          slot.dataset.channel = String(index);
          slot.dataset.frame = usesCurrentFrame(id, channel.pass) ? 'current' : 'previous';
        }
        slot.ondragover = (e) => {
          e.preventDefault();
          slot.classList.add('wire-target');
        };
        slot.ondragleave = () => slot.classList.remove('wire-target');
        slot.ondblclick = () => {
          if (!active() || channel.kind !== 'buffer') return;
          p.app.dispatch({ type: 'channel.set', pass: id, index, channel: { kind: 'none' } });
          p.changed();
          draw();
          void p.compile().catch((err) => (view.error.textContent = String(err)));
        };
        slot.ondrop = (e) => {
          e.preventDefault();
          const from = e.dataTransfer?.getData('application/x-shaderlab-buffer') as BufferId;
          if (!active() || !p.app.state.project.passes.some((v) => v.id === from && v.enabled)) return;
          p.app.dispatch({ type: 'channel.set', pass: id, index, channel: { kind: 'buffer', pass: from } });
          p.changed();
          draw();
          void p.compile().catch((err) => (view.error.textContent = String(err)));
        };
        card.append(slot);
      });
      graph.append(card);
    }
    graph.append(svg);
    assess();
    r.graphPreviews(previews);
    wires();
  };
  draw();
  tick();
  const compare = action(L('记录当前耗时基准', 'Capture timings'), () => {
    if (!r.profiler.timings.length) throw Error('请等待本次采样完成');
    const saved = baselines.get(r) ?? new Map<string, PassTiming[]>();
    const key = r.profileKey;
    saved.delete(key);
    saved.set(key, r.profiler.timings.slice());
    if (saved.size > 32) saved.delete(saved.keys().next().value!);
    baselines.set(r, saved);
    tick();
  });
  const benchmark = action(L('测试多种分辨率', 'Benchmark resolutions'), async () => {
    const { ShaderRuntime } = await import('./runtime.js'),
      canvas = el('canvas'),
      runner = new ShaderRuntime(canvas, 'manual');
    const project = p.app.snapshot();
    project.sound.enabled = false;
    project.preview.mode = 'canvas';
    if (project.passes.some((v) => v.enabled && v.channels.some((c) => c.kind === 'video' || c.kind === 'camera')))
      throw Error(L('请先移除实时输入', 'Remove live inputs first'));
    report.textContent = '';
    try {
      await runner.initialize();
      runner.setVisible(false);
      runner.commit(await runner.prepare(project));
      for (const width of [640, 1280, 1920]) {
        if (!active()) return;
        runner.setExportSize({ width, height: (width * 9) / 16 });
        runner.renderExportFrame(0, 60);
        await runner.engine.device.queue.onSubmittedWorkDone();
        const start = performance.now();
        for (let i = 1; i <= 12; i++) runner.renderExportFrame(i, 60);
        await runner.engine.device.queue.onSubmittedWorkDone();
        report.textContent +=
          width + '×' + (width * 9) / 16 + ' · ' + ((performance.now() - start) / 12).toFixed(2) + ' ms/frame\n';
      }
    } finally {
      await runner.dispose();
    }
  });
  const sampling = el('details');
  sampling.append(el('summary', L('通道采样 · Web', 'Channel sampling · Web')));
  const channel = select('Channel', ['0', '1', '2', '3'], '0'),
    filter = select('Filter', ['linear', 'nearest'], 'linear'),
    wrap = select('Wrap', ['repeat', 'mirror-repeat', 'clamp-to-edge'], 'repeat'),
    lod = input('Min LOD', '0', 'number');
  lod.field.min = '0';
  lod.field.max = '12';
  const read = () => {
    const s = p.app.state.project.passes.find((v) => v.id === isolate.value)?.sampling?.[+channel.field.value];
    filter.field.value = s?.filter ?? 'linear';
    wrap.field.value = s?.wrap ?? 'repeat';
    lod.field.value = String(s?.lod ?? 0);
  };
  channel.field.onchange = read;
  isolate.addEventListener('change', read);
  read();
  sampling.append(
    channel.row,
    filter.row,
    wrap.row,
    lod.row,
    action(L('应用采样', 'Apply sampling'), async () => {
      if (!active()) return;
      p.app.change((project) => {
        const pass = project.passes.find((v) => v.id === isolate.value)!;
        pass.sampling ??= [null, null, null, null];
        const f = filter.field.value as 'linear' | 'nearest',
          w = wrap.field.value as GPUAddressMode,
          n = +lod.field.value;
        pass.sampling[+channel.field.value] =
          f === 'linear' && w === 'repeat' && !n ? null : { filter: f, wrap: w, lod: n };
      });
      p.changed();
      await p.compile();
    }),
  );
  view.body.append(
    summary,
    history,
    adaptive.row,
    compare,
    regressionPanel.host,
    benchmark,
    report,
    sampling,
    el(
      'p',
      L(
        '拖动 Buffer 缩略图至输入槽。青色为当前帧，橙色为上一帧。点击标题编辑。',
        'Drag Buffer thumbnails to inputs. Cyan = current, orange = previous. Click a title to edit.',
      ),
      'muted',
    ),
    budget.row,
    stats,
    advice,
    zoom.row,
    reset,
    duplicate,
    minimap.fit,
    minimap.mini,
    viewport,
  );
  view.root.addEventListener(
    'close',
    () => {
      observer.disconnect();
      clearInterval(timer);
      r.graphPreviews([]);
      if (r.muted.size) {
        r.muted.clear();
        r.reset();
      }
    },
    { once: true },
  );
}
