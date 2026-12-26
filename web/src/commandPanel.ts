import { CodeEditor } from './codeEditor.js';
import { formatSelection, formatShader } from './authoring.js';
import { sourceOf, languageOf } from './sourceLanguage.js';
import { codeTabs, PASS_LABELS, type CodeId } from './model.js';
import type { ShaderApplication } from '../../shared/dist/application/application.js';
import { productElement as el, action, productDialog } from './toolDialog.js';

export function installCommands(
  app: ShaderApplication,
  editor: CodeEditor,
  selectPass: (pass: CodeId) => void,
  compile: () => Promise<void>,
  save: () => unknown,
  exportFile: () => void,
  hya: () => unknown,
  layout: (name: string) => unknown,
  launch: (id: string) => unknown,
  create: () => unknown,
) {
  const host = document.getElementById('code-editor')!,
    parent = host.parentElement!;
  let second: CodeEditor | undefined,
    pane: HTMLElement | undefined,
    side: CodeId | undefined,
    owner = '';
  const close = () => {
    second?.destroy();
    second = undefined;
    pane?.remove();
    side = undefined;
    parent.classList.remove('parallel-code');
  };
  const sync = () => {
    const p = app.state.project;
    if (!second || !side) return;
    if (app.state.session !== owner || side === app.state.activePass || !codeTabs(p).includes(side)) {
      close();
      return;
    }
    if (second.view.state.doc.toString() !== sourceOf(p, side) || second.language !== languageOf(p, side))
      second.show(side, sourceOf(p, side), languageOf(p, side));
    second.diagnostics([...app.state.compile.diagnostics]);
  };
  const off = app.subscribe(() => {
    if (second) queueMicrotask(sync);
  });
  function split(id: CodeId) {
    close();
    side = id;
    owner = app.state.session;
    pane = el('section', '', 'side-code');
    pane.dataset.pass = id;
    const bar = el('header'),
      code = el('div');
    bar.append(el('strong', PASS_LABELS[id]), action('关闭分屏', close));
    pane.append(bar, code);
    parent.classList.add('parallel-code');
    parent.append(pane);
    second = new CodeEditor(
      code,
      (pass, value, lang, group) => app.setSource(pass, value, lang, group),
      () => void compile(),
    );
    second.project = () => app.state.project;
    second.autoDetect = false;
    const view = second.view;
    second.find = (mode) =>
      void import('./find.js').then((m) => {
        if (second?.view === view) m.findAcross(app, view, selectPass, mode, id, editor.view);
      });
    second.show(id, sourceOf(app.state.project, id), languageOf(app.state.project, id));
    editor.view.requestMeasure();
  }
  const focused = () => (second?.view.hasFocus ? second : editor);
  function format(active: CodeEditor) {
    const v = active.view,
      sel = v.state.selection.main,
      from = sel.empty ? 0 : sel.from,
      to = sel.empty ? v.state.doc.length : sel.to;
    const text = v.state.sliceDoc(from, to);
    v.dispatch({
      changes: { from, to, insert: sel.empty ? formatShader(text) : formatSelection(text) },
      userEvent: 'input.format',
    });
    v.focus();
  }
  const custom: Record<string, string> = {};
  let recent: string[] = [];
  try {
    Object.assign(custom, JSON.parse(localStorage.getItem('shaderlab.bindings') ?? '{}'));
    recent = JSON.parse(localStorage.getItem('shaderlab.recent') ?? '[]');
  } catch {}
  const extra: [string, () => unknown][] = [
    [
      '函数实验室',
      async () => {
        (await import('./functionLab.js')).functionLab();
      },
    ],
    ['新建作品', create],
    ...['编程', '调参', '动画', '调试'].map((name): [string, () => unknown] => ['布局 · ' + name, () => layout(name)]),
    ...Object.entries({
      时间轴: 'timeline-button',
      调试器: 'inspect-button',
      参数: 'parameters-button',
      材质: 'material-button',
      工程资源: 'resources-button',
      输入: 'input-button',
      素材库: 'creation-button',
    }).map(([name, id]): [string, () => unknown] => [name, () => launch(id)]),
  ];
  const shortcut = (e: KeyboardEvent) =>
    [e.ctrlKey || e.metaKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : '', e.code.replace(/^Key/, '')]
      .filter(Boolean)
      .join('+');
  function commands() {
    const active = focused(),
      v = active.view,
      session = app.state.session;
    const d = productDialog('命令面板');
    d.root.id = 'command-palette';
    const query = el('input'),
      list = el('div', '', 'command-list');
    query.placeholder = '搜索命令或 Pass';
    query.ariaLabel = query.placeholder;
    const jobs: [string, () => unknown][] = [
      ['运行 · Ctrl / ⌘ Enter', compile],
      ['保存作品', save],
      ['格式化代码或选区 · Shift Alt F', () => format(active)],
      ['导出工程', exportFile],
      ['导出 HYA', hya],
      ['跨 Pass 查找', () => editor.find?.('find')],
      ...extra,
    ];
    for (const id of codeTabs(app.state.project)) {
      jobs.push(['切换至 ' + PASS_LABELS[id], () => selectPass(id)]);
      if (id !== app.state.activePass) jobs.push(['分屏编辑 ' + PASS_LABELS[id], () => split(id)]);
    }
    if (second) jobs.push(['关闭分屏', close]);
    const rank = (s: string) => (recent.includes(s) ? recent.indexOf(s) : 999);
    jobs.sort((a, b) => rank(a[0]) - rank(b[0]));
    const draw = () => {
      list.replaceChildren();
      for (const [name, run] of jobs) {
        if (!name.toLowerCase().includes(query.value.trim().toLowerCase())) continue;
        const row = el('div');
        row.append(
          action(name, () => {
            recent = [name, ...recent.filter((n) => n !== name)].slice(0, 6);
            try {
              localStorage.setItem('shaderlab.recent', JSON.stringify(recent));
            } catch {}
            d.root.close();
            if (session === app.state.session) return run();
          }),
        );
        if (extra.some(([label]) => label === name)) {
          const set = el('button', custom[name] ?? '设置快捷键', 'shortcut');
          set.onclick = () => {
            set.textContent = '按组合键';
            set.focus();
          };
          set.onkeydown = (e) => {
            if (e.key === 'Tab' || e.key === 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            if (['Alt', 'Control', 'Meta', 'Shift'].includes(e.key)) return;
            const combo = shortcut(e);
            d.error.textContent = '';
            if (e.key === 'Backspace' || e.key === 'Delete') delete custom[name];
            else if (
              !(e.altKey && (e.ctrlKey || e.metaKey)) ||
              Object.entries(custom).some(([k, v]) => k !== name && v === combo)
            ) {
              d.error.textContent = '请使用未占用的 Ctrl / ⌘ + Alt + 字母组合，退格键可清除';
              return;
            } else custom[name] = combo;
            localStorage.setItem('shaderlab.bindings', JSON.stringify(custom));
            draw();
          };
          row.append(set);
        }
        list.append(row);
      }
    };
    query.oninput = draw;
    query.onkeydown = (e) => {
      if (e.key === 'Enter') list.querySelector('button')?.click();
    };
    const delay = el('input');
    delay.type = 'number';
    delay.min = '150';
    delay.max = '5000';
    delay.step = '50';
    delay.value = String(compileDelay());
    delay.id = 'compile-delay';
    delay.onchange = () => {
      delay.value = String(Math.min(5000, Math.max(150, Number(delay.value) || 650)));
      localStorage.setItem('shaderlab.compileDelay', delay.value);
    };
    const label = el('label', '自动编译延迟 (ms) ');
    label.append(delay);
    d.body.append(query, list, label);
    draw();
    query.focus();
  }
  const button = action('命令', commands);
  button.id = 'commands';
  button.title = 'Ctrl / ⌘ Shift P';
  document.getElementById('auto-run')!.before(button);
  const key = (e: KeyboardEvent) => {
    if (document.body.dataset.route !== 'editor' || document.querySelector('dialog:modal')) return;
    const job = extra.find(([name]) => custom[name] === shortcut(e));
    if (job) {
      e.preventDefault();
      e.stopImmediatePropagation();
      void Promise.resolve()
        .then(job[1])
        .catch((error) => window.dispatchEvent(new CustomEvent('shaderlab-recovery-error', { detail: String(error) })));
      return;
    }
    if (e.shiftKey && (e.ctrlKey || e.metaKey) && e.code === 'KeyP') {
      e.preventDefault();
      commands();
    }
    if (e.shiftKey && e.altKey && e.code === 'KeyF') {
      e.preventDefault();
      format(focused());
    }
  };
  const restoreSplit = (e: Event) => {
    const id = (e as CustomEvent<CodeId>).detail;
    if (id !== app.state.activePass && codeTabs(app.state.project).includes(id)) split(id);
  };
  window.addEventListener('shaderlab-split', restoreSplit);
  window.addEventListener('keydown', key, true);
  return () => {
    close();
    off();
    window.removeEventListener('shaderlab-split', restoreSplit);
    window.removeEventListener('keydown', key, true);
  };
}
export function compileDelay() {
  try {
    return Math.max(150, Math.min(5000, Number(localStorage.getItem('shaderlab.compileDelay')) || 650));
  } catch {
    return 650;
  }
}
