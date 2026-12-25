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
    ];
    for (const id of codeTabs(app.state.project)) {
      jobs.push(['切换至 ' + PASS_LABELS[id], () => selectPass(id)]);
      if (id !== app.state.activePass) jobs.push(['分屏编辑 ' + PASS_LABELS[id], () => split(id)]);
    }
    if (second) jobs.push(['关闭分屏', close]);
    const draw = () => {
      list.replaceChildren();
      for (const [name, run] of jobs)
        if (name.toLowerCase().includes(query.value.trim().toLowerCase()))
          list.append(
            action(name, () => {
              d.root.close();
              if (session === app.state.session) return run();
            }),
          );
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
    if (document.body.dataset.route !== 'editor' || document.querySelector('dialog[open]')) return;
    if (e.shiftKey && (e.ctrlKey || e.metaKey) && e.code === 'KeyP') {
      e.preventDefault();
      commands();
    }
    if (e.shiftKey && e.altKey && e.code === 'KeyF') {
      e.preventDefault();
      format(focused());
    }
  };
  window.addEventListener('keydown', key, true);
  return () => {
    close();
    off();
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
