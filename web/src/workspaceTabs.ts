import type { ShaderApplication } from '../../shared/dist/application/application.js';
import { codeTabs, type CodeId, type ShaderProject } from './model.js';
import type { CodeEditor } from './codeEditor.js';
import { action, productElement as el } from './toolDialog.js';
type Tab = { project: Readonly<ShaderProject>; base: string | null; dirty: boolean; pass: CodeId };
const panels: Record<string, string> = {
  'parameters-dialog': 'parameters-button',
  'material-panel': 'material-button',
  'timeline-dialog': 'timeline-button',
  'inspection-dialog': 'inspect-button',
};
export function workspaceTabs(
  app: ShaderApplication,
  editor: CodeEditor,
  open: (p: ShaderProject, fork?: boolean, base?: string | null) => Promise<void>,
  base: () => string | null,
  select: (id: CodeId) => void,
  launch: (id: string) => unknown,
  create: () => void,
) {
  const tabs = new Map<string, Tab>(),
    closed: Tab[] = [];
  const strip = el('div', '', 'work-tabs'),
    split = document.getElementById('workspace-split')!;
  split.before(strip);
  let current = '',
    switching = false;
  const remember = () => {
    if (!current) return;
    const key = 'shaderlab.workspace.' + current;
    try {
      localStorage.setItem(
        key,
        JSON.stringify({
          cursor: editor.view.state.selection.main.head,
          top: editor.view.scrollDOM.scrollTop,
          ratio: split.getAttribute('ratio'),
          pass: tabs.get(current)?.pass,
          side: document.querySelector<HTMLElement>('.side-code')?.dataset.pass,
          panels: Array.from(document.querySelectorAll('dialog.studio-docked[open]'), (v) => v.id),
        }),
      );
    } catch {}
  };
  const switchTo = async (tab: Tab) => {
    if (switching || tab.project.id === current) return;
    switching = true;
    try {
      remember();
      await open(structuredClone(tab.project), false, tab.base);
      if (tab.dirty) app.markModified();
      if (codeTabs(tab.project).includes(tab.pass)) select(tab.pass);
    } finally {
      switching = false;
    }
  };
  function draw() {
    strip.hidden = tabs.size <= 1 && !closed.length;
    strip.replaceChildren();
    for (const [id, t] of tabs) {
      const b = action((t.dirty ? '● ' : '') + t.project.name, () => switchTo(tabs.get(id)!));
      b.setAttribute('aria-pressed', String(id === current));
      const x = action('×', async () => {
        const old = tabs.get(id)!;
        if (id === current) {
          const next = Array.from(tabs.values()).find((v) => v.project.id !== id);
          if (!next || switching) return;
          await switchTo(next);
          if (current === id) return;
        }
        closed.unshift(old);
        closed.length = Math.min(8, closed.length);
        tabs.delete(id);
        draw();
      });
      x.ariaLabel = '关闭 ' + t.project.name;
      x.hidden = tabs.size === 1;
      strip.append(b, x);
    }
    strip.append(action('＋', create));
    if (closed.length)
      strip.append(
        action('重新打开', async () => {
          const tab = closed[0]!;
          await switchTo(tabs.get(tab.project.id) ?? tab);
          closed.shift();
          draw();
        }),
      );
  }
  function sync() {
    if (!current || app.state.project.id !== current) return;
    const { project, activePass, revision, savedRevision } = app.state;
    const old = tabs.get(current),
      dirty = revision !== savedRevision;
    tabs.set(current, { project, pass: activePass, dirty, base: base() });
    if (!old || dirty !== old.dirty || old.project.name !== project.name) draw();
  }
  let owner = app.state.session;
  const off = app.subscribe(() => {
    if (owner !== app.state.session) {
      if (current) remember();
      for (const d of document.querySelectorAll<HTMLDialogElement>('dialog.studio-docked')) d.close();
      current = '';
      owner = app.state.session;
    } else sync();
  });
  function opened() {
    current = app.state.project.id;
    sync();
    for (const [id, v] of tabs) {
      if (tabs.size <= 12) break;
      if (!v.dirty && id !== current) tabs.delete(id);
    }
    draw();
    const session = app.state.session;
    let state;
    try {
      state = JSON.parse(localStorage.getItem('shaderlab.workspace.' + current) ?? 'null');
    } catch {}
    if (!state) return;
    const saved = state;
    requestAnimationFrame(() => {
      if (
        session !== app.state.session ||
        app.state.route !== 'editor' ||
        document.body.classList.contains('readonly-player')
      )
        return;
      if (+saved.ratio > 0.05 && +saved.ratio < 0.95) split.setAttribute('ratio', saved.ratio);
      if (codeTabs(app.state.project).includes(saved.pass) && app.state.activePass === 'image') select(saved.pass);
      const v = editor.view;
      if (Number.isInteger(saved.cursor))
        v.dispatch({ selection: { anchor: Math.min(v.state.doc.length, Math.max(0, saved.cursor)) } });
      v.scrollDOM.scrollTop = saved.top || 0;
      if (saved.side && codeTabs(app.state.project).includes(saved.side))
        window.dispatchEvent(new CustomEvent('shaderlab-split', { detail: saved.side }));
      for (const panel of saved.panels ?? []) if (panels[panel]) void pin(panels[panel]!);
    });
  }
  async function pin(id: string) {
    const panel = Object.keys(panels).find((k) => panels[k] === id)!;
    if (!panel) return;
    if (!document.getElementById(panel)) await launch(id);
    const dialog = document.getElementById(panel);
    if (dialog && !dialog.classList.contains('studio-docked'))
      dialog.querySelector<HTMLButtonElement>('header .secondary')?.click();
  }
  async function layout(name: string) {
    for (const d of document.querySelectorAll<HTMLDialogElement>('dialog.studio-docked')) d.close();
    await new Promise((resolve) => requestAnimationFrame(() => resolve(true)));
    split.setAttribute('ratio', name === '编程' ? '.35' : '.54');
    const id = (
      { 调参: 'parameters-button', 动画: 'timeline-button', 调试: 'inspect-button' } as Record<string, string>
    )[name];
    if (id) await pin(id);
  }
  window.addEventListener('pagehide', remember);
  return {
    opened,
    remember,
    sync,
    layout,
    dispose: () => {
      remember();
      off();
      window.removeEventListener('pagehide', remember);
    },
  };
}
