import {curveBoard} from './curveBoard.js';
import {trackEditor} from './tracks.js';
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
        : Math.min(p.max!, p.min! + Math.floor(Math.random() * (1 + Math.floor((p.max! - p.min!) / p.step!))) * p.step!);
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
        d.open = true;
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
  const speed = select(L('速度', 'Speed'), ['0.25', '0.5', '1', '2'], String(r.speed)),
    loop = input(L('区间循环', 'Loop'), '', 'checkbox');
  const start = input(L('起点', 'In'), String(r.loop?.start ?? 0), 'number'),
    end = input(L('终点', 'Out'), String(r.loop?.end ?? timelineEnd(r.status().time)), 'number');
  loop.field.checked = !!r.loop;
  const time = input(L('秒', 'Seconds'), '0', 'number'),
    frame = input(L('帧', 'Frame'), '0', 'number'),
    slider = input(L('时间轴', 'Timeline'), '0', 'range');
  const valid = () => view.root.open && owner === p.app.state.session;
  const jump = async (t: number) => {
    if (!valid()) return;
    if (t < 0 || t > 3600 || !Number.isFinite(t)) throw Error('0–3600 s');
    p.app.dispatch({ type: 'preview.play', value: false });
    await r.seek(t, 60, () => !valid());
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
      [frame.field, String(Math.round(t * 60))],
      [slider.field, String(t)],
    ] as const)
      if (document.activeElement !== field) field.value = n;
  };
  const range = () => {
    const a = +start.field.value,
      b = +end.field.value;
    if (!(a >= 0 && a < b && b <= 3600)) throw Error('0 ≤ In < Out ≤ 3600');
    slider.field.min = String(a);
    slider.field.max = String(b);
    r.loop = loop.field.checked ? { start: a, end: b } : undefined;
  };
  range();
  slider.field.step = String(1 / 60);
  time.field.step = '0.016666667';
  for (const field of [loop.field, start.field, end.field]) bind(field, range);
  speed.field.onchange = () => {
    r.speed = +speed.field.value;
  };
  bind(time.field, () => jump(+time.field.value));
  bind(frame.field, () => jump(+frame.field.value / 60));
  bind(slider.field, () => {
    clearTimeout(scrub);
    return jump(+slider.field.value);
  });
  let scrub: ReturnType<typeof setTimeout> | undefined;
  slider.field.oninput = () => {
    clearTimeout(scrub);
    scrub = setTimeout(() => void jump(+slider.field.value).catch((e) => (view.error.textContent = String(e))), 90);
    time.field.value = Number(slider.field.value).toFixed(3);
    frame.field.value = String(Math.round(+slider.field.value * 60));
  };
  const controls = el('div', '', 'product-row');
  controls.append(
    action(L('播放 / 暂停', 'Play / Pause'), () => p.app.dispatch({ type: 'preview.play', value: !r.status().playing })),
    speed.row,
  );
  view.body.append(
    controls,
    slider.row,
    time.row,
    frame.row,
    start.row,
    end.row,
    loop.row,
    el(
      'p',
      L(
        '按 60 FPS 定位，变速时静音，反馈从最近的有效快照或第 0 帧重放。关键帧覆盖对应槽位的静态值。',
        'Seek at 60 FPS. Speed changes mute audio. Feedback uses a valid checkpoint or frame 0. Keys override the slot value.',
      ),
      'muted',
    ),
  );
  const board=curveBoard(view.body,()=>p.app.state.project.parameters??[],end.field,jump,async next=>{
    if(!valid())return;
    const t=r.status().time;
    p.app.change(project=>{project.parameters=next;});p.changed();draw();await p.compile();await jump(t);
  });
  const addTrack=trackEditor();
  const keys = el('div');
  view.body.append(keys);
  const draw = () => {
    keys.replaceChildren(el('h3', L('参数关键帧', 'Parameter keys')));
    const params = p.app.state.project.parameters ?? [];
    if (!params.length) keys.append(el('p', L('先在参数面板添加参数。', 'Add a parameter first.')));
    for (const param of params) {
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
            [...(param.keys ?? []).filter((k) => Math.abs(k.time - t) >= 0.001), {...param.keys?.find(k=>Math.abs(k.time-t)<.001), time: t, value }].sort(
              (a, b) => a.time - b.time,
            ),
          );
        }),
      );
      const addKey=card.querySelector('button')!;
      field.field.onchange=()=>{if(board.auto.checked)addKey.click();};
      addTrack(card,param,time.field,end.field,write,jump);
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
      clearInterval(timer);
      clearTimeout(scrub);
    },
    { once: true },
  );
}
