import { mask, signatures } from './assist.js';
import { analyze } from './authoring.js';
import { foldService } from '@codemirror/language';
import { showPanel, type EditorView } from '@codemirror/view';
import { StateField, type EditorState } from '@codemirror/state';
import { renderingParameters } from '../../shared/dist/domain/automation.js';
import type { CodeId, ShaderLanguage, ShaderProject } from './model.js';
import { action, input, productDialog, productElement as el } from './toolDialog.js';
type Node = { open: number; end: number; kind: string; name: string; args: number[]; parent?: Node };
export function structure(doc: string) {
  const text = mask(doc),
    tree: Node[] = [],
    stack: Node[] = [];
  const index = analyze(doc),
    used = new Set<(typeof index.defs)[number]>();
  for (const m of text.matchAll(/\w+|[{}()[\],]/g)) {
    const token = m[0],
      at = m.index;
    const parent = stack.at(-1);
    if ('({['.includes(token)) {
      const name = token === '(' ? (text.slice(Math.max(0, at - 100), at).match(/(\w+)\s*$/)?.[1] ?? '') : '';
      const n = { open: at, end: text.length, kind: token, name, args: [], ...(parent && { parent }) };
      tree.push(n);
      stack.push(n);
    } else if (parent && ')}]'.indexOf(token) === '({['.indexOf(parent.kind)) {
      parent.end = at;
      stack.pop();
    } else if (token === ',') parent?.args.push(at);
    else if (index.byName.has(token)) {
      const d = index.resolve(token, at);
      if (d && d.at !== at) used.add(d);
    }
  }
  const unused = index.defs.filter(
    (d) => d.type === 'variable' && d.block !== index.root && !d.block.fields && !d.body && !used.has(d),
  );
  const warnings = unused.map((d) => ({
    from: d.at,
    to: d.at + d.label.length,
    message: '未使用局部变量 ' + d.label,
    severity: 'warning' as const,
  }));
  for (const m of text.matchAll(/(?:^|[;{}])\s*(?:return\b[^;{}]*|discard|break|continue)\s*;\s*(\w+)/g)) {
    const to = m.index + m[0].length;
    if (!['case', 'default', 'else'].includes(m[1]!))
      warnings.push({ from: to - m[1]!.length, to, severity: 'warning', message: '可能不可达的语句' });
  }
  return { tree, index, warnings };
}
const field = StateField.define<ReturnType<typeof structure>>({
  create: (state) => structure(state.doc.toString()),
  update: (value, tr) => (tr.docChanged ? structure(tr.newDoc.toString()) : value),
});
export const warnings = (s: EditorState) => s.field(field).warnings;
export const navigation = [
  field,
  foldService.of((state, start, end) => {
    const n = state
      .field(field)
      .tree.find((v) => v.kind === '{' && v.open >= start && v.open <= end && v.end > end && v.end < state.doc.length);
    return n ? { from: n.open + 1, to: n.end } : null;
  }),
  showPanel.of((view) => {
    const dom = el('div', '', 'shader-path'),
      crumb = el('span'),
      canvas = el('canvas');
    dom.append(crumb, canvas);
    canvas.width = 128;
    canvas.height = 22;
    canvas.title = '点击定位';
    canvas.onclick = (e) => {
      const line = view.state.doc.line(
        Math.min(view.state.doc.lines, Math.max(1, Math.ceil((view.state.doc.lines * e.offsetX) / canvas.clientWidth))),
      );
      view.dispatch({ selection: { anchor: line.from }, scrollIntoView: true });
      view.focus();
    };
    function update() {
      const s = view.state,
        { tree, index } = s.field(field),
        pos = s.selection.main.head,
        line = s.doc.lineAt(pos).number;
      const call = tree.findLast((n) => n.open < pos && pos <= n.end && !!n.name);
      const fn = index.defs.findLast((d) => d.type === 'function' && d.at <= pos);
      const hint =
        call &&
        (index.byName.get(call.name)?.find((d) => d.type === 'function')?.detail ??
          (Object.hasOwn(signatures, call.name) ? signatures[call.name] : undefined));
      crumb.textContent =
        (fn?.label ?? 'Module') +
        '  ›  L' +
        line +
        (hint ? '  ›  ' + hint + ' · 参数 ' + (call!.args.filter((i) => i < pos).length + 1) : '');
      const g = canvas.getContext('2d')!;
      g.clearRect(0, 0, 128, 22);
      g.fillStyle = '#557586';
      for (let x = 0; x < 128; x++)
        g.fillRect(x, 22, 1, -Math.min(21, s.doc.line(1 + Math.floor((x * s.doc.lines) / 128)).length / 3));
      g.fillStyle = '#49f8d9';
      g.fillRect(((line - 1) * 128) / s.doc.lines, 0, 2, 22);
    }
    return {
      dom,
      mount: update,
      update: (u) => {
        if (u.docChanged || u.selectionSet) update();
      },
    };
  }),
];
export function extractionParameters(
  src: string,
  from: number,
  to: number,
  index: ReturnType<typeof analyze>,
  wg: boolean,
) {
  const result = new Map<string, string>();
  for (const m of src.slice(from, to).matchAll(/\b[a-zA-Z_]\w*\b/g)) {
    const d = index.resolve(m[0], from + m.index);
    if (!d || d.block === index.root || result.has(d.label)) continue;
    let kind = d.dataType;
    if (!kind) {
      const suffix = src.slice(d.at + d.label.length, d.at + d.label.length + 180);
      const arg = suffix.match(/^\s*=\s*normalize\s*\(\s*(\w+)\s*\)\s*;/);
      if (arg) {
        const pos = d.at + d.label.length + arg[0].lastIndexOf(arg[1]!);
        kind = index.resolve(arg[1]!, pos)?.dataType ?? '';
      }
    }
    // In WGSL a shorthand constructor without its scalar type isn't a declaration.
    if (wg && /^(vec[234]|mat[234]x[234])$/.test(kind)) kind = '';
    result.set(d.label, kind);
  }
  return result;
}

