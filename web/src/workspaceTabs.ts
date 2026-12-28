import { icon } from './icons.js';
import type { GalleryStore } from './storage.js';
import type { ShaderApplication } from '../../shared/dist/application/application.js';
import { codeTabs, type CodeId, type ShaderProject } from './model.js';
import type { CodeEditor } from './codeEditor.js';
import { action, input, productDialog, productElement as el } from './toolDialog.js';
type Tab = {
  id: string;
  name: string;
  pinned: boolean;
  project?: Readonly<ShaderProject>;
  base: string | null;
  dirty: boolean;
  pass: CodeId;
};
const panels: Record<string, string> = {
  'parameters-dialog': 'parameters-button',
  'material-panel': 'material-button',
  'timeline-dialog': 'timeline-button',
  'inspection-dialog': 'inspect-button',
};
export function workspaceTabs(
  app: ShaderApplication,
  editor: CodeEditor,
  open: (p: ShaderProject, fork?: boolean, base?: string | null, draft?: boolean) => Promise<void>,
  base: () => string | null,
  select: (id: CodeId) => void,
  launch: (id: string) => unknown,
  create: () => void,
  store: GalleryStore,
) {
  const tabs = new Map<string, Tab>(),
    closed: Tab[] = [];
  const strip = el('div', '', 'work-tabs'),
    split = document.getElementById('workspace-split')!;
  split.before(strip);
  let current = '',
    switching = false;
  const key = 'shaderlab.workspace.tabs.v1';
  let previous = '',
    drag = '';
  try {
    const state = JSON.parse(sessionStorage.getItem(key) ?? localStorage.getItem(key) ?? 'null');
    if (Array.isArray(state?.tabs)) {
      for (const { id, name, pass, pinned, dirty } of state.tabs.slice(0, 48)) {
        if (typeof id === 'string' && typeof name === 'string')
          tabs.set(id, { id, name, pass, pinned: !!pinned, dirty: !!dirty, base: null });
      }
      if (tabs.has(state.active)) previous = state.active;
    }
  } catch {}
  function persist() {
    if (!current || document.body.classList.contains('readonly-player')) return;
    try {
      const data = JSON.stringify({
        active: current,
        tabs: [...tabs.values()].map(({ id, name, dirty, pass, pinned }) => ({ id, name, dirty, pass, pinned })),
      });
      sessionStorage.setItem(key, data);
      localStorage.setItem(key, data);
    } catch {}
  }
  const remember = () => {
    persist();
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
    if (!tab || switching || tab.id === current) return false;
    switching = true;
    try {
      remember();
      let project = tab.project,
        dirty = tab.dirty,
        pass = tab.pass,
        version = tab.base;
      if (!project) {
        const draft = dirty ? await store.archive.restoreDraft(tab.id) : null;
        const work = draft ?? (await store.loadWork(tab.id));
        if (!work) {
          tabs.delete(tab.id);
          draw();
          return false;
        }
        project = work.project;
        version = work.base;
        dirty = !!draft;
        if (draft) pass = draft.pass;
      }
      await open(structuredClone(project), false, version, dirty);
      if (dirty) app.markModified();
      if (codeTabs(project).includes(pass)) select(pass);
      return true;
    } finally {
      switching = false;
    }
  };
  async function resume() {
    if (current || !previous) return false;
    const t = tabs.get(previous);
    previous = '';
    if (t && (await switchTo(t))) return true;
    // The active tab can reference a discarded draft. Prefer another restorable tab.
    for (const candidate of tabs.values()) {
      if (await switchTo(candidate)) return true;
    }
    return false;
  }
  function reorder(ids: string[]) {
    const entries = ids
      .map((id) => tabs.get(id)!)
      .filter(Boolean)
      .sort((a, b) => Number(b.pinned) - Number(a.pinned));
    tabs.clear();
    for (const t of entries) tabs.set(t.id, t);
    draw();
  }
  function closeOthers() {
    for (const [id, t] of tabs)
      if (id !== current && !t.pinned) {
        closed.unshift(t);
        tabs.delete(id);
      }
    closed.length = Math.min(8, closed.length);
    draw();
  }
  function draw() {
    persist();
    strip.hidden = tabs.size <= 1 && !closed.length && !tabs.get(current)?.pinned;
    strip.replaceChildren();
    for (const [id, t] of tabs) {
      const b = action((t.dirty ? '● ' : '') + t.name, () => switchTo(tabs.get(id)!));
      b.setAttribute('aria-pressed', String(id === current));
      b.draggable = true;
      b.dataset.work = id;
      b.title = '拖动排序 · Alt + [ / ] 切换 · Alt + Shift + T 重新打开';
      b.ondragstart = (e) => {
        drag = id;
        e.dataTransfer!.setData('application/x-shaderlab-tab', id);
      };
      b.ondragend = () => (drag = '');
      b.ondragover = (e) => {
        if (drag && tabs.get(drag)?.pinned === t.pinned) e.preventDefault();
      };
      b.ondrop = (e) => {
        e.preventDefault();
        const ids = [...tabs.keys()],
          at = ids.indexOf(drag);
        if (at === -1 || tabs.get(drag)?.pinned !== t.pinned) return;
        const to = ids.indexOf(id);
        ids.splice(at, 1);
        ids.splice(to, 0, drag);
        drag = '';
        reorder(ids);
      };
      const pin = action('', () => {
        const tab = tabs.get(id)!;
        tab.pinned = !tab.pinned;
        reorder([...tabs.keys()]);
      });
      pin.append(icon('star', 13));
      pin.ariaLabel = pin.title = (t.pinned ? '取消固定 ' : '固定 ') + t.name;
      pin.setAttribute('aria-pressed', String(t.pinned));
      const x = action('', async () => {
        const old = tabs.get(id)!;
        if (id === current) {
          const next = Array.from(tabs.values()).find((v) => v.id !== id);
          if (!next || switching) return;
          await switchTo(next);
          if (current === id) return;
        }
        closed.unshift(old);
        closed.length = Math.min(8, closed.length);
        tabs.delete(id);
        draw();
      });
      x.append(icon('close', 13));
      x.ariaLabel = '关闭 ' + t.name;
      x.hidden = tabs.size === 1 || t.pinned;
      strip.append(pin, b, x);
    }
    strip.append(action('新建', create));
    if (tabs.size > 1) strip.append(action('关闭其他', closeOthers));
    if (closed.length)
      strip.append(
        action('重新打开', async () => {
          const tab = closed[0]!;
          if (await switchTo(tabs.get(tab.id) ?? tab)) closed.shift();
          draw();
        }),
      );
  }
  function sync() {
    if (!current || app.state.project.id !== current) return;
    const { project, activePass, revision, savedRevision } = app.state;
    const old = tabs.get(current),
      dirty = revision !== savedRevision;
    tabs.set(current, {
      id: current,
      name: project.name,
      pinned: old?.pinned ?? false,
      project,
      pass: activePass,
      dirty,
      base: base(),
    });
    if (!old || dirty !== old.dirty || old.name !== project.name) draw();
    else if (old.pass !== activePass) persist();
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
      if (!v.dirty && !v.pinned && id !== current) tabs.delete(id);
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
  store.showLayouts = () => {
    const v = productDialog('个人工作区'),
      title = input('布局名称', '我的布局'),
      box = el('div'),
      file = el('input');
    const key = 'shaderlab.layouts.v1';
    type Layout = { name: string; ratio: number; panels: string[]; pass: CodeId; side?: CodeId };
    const validate = (x: Layout) => {
      if (
        !x ||
        typeof x.name !== 'string' ||
        !x.name.trim() ||
        x.name.length > 60 ||
        !Number.isFinite(+x.ratio) ||
        +x.ratio < 0.05 ||
        +x.ratio > 0.95 ||
        !Array.isArray(x.panels) ||
        x.panels.length > 4 ||
        !x.panels.every((id) => typeof id === 'string' && Object.hasOwn(panels, id))
      )
        throw Error('布局文件无效');
      return x;
    };
    let items: Layout[] = JSON.parse(localStorage.getItem(key) ?? '[]').map(validate);
    const update = (list: Layout[]) => {
      if (list.length > 30) throw Error('最多保存 30 个布局');
      localStorage.setItem(key, JSON.stringify(list));
      items = list;
      draw();
    };
    function draw() {
      box.replaceChildren();
      for (const item of items) {
        const row = el('div', '', 'product-row');
        row.append(
          action(item.name, async () => {
            v.root.close();
            await layout('');
            split.setAttribute('ratio', String(item.ratio));
            const ids = codeTabs(app.state.project);
            if (ids.includes(item.pass)) select(item.pass);
            if (item.side && ids.includes(item.side))
              window.dispatchEvent(new CustomEvent('shaderlab-split', { detail: item.side }));
            for (const id of item.panels) await pin(panels[id]!);
          }),
          action('删除', () => update(items.filter((x) => x !== item))),
        );
        box.append(row);
      }
    }
    file.type = 'file';
    file.accept = '.json';
    v.body.append(
      title.row,
      action('保存当前布局', () => {
        remember();
        const item = validate({
          ...JSON.parse(localStorage.getItem('shaderlab.workspace.' + current) ?? '{}'),
          name: title.field.value.trim(),
        });
        update([...items.filter((x) => x.name !== item.name), item]);
      }),
      box,
      action('导出全部布局', () => {
        const link = el('a');
        link.href = URL.createObjectURL(new Blob([JSON.stringify(items)], { type: 'application/json' }));
        link.download = 'ShaderLab-layouts.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 2000);
      }),
      file,
      action('导入布局（同名覆盖）', async () => {
        const f = file.files?.[0];
        if (!f || f.size > 65536) throw Error('请选择 64 KB 以内的布局文件');
        const list = JSON.parse(await f.text()).map(validate) as Layout[];
        update([...new Map([...items, ...list].map((x) => [x.name, x])).values()]);
      }),
    );
    draw();
  };
  async function layout(name: string) {
    for (const d of document.querySelectorAll<HTMLDialogElement>('dialog.studio-docked')) d.close();
    await new Promise((resolve) => requestAnimationFrame(() => resolve(true)));
    split.setAttribute('ratio', name === '编程' ? '.35' : '.54');
    const id = (
      { 调参: 'parameters-button', 动画: 'timeline-button', 调试: 'inspect-button' } as Record<string, string>
    )[name];
    if (id) await pin(id);
  }
  const shortcuts = (e: KeyboardEvent) => {
    if (
      !e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      app.state.route !== 'editor' ||
      document.querySelector('dialog:modal') ||
      switching
    )
      return;
    const ids = [...tabs.keys()],
      i = ids.indexOf(current);
    if (i < 0) return;
    if (e.shiftKey && e.code === 'KeyT' && closed.length) {
      e.preventDefault();
      const t = closed[0]!;
      void switchTo(tabs.get(t.id) ?? t).then((ok) => {
        if (ok) {
          closed.shift();
          draw();
        }
      });
    } else if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
      e.preventDefault();
      void switchTo(tabs.get(ids[(i + (e.code === 'BracketLeft' ? -1 : 1) + ids.length) % ids.length]!)!);
    }
  };
  window.addEventListener('keydown', shortcuts, true);
  window.addEventListener('pagehide', remember);
  return {
    opened,
    resume,
    remember,
    sync,
    layout,
    dispose: () => {
      remember();
      off();
      window.removeEventListener('keydown', shortcuts, true);
      window.removeEventListener('pagehide', remember);
    },
  };
}
