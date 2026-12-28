import { action, input, productDialog, productElement as el } from './toolDialog.js';
import { localizeText as L } from '../../shared/dist/views/i18n.js';
import { languageOf, sourceOf } from './sourceLanguage.js';
import { boundReferences } from './authoring.js';
import { matches, isIdentifier } from './assist.js';
import { LIMITS, PASS_LABELS, type CodeId } from './model.js';
import type { ShaderApplication } from '../../shared/dist/application/application.js';
import type { EditorView } from '@codemirror/view';

export function findAcross(app: ShaderApplication, editor: EditorView, selectPass: (id: CodeId) => void, mode: string,origin:CodeId=app.state.activePass,destination=editor) {
  const owner = app.state.session,
    selection = editor.state.selection.main,
    word = selection.empty ? editor.state.wordAt(selection.head) : selection;
  const term = word ? editor.state.sliceDoc(word.from, word.to) : '';
  const jump = (id: CodeId, at: number, length: number) => {
    if (owner !== app.state.session) return;
    selectPass(id);
    destination.dispatch({ selection: { anchor: at, head: at + length }, scrollIntoView: true });
    destination.focus();
  };
  const scoped=()=>boundReferences(app.state.project,origin,term,word?.from??0);
  if (mode === 'definition' && term) {
    const defs = scoped().filter((v) => v.definition);
    const hit = defs.find((v) => v.pass === origin) ?? defs.find((v) => v.pass === 'common') ?? defs[0];
    if (hit) return jump(hit.pass, hit.at, term.length);
  }
  const view = productDialog(L('跨 Pass 查找与替换', 'Search & replace across passes'));
  view.root.id = 'project-search';
  const query = input(L('查找', 'Find'), term),
    replace = input(L('替换为', 'Replace with'), ''),
    ident = input(L('仅完整标识符，忽略注释', 'Whole identifiers, skip comments'), '', 'checkbox');
  ident.field.checked = mode !== 'find';
  const results = el('div', '', 'studio-results'),
    summary = el('p');
  const lookup=()=>mode!=='find'&&query.field.value===term?scoped():matches(app.state.project,query.field.value,ident.field.checked);
  const draw = () => {
    const hits = lookup();
    apply.disabled = !hits.length || (mode === 'rename' && !isIdentifier(replace.field.value));
    summary.textContent =
      hits.length +
      ' · ' +
      (mode!=='find'&&query.field.value===term?L('当前符号的引用','Symbol references'):L('按文本匹配，包含同名局部变量。最多显示前 300 项。', 'Text matches include shadowed names. Showing up to 300.'));
    results.replaceChildren();
    for (const hit of hits.slice(0, 300)) {
      const text = sourceOf(app.state.project, hit.pass),
        line = text.slice(text.lastIndexOf('\n', hit.at - 1) + 1, hit.at + query.field.value.length + 24).split('\n')[0]!;
      results.append(
        action((hit.definition ? '● ' : '') + PASS_LABELS[hit.pass] + ':' + hit.line + '  ' + line.slice(0, 100), () => {
          view.root.close();
          jump(hit.pass, hit.at, query.field.value.length);
        }),
      );
    }
  };
  const apply = action(L('全部替换', 'Replace all'), async () => {
    if (owner !== app.state.session || !query.field.value) return;
    if (mode === 'rename' && !isIdentifier(replace.field.value))
      throw Error(L('无效标识符', 'Invalid identifier'));
    const project = app.state.project,
      hits = lookup();
    if (!hits.length) return;
    const changes = [...new Set(hits.map((h) => h.pass))].map((id) => {
      const source = sourceOf(project, id),
        items = hits.filter((h) => h.pass === id);
      if (source.length + (replace.field.value.length - query.field.value.length) * items.length > LIMITS.code)
        throw Error('100 KB');
      const parts = [];
      let last = 0;
      for (const h of items) {
        if (!source.startsWith(query.field.value, h.at))
          throw Error(L('匹配内容已改变，请重新查找。', 'Match changed. Search again.'));
        parts.push(source.slice(last, h.at), replace.field.value);
        last = h.at + query.field.value.length;
      }
      return { id, code: parts.join('') + source.slice(last) };
    });
    if (!confirm(L('确认替换全部匹配项？', 'Replace all matches?') + ' ' + hits.length)) return;
    await app.checkpoint();
    if(!view.root.open||owner!==app.state.session)return;
    for (const change of changes) app.setSource(change.id, change.code, languageOf(project, change.id));
    selectPass(app.state.activePass);
    view.root.close();
  });
  view.body.append(query.row, replace.row, ident.row, summary, apply, results);
  if (mode === 'rename') {
    query.field.disabled=ident.field.disabled = true;
    replace.field.oninput = draw;
  }
  query.field.oninput = ident.field.onchange = draw;
  draw();
  (mode === 'rename' ? replace.field : query.field).select();
}
