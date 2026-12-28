import { clip as makeClip, presets as builtins } from './keyOperations.js';
import { dock } from './controlWidgets.js';
import { curveBoard } from './curveBoard.js';
import { trackEditor } from './tracks.js';
import { action, input, select, productDialog, productElement as el, type ProductPorts } from './toolDialog.js';
import { localizeText as L } from '../../shared/dist/views/i18n.js';
import { renderingParameters } from '../../shared/dist/domain/automation.js';
import type { ShaderParameter } from '../../shared/dist/domain/parameters.js';

export function parameterControls(host: HTMLElement, ports: ProductPorts, apply: (values: ShaderParameter[]) => void) {
  const current = () => [...(ports.app.state.project.parameters ?? [])];
  const random = (p: ShaderParameter) =>
    p.kind === 'color'
      ? '#' +
        Math.floor(Math.random() * 16777216)
          .toString(16)
          .padStart(6, '0')
      : p.kind === 'bool'
        ? Math.random() > 0.5
        : Math.min(
            p.max!,
            p.min! + Math.floor(Math.random() * (1 + Math.floor((p.max! - p.min!) / p.step!))) * p.step!,
          );
  const row = el('div', '', 'product-row');
  row.append(
    action(L('读取注释', 'Read annotations'), () => {
      const project = ports.app.state.project;
      apply(renderingParameters(project));
    }),
    action(L('随机化', 'Randomize'), () => apply(current().map((p) => ({ ...p, value: random(p) })))),
  );
  const gyro = ports.runtime()?.gyro;
  row.append(el('code', 'iGyro.xyz · rad/s'));
  if (gyro?.needsPermission) {
    const enable = action(L('启用陀螺仪', 'Enable gyroscope'), async () => {
      if (await gyro.requestPermission()) enable.remove();
      else throw Error(L('未获得运动权限，iGyro 保持为零。', 'Motion access denied. iGyro remains zero.'));
    });
    row.append(enable);
  }
  const example = el('code', '// @slider Speed 0 5 1\n// @color Tint #00ccff\n// @toggle Glow true');
  const tips = el('details');
  tips.append(el('summary', L('参数注释示例', 'Parameter annotations')), example);
  host.append(row, tips);
  let drag = -1;
  const groups = new Map<string, HTMLElement>();
  return (card: HTMLElement, p: ShaderParameter) => {
    const change = (patch: Partial<ShaderParameter>) =>
      apply(current().map((v) => (v.slot === p.slot ? { ...v, ...patch } : v)));
    const group = input(L('分组', 'Group'), p.group ?? '');
    group.field.maxLength = 60;
    group.field.onchange = () => change({ group: group.field.value.trim() });
    const grip = el('code', 'iParams[' + p.slot + ']' + (p.kind === 'color' ? '.rgb' : '.x'));
    grip.title = L('拖动排序', 'Drag to reorder');
    grip.draggable = true;
    grip.style.cursor = 'grab';
    grip.ondragstart = (e) => {
      drag = p.slot;
      e.dataTransfer!.setData('text/plain', String(p.slot));
    };
    grip.ondragend = () => (drag = -1);
    card.ondragover = (e) => e.preventDefault();
    card.ondrop = (e) => {
      e.preventDefault();
      const list = current(),
        from = list.findIndex((v) => v.slot === drag),
        to = list.findIndex((v) => v.slot === p.slot);
      if (from === -1 || to === -1 || from === to) return;
      const [moved] = list.splice(from, 1);
      list.splice(to, 0, { ...moved!, group: p.group ?? '' });
      apply(list);
    };
    card.querySelector('code')?.replaceWith(grip);
    card.querySelector<HTMLInputElement>('[data-slot]')!.ondblclick = () => change({ value: p.initial });
    card.append(group.row);
    let parent = host;
    if (p.group) {
      if (!groups.has(p.group)) {
        const d = el('details');
        const k = 'shaderlab.group.' + ports.app.state.project.id + '.' + p.group;
        d.open = true;
        try {
          d.open = localStorage.getItem(k) !== 'closed';
        } catch {}
        d.ontoggle = () => {
          if (d.isConnected)
            try {
              localStorage.setItem(k, d.open ? 'open' : 'closed');
            } catch {}
        };
        d.append(el('summary', p.group));
        groups.set(p.group, d);
        host.append(d);
      }
      parent = groups.get(p.group)!;
    }
    parent.append(card);
  };
}

export function timelineEnd(time: number) {
  return Math.min(3600, Math.max(10, Math.ceil(time)));
}

