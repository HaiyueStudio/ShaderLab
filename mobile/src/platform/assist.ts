import { Dialogs, Slider, TextView, type Page } from '@nativescript/core';
import type { ShaderApplication } from '../../../shared/dist/application/application.js';
import { type CodeId } from '../project';
import { completions, literal, outline, pairs, projectSearch } from '../authoring';
import { nativeSelection, selectNativeRange, nativeComposing } from './editor-tools';
import { body, panel, text, action } from './product-tools';
import { pickNative } from './presentation';
export type AssistPorts = {
  app: ShaderApplication;
  page: Page;
  jump: (pass: CodeId, line: number) => void;
  compile: () => Promise<void>;
  tools: () => void;
};
export function assistants(
  editor: TextView,
  ports: AssistPorts,
  change: (s: string) => void,
  add: (title: string, run: () => unknown) => unknown,
) {
  const { app, page } = ports;
  const current = () => editor.text ?? '';
  function replace(a: number, b: number, value: string) {
    const caret = value.indexOf('|');
    change(current().slice(0, a) + value.replace('|', '') + current().slice(b));
    editor.focus();
    selectNativeRange(editor, a + (caret < 0 ? value.length : caret));
  }
  const valid = (s: string) => !app.disposed && s === current() && !nativeComposing(editor);
  const complete = async () => {
    const src = current(),
      at = nativeSelection(editor).start,
      { prefix, options } = completions(src, at, app.state.project);
    if (!options.length) return Dialogs.alert('没有匹配的标识符');
    const choice = await pickNative(editor, '补全 · ' + prefix, options);
    if (choice && valid(src)) replace(at - prefix.length, at, choice);
  };
  add('补全', complete);
  add('配对', () => {
    const at = nativeSelection(editor).start,
      m = pairs(current()),
      target = m.get(at) ?? m.get(at - 1);
    if (target === undefined) return Dialogs.alert('将光标放到括号旁');
    editor.focus();
    selectNativeRange(editor, target, target + 1);
  });
  add('函数大纲', () => {
    const source = current(),
      tree = outline(source);
    if (!tree.length) return Dialogs.alert('没有找到函数声明');
    const ui = body(),
      err = text(''),
      pass = app.state.activePass,
      modal = panel(page, '函数大纲 · 点击展开或折叠', ui);
    ui.addChild(err);
    for (const fn of tree) {
      const section = body();
      action(
        ui,
        fn.line + ' · ' + fn.name + '(' + fn.args + ')',
        () => {
          section.visibility = section.visibility === 'visible' ? 'collapse' : 'visible';
        },
        err,
      );
      section.visibility = 'collapse';
      ui.addChild(section);
      section.addChild(text(source.slice(fn.brace, fn.end + 1)));
      action(
        section,
        '跳转到定义',
        async () => {
          modal.close();
          await modal.closed;
          if (valid(source)) ports.jump(pass, fn.line);
        },
        err,
      );
    }
  });
  add('跨 Pass', async () => {
    const owner = app.state.session;
    const q = await Dialogs.prompt('查找所有代码页签');
    if (!q.result || !q.text || owner !== app.state.session) return;
    const hits = projectSearch(app.state.project, q.text);
    if (!hits.length) return Dialogs.alert('未找到匹配内容');
    const picked = await pickNative(editor, '查找 · ' + q.text, [
      ...hits.map((h) => ({ value: h.pass, label: h.pass + ' · ' + h.count + ' 处' })),
      { value: 'replace', label: '替换所有匹配项' },
    ]);
    if (!picked || app.state.session !== owner) return;
    const hit = hits.find((h) => h.pass === picked);
    if (hit) return ports.jump(hit.pass, hit.line);
    const revision = app.state.revision;
    const answer = await Dialogs.prompt('替换为');
    if (
      answer.result &&
      (await Dialogs.confirm(
        '修改 ' + hits.length + ' 个页签中的 ' + hits.reduce((n, h) => n + h.count, 0) + ' 处匹配？',
      ))
    ) {
      if (app.state.revision !== revision || owner !== app.state.session || app.disposed)
        throw Error('工程已切换或修改');
      app.change((d) => {
        projectSearch(d, q.text, answer.text ?? '');
      });
      ports.jump(app.state.activePass, 1);
    }
  });
  const adjust = () => {
    const source = current(),
      num = literal(source, nativeSelection(editor).start);
    if (!num) return false;
    const owner = app.state.session,
      pass = app.state.activePass,
      ui = body(),
      label = text(''),
      slider = new Slider(),
      err = text('');
    let timer: ReturnType<typeof setTimeout> | undefined,
      last = source;
    const modal = panel(page, '调节数值', ui, () => clearTimeout(timer));
    slider.minValue = 0;
    slider.maxValue = 200;
    slider.value = 100;
    ui.addChild(label);
    ui.addChild(slider);
    ui.addChild(err);
    label.text = String(num.n);
    function apply(next: string) {
      if (!valid(last) || app.state.session !== owner || app.state.activePass !== pass) return;
      change(next);
      last = next;
      clearTimeout(timer);
      timer = setTimeout(() => void ports.compile().catch((e) => (err.text = String(e))), 220);
    }
    slider.on('valueChange', () => {
      const n = Math.max(
        0,
        num.n +
          (slider.value - 100) * (num.integer ? Math.max(1, Math.round(num.n / 100)) : Math.max(0.01, num.n / 100)),
      );
      const v = (num.integer ? String(Math.round(n)) : n.toFixed(5)) + num.suffix;
      label.text = v;
      apply(source.slice(0, num.start) + v + source.slice(num.end));
    });
    action(
      ui,
      '还原',
      async () => {
        apply(source);
        modal.close();
        await ports.compile();
      },
      err,
    );
    action(
      ui,
      '应用',
      async () => {
        modal.close();
        await ports.compile();
      },
      err,
    );
    return true;
  };
  add('调数值', () => {
    if (!adjust()) return Dialogs.alert('请把光标放到数字上');
  });
  add('工具', ports.tools);
  return adjust;
}
