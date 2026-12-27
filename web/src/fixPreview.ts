import type { EditorView } from '@codemirror/view';
import { quickFixes } from './authoring.js';
import type { ShaderLanguage } from './model.js';
import { productDialog, action, productElement as el } from './toolDialog.js';

export function previewFixes(view: EditorView, language: ShaderLanguage, at?: number) {
  const doc = view.state.doc,
    fixes = quickFixes(doc.toString(), language);
  const d = productDialog('预览快速修复');
  if (!fixes.length) d.body.append(el('p', '没有可自动修复的问题。'));
  fixes.sort((a, b) => Number(b.from === at) - Number(a.from === at));
  for (const f of fixes.slice(0, 30)) {
    const line = doc.lineAt(f.from);
    const before = line.text,
      after = before.slice(0, f.from - line.from) + f.insert + before.slice(f.to - line.from);
    const item = el('section', '', 'parameter-card');
    item.append(
      el('strong', line.number + ' · ' + f.message),
      el('pre', '− ' + before, 'diff-removed'),
      el('pre', '+ ' + after, 'diff-added'),
      action('应用修复', () => {
        if (doc !== view.state.doc || view.state.readOnly) throw Error('代码已变化，请重新预览');
        view.dispatch({
          changes: { from: f.from, to: f.to, insert: f.insert },
          userEvent: 'input.fix',
          scrollIntoView: true,
        });
        d.root.close();
        view.focus();
      }),
    );
    d.body.append(item);
  }
}