export function timeline(p: ProductPorts) {
  p.flush();
  const r = p.runtime();
  if (!r?.status().ready) throw Error(L('请先运行作品', 'Run first'));
  const owner = p.app.state.session,
    view = productDialog(L('时间轴与关键帧', 'Timeline & keys'));
  view.root.id = 'timeline-dialog';
  dock(view.root, p);
  const speed = select(L('速度', 'Speed'), ['0.25', '0.5', '1', '2'], String(r.speed)),
    loop = input(L('区间循环', 'Loop'), '', 'checkbox');
  const start = input(L('起点', 'In'), String(r.loop?.start ?? 0), 'number'),
    end = input(L('终点', 'Out'), String(r.loop?.end ?? timelineEnd(r.status().time)), 'number');
  loop.field.checked = !!r.loop;
  const storage = 'shaderlab:timeline:' + p.app.state.project.id;
  const fps = select('FPS', ['24', '25', '30', '60', '120'], '60');
  try {
    const pref = JSON.parse(localStorage.getItem(storage) ?? 'null');
    if (pref && pref.a >= 0 && pref.a < pref.b && pref.b <= 3600 && [24, 25, 30, 60, 120].includes(pref.fps)) {
      start.field.value = String(pref.a);
      end.field.value = String(pref.b);
      fps.field.value = String(pref.fps);
      loop.field.checked = !!pref.loop;
    }
  } catch {}
  const rate = () => +fps.field.value;
  const time = input(L('秒', 'Seconds'), '0', 'number'),
    frame = input(L('帧', 'Frame'), '0', 'number'),
    slider = input(L('时间轴', 'Timeline'), '0', 'range');
  const valid = () => view.root.open && owner === p.app.state.session;
  const jump = async (t: number) => {
    if (!valid()) return;
    if (t < 0 || t > 3600 || !Number.isFinite(t)) throw Error('0–3600 s');
    p.app.dispatch({ type: 'preview.play', value: false });
    await r.seek(t, rate(), () => !valid());
    sync();
  };
  const bind = (field: HTMLInputElement, fn: () => unknown) =>
    (field.onchange = () => {
      view.error.textContent = '';
      void Promise.resolve()
        .then(fn)
        .catch((e) => (view.error.textContent = String(e)));
    });
  const sync = () => {
    const t = r.status().time;
    board.paint(t);
    for (const [field, n] of [
      [time.field, t.toFixed(3)],
      [frame.field, String(Math.round(t * rate()))],
      [slider.field, String(t)],
    ] as const)
      if (document.activeElement !== field) field.value = n;
  };
  const range = () => {
    const a = +start.field.value,
      b = +end.field.value;
    if (!(a >= 0 && a < b && b <= 3600)) throw Error('0 ≤ In < Out ≤ 3600');
    try {
      localStorage.setItem(storage, JSON.stringify({ a, b, fps: rate(), loop: loop.field.checked }));
    } catch {}
    r.timelineFps = rate();
    time.field.step = slider.field.step = String(1 / rate());
    slider.field.min = String(a);
    slider.field.max = String(b);
    r.loop = loop.field.checked ? { start: a, end: b } : undefined;
  };
  range();
  fps.field.onchange = () => {
    range();
    sync();
  };
  for (const field of [loop.field, start.field, end.field]) bind(field, range);
  speed.field.onchange = () => {
    r.speed = +speed.field.value;
  };
  bind(time.field, () => jump(+time.field.value));
  bind(frame.field, () => jump(+frame.field.value / rate()));
  bind(slider.field, () => {
    clearTimeout(scrub);
    return jump(+slider.field.value);
  });
  let scrub: ReturnType<typeof setTimeout> | undefined;
  slider.field.oninput = () => {
    clearTimeout(scrub);
    scrub = setTimeout(() => void jump(+slider.field.value).catch((e) => (view.error.textContent = String(e))), 90);
    time.field.value = Number(slider.field.value).toFixed(3);
    frame.field.value = String(Math.round(+slider.field.value * rate()));
  };
  const controls = el('div', '', 'product-row');
  controls.append(
    action(L('播放 / 暂停', 'Play / Pause'), () =>
      p.app.dispatch({ type: 'preview.play', value: !r.status().playing }),
    ),
    speed.row,
    fps.row,
  );
  view.body.append(
    controls,
    action('上一帧', () => jump(Math.max(0, (Math.round(r.status().time * rate()) - 1) / rate()))),
    action('下一帧', () => jump((Math.round(r.status().time * rate()) + 1) / rate())),
    action('冻结 / 释放输入', () => {
      const s = r.input;
      if (!s.last) throw Error('请先运行');
      s.frozen = s.frozen ? undefined : structuredClone(s.last);
      r.invalidateInput();
      view.error.textContent = s.frozen ? '输入已冻结' : '输入已释放';
    }),
    slider.row,
    time.row,
    frame.row,
    start.row,
    end.row,
    loop.row,
    el(
      'p',
      L(
        '按所选 FPS 定位，变速时静音，反馈从最近的有效快照或第 0 帧重放。关键帧覆盖对应槽位的静态值。',
        'Seek at selected FPS. Speed changes mute audio. Feedback uses a valid checkpoint or frame 0. Keys override the slot value.',
      ),
      'muted',
    ),
  );
  const locked = new Set<number>(),
    hidden = new Set<number>();
  const visible = (v: ShaderParameter) => !hidden.has(v.slot) && (r.soloSlot === undefined || v.slot === r.soloSlot);
  const board = curveBoard(
    view.body,
    () => p.app.state.project.parameters ?? [],
    end.field,
    jump,
    async (next) => {
      if (!valid()) return;
      const t = r.status().time;
      p.app.change((project) => {
        project.parameters = next;
      });
      p.changed();
      draw();
      await p.compile();
      await jump(t);
    },
    rate,
    storage + ':markers',
    p.app.state.project.markers,
    (markers) => {
      if (valid()) {
        p.app.change((doc) => {
          doc.markers = markers;
        });
        p.changed();
      }
    },
    (v) => !locked.has(v.slot),
    visible,
  );
  const addTrack = trackEditor(rate);
  const clip = input('动画片段名', 'Motion'),
    clipKey = 'shaderlab:clips:v1';
  const clips = () => JSON.parse(localStorage.getItem(clipKey) ?? '{}') as Record<string, ShaderParameter[]>;
  const choices = select('本机片段', Object.keys(clips()), '');
  view.body.append(
    clip.row,
    action('保存动画片段', () => {
      const name = clip.field.value.trim().slice(0, 40);
      if (!name) throw Error('请命名');
      const saved = clips();
      if (Object.hasOwn(saved, name) && !confirm('覆盖同名片段？')) return;
      localStorage.setItem(clipKey, JSON.stringify({ ...saved, [name]: p.app.state.project.parameters ?? [] }));
      if (!Object.hasOwn(saved, name)) choices.field.add(new Option(name, name));
      choices.field.value = name;
    }),
    choices.row,
    action('应用到同槽位同类型轨道', async () => {
      const saved = clips()[choices.field.value];
      if (!Array.isArray(saved)) return;
      p.app.change((project) => {
        for (const param of project.parameters ?? []) {
          if (locked.has(param.slot)) continue;
          const src = saved.find((s) => s.kind === param.kind && s.slot === param.slot);
          if (src?.keys?.length) {
            param.keys = src.keys;
            if (src.repeat) param.repeat = src.repeat;
            else delete param.repeat;
          }
        }
      });
      p.changed();
      draw();
      await p.compile();
    }),
  );
  const keys = el('div');
  view.body.append(keys);
  const draw = () => {
    keys.replaceChildren(el('h3', L('参数关键帧', 'Parameter keys')));
    const params = p.app.state.project.parameters ?? [];
    if (!params.length) keys.append(el('p', L('先在参数面板添加参数。', 'Add a parameter first.')));
    for (const param of [...params].sort((a, b) => (a.group ?? '').localeCompare(b.group ?? ''))) {
      const header = el('div', '', 'product-row');
      const slot = param.slot;
      const toggle = (set: Set<number>) => {
        if (!set.delete(slot)) set.add(slot);
        board.clear();
        draw();
      };
      header.append(
        el('strong', (param.group ? param.group + ' / ' : '') + param.name),
        action(locked.has(slot) ? '解锁' : '锁定', () => toggle(locked)),
        action(hidden.has(slot) ? '显示' : '隐藏', () => toggle(hidden)),
        action(r.soloSlot === slot ? '取消独奏' : '独奏', async () => {
          r.soloSlot = r.soloSlot === slot ? undefined : slot;
          hidden.delete(slot);
          board.clear();
          draw();
          await p.compile();
        }),
      );
      keys.append(header);
      if (!visible(param) || locked.has(slot)) continue;
      const card = el('section', '', 'parameter-card'),
        field = input(
          param.name,
          String(param.value),
          param.kind === 'color' ? 'color' : param.kind === 'bool' ? 'checkbox' : 'number',
        );
      field.field.checked = param.value === true;
      const write = async (list: NonNullable<ShaderParameter['keys']>) => {
        if (!valid()) return;
        const at = r.status().time;
        p.app.change((project) => {
          project.parameters!.find((x) => x.slot === param.slot)!.keys = list;
        });
        p.changed();
        draw();
        await p.compile();
        if (valid()) await jump(Math.min(3600, at));
      };
      card.append(
        field.row,
        action(L('在当前时间写入', 'Set key here'), () => {
          const t = +time.field.value,
            value =
              param.kind === 'bool'
                ? field.field.checked
                : param.kind === 'float'
                  ? +field.field.value
                  : field.field.value;
          return write(
            [
              ...(param.keys ?? []).filter((k) => Math.abs(k.time - t) >= 0.001),
              { ...param.keys?.find((k) => Math.abs(k.time - t) < 0.001), time: t, value },
            ].sort((a, b) => a.time - b.time),
          );
        }),
      );
      const addKey = card.querySelector('button')!;
      field.field.onchange = () => {
        if (board.auto.checked) addKey.click();
      };
      addTrack(card, param, time.field, end.field, write, jump);
      const cycle = select('循环', ['once', 'cycle', 'mirror'], param.repeat ?? 'once');
      const drivers = params.filter((v) => v.kind === 'float' && v.slot !== param.slot && !v.driver);
      const driver = select(
        '驱动源',
        ['—', ...drivers.map((v) => v.name)],
        drivers.find((v) => v.slot === param.driver?.slot)?.name ?? '—',
      );
      const gain = input('×', String(param.driver?.gain ?? 1), 'number'),
        bias = input('+', String(param.driver?.bias ?? 0), 'number');
      const more = el('details');
      more.append(el('summary', '循环、反转和驱动'), cycle.row);
      if (param.kind === 'float') more.append(driver.row, gain.row, bias.row);
      more.append(
        action('应用循环与驱动', async () => {
          p.app.change((project) => {
            const dest = project.parameters!.find((x) => x.slot === param.slot)!;
            if (cycle.field.value === 'once') delete dest.repeat;
            else dest.repeat = cycle.field.value as 'mirror' | 'cycle';
            const from = drivers[driver.field.selectedIndex - 1];
            if (from) dest.driver = { slot: from.slot, gain: +gain.field.value, bias: +bias.field.value };
            else delete dest.driver;
          });
          p.changed();
          draw();
          await p.compile();
        }),
        action('反转轨道', () => {
          const list = param.keys ?? [];
          return write(
            list
              .map(({ time, value }, i) => {
                const prev = list[i - 1],
                  c = prev?.curve,
                  ease = prev?.ease;
                return {
                  time: list[0]!.time + list.at(-1)!.time - time,
                  value,
                  ...(ease && { ease: ease === 'in' ? ('out' as const) : ease === 'out' ? ('in' as const) : ease }),
                  ...(c && { curve: [1 - c[2], 1 - c[3], 1 - c[0], 1 - c[1]] as typeof c }),
                };
              })
              .reverse(),
          );
        }),
      );
      const clipChoice = select('内置片段', builtins, '呼吸');
      more.append(
        clipChoice.row,
        action('按起止区间替换本轨', () =>
          write(
            makeClip(param, clipChoice.field.value as (typeof builtins)[number], +start.field.value, +end.field.value),
          ),
        ),
      );
      const points = param.keys;
      if (points && points.length > 1 && points[0]!.value !== points.at(-1)!.value) {
        card.append(
          el('small', '首尾值不同，循环可能跳变。可使用 mirror 或对齐尾键。'),
          action('尾键对齐首键', () => write([...points.slice(0, -1), { ...points.at(-1)!, value: points[0]!.value }])),
        );
      }
      card.append(more);
      for (const k of param.keys ?? []) {
        const row = el('div', '', 'product-row');
        row.append(
          action(k.time + ' s · ' + k.value, () => jump(k.time)),
          action(L('删除', 'Delete'), () => write(param.keys!.filter((x) => x !== k))),
        );
        card.append(row);
      }
      keys.append(card);
    }
  };
  draw();
  sync();
  const timer = setInterval(sync, 100);
  view.root.addEventListener(
    'close',
    () => {
      if (r.soloSlot !== undefined) {
        r.soloSlot = undefined;
        if (owner === p.app.state.session) void p.compile().catch(() => {});
      }
      clearInterval(timer);
      clearTimeout(scrub);
    },
    { once: true },
  );
}