type Validator = (
  project: Readonly<ShaderProject> | undefined,
  pass: CodeId,
  language: ShaderLanguage,
  source: string,
) => Promise<void>;
let validate: Validator | undefined;
let checkpoint:(()=>Promise<void>)|undefined;
export function configureRefactorCheck(check: Validator,before?:()=>Promise<void>) {
  checkpoint=before;
  validate = check;
}
export function refactor(
  view: EditorView,
  lang: ShaderLanguage,
  project?: Readonly<ShaderProject>,
  pass: CodeId = 'image',
) {
  const state = view.state,
    { from, to } = state.selection.main,
    doc = state.doc.toString(),
    src = mask(doc),
    selection = doc.slice(from, to).trim();
  const v = productDialog('提取与内联 · ' + lang),
    name = input('名称', 'factor'),
    type = input('返回类型', lang === 'wgsl' ? 'f32' : 'float');
  const preview = el('pre'),
    wg = lang === 'wgsl',
    index = state.field(field).index;
  const start =
    Math.max(src.lastIndexOf(';', from - 1), src.lastIndexOf('{', from - 1), src.lastIndexOf('}', from - 1)) + 1;
  const args = el('div');
  const inputs = new Map<string, HTMLInputElement>();
  let next = '',
    isFunction = false;
  const invalidate = () => {
    next = '';
    preview.textContent = '';
    v.error.textContent = '';
  };
  v.body.addEventListener('input', invalidate);
  const generate = (mode: string) => {
    invalidate();
    isFunction = mode === 'fn';
    args.hidden = !isFunction;
    const id = name.field.value.trim(),
      kind = type.field.value.trim();
    if (!selection || /[;{}]/.test(selection)) throw Error('请先选择单个表达式或变量名');
    if (!/^[A-Za-z_]\w*$/.test(id) || index.byName.has(id)) throw Error('请使用未占用的标识符');
    if (!/^[\w<>, ]+$/.test(kind)) throw Error('无效类型');
    if (mode === 'inline') {
      const d = index.resolve(selection, from);
      if (!d || d.body || d.block === index.root) throw Error('请选择一个局部常量');
      const a = Math.max(src.lastIndexOf(';', d.at), src.lastIndexOf('{', d.at), src.lastIndexOf('}', d.at)) + 1,
        b = src.indexOf(';', d.at);
      if (b < 0 || !/^\s*(let|const)\b/.test(src.slice(a, d.at))) throw Error('仅支持 let / const');
      const assignment = src.indexOf('=', d.at);
      if (assignment < 0 || assignment > b) throw Error('没有初始化表达式');
      const value = doc.slice(assignment + 1, b);
      const hits = [...src.matchAll(/\b\w+\b/g)].filter(
        (m) => m.index > b && m[0] === selection && index.resolve(selection, m.index) === d,
      );
      if (hits.length !== 1) throw Error('需要恰好一个引用，避免重复求值');
      const use = hits[0]!.index;
      const between = src.slice(b + 1, use);
      if (/[;{}]/.test(between) || /\b(?:for|while|loop|if)\b/.test(between))
        throw Error('仅在紧接声明的同一基本块内内联，避免更改求值时机');
      next =
        doc.slice(0, a) +
        doc.slice(b + 1, hits[0]!.index) +
        '(' +
        value.trim() +
        ')' +
        doc.slice(hits[0]!.index + selection.length);
    } else if (mode === 'fn') {
      const locals = extractionParameters(src, from, to, index, wg);
      if (!inputs.size)
        for (const [key, kind] of locals) {
          const parameter = input('参数 ' + key, kind);
          parameter.field.placeholder = '请填写类型';
          inputs.set(key, parameter.field);
          args.append(parameter.row);
        }
      for (const [key, field] of inputs) {
        const value = field.value.trim();
        if (!/^[a-zA-Z_][\w<>, ]*$/.test(value)) throw Error('请填写参数 ' + key + ' 的类型，再点击提取函数');
        locals.set(key, value);
      }
      const params = [...locals].map(([k, t]) => (wg ? k + ': ' + t : t + ' ' + k));
      const def =
        (wg ? 'fn' : kind) +
        ' ' +
        id +
        '(' +
        params.join(', ') +
        ')' +
        (wg ? ' -> ' + kind : '') +
        ' { return ' +
        selection +
        '; }\n';
      const header = index.defs.findLast((d) => d.type === 'function' && d.at < from);
      if (!header) throw Error('请在函数内提取');
      const insert = state.doc.lineAt(header.at).from;
      next =
        doc.slice(0, insert) +
        def +
        doc.slice(insert, from) +
        id +
        '(' +
        [...locals.keys()].join(', ') +
        ')' +
        doc.slice(to);
    } else if (mode === 'param') {
      const val = Number(selection);
      if (!Number.isFinite(val) || val < 0 || val > 1) throw Error('请选择 0–1 的数字');
      const params = project ? renderingParameters(project) : [];
      const slot = Array.from({ length: 8 }, (_, i) => i).find((i) => !params.some((p) => p.slot === i));
      if (slot === undefined) throw Error('没有空闲参数槽');
      next = '// @slider ' + id + ' 0 1 ' + val + '\n' + doc.slice(0, from) + 'iParams[' + slot + '].x' + doc.slice(to);
    } else
      next =
        doc.slice(0, start) +
        '\n  ' +
        (wg ? 'let' : kind) +
        ' ' +
        id +
        ' = ' +
        selection +
        ';' +
        doc.slice(start, from) +
        id +
        doc.slice(to);
    preview.textContent = next;
  };
  v.body.append(
    name.row,
    type.row,
    args,
    ...['提取变量', '提取函数', '内联常量', '生成滑块'].map((title, i) =>
      action(title, () => generate(['var', 'fn', 'inline', 'param'][i]!)),
    ),
    preview,
    action('应用预览', async () => {
      if (!next || view.state.doc !== state.doc) throw Error('请重新生成预览');
      if (isFunction) {
        if (!validate) throw Error('编译器尚未就绪');
        const candidate = next;
        v.error.textContent = '正在校验…';
        await validate(project, pass, lang, candidate);
        if (!v.root.open || view.state.doc !== state.doc || candidate !== next) throw Error('请重新生成预览');
      }
      const candidate=next;
      await checkpoint?.();
      if(!v.root.open||view.state.doc!==state.doc||next!==candidate)throw Error('请重新生成预览');
      view.dispatch({ changes: { from: 0, to: doc.length, insert: next }, userEvent: 'input.refactor' });
      v.root.close();
      view.focus();
    }),
  );
}
