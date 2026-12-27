import { mask, symbols, matches, suggestions } from './assist.js';
import { sourceOf } from './sourceLanguage.js';
import type { ShaderProject, ShaderLanguage, CodeId } from './model.js';

const concrete =
  /^(?:[fiu]32|f16|bool|[biud]?vec[234][fiuh]?|mat[234](?:x[234][fh]?)?|(?:float|double|half|uint|int|bool)(?:[234](?:x[234])?)?)$/;
function declaredType(suffix: string, detail: string) {
  const explicit = suffix.match(/^\s*:\s*(\w+(?:\s*<[\w ,]+(?:<[\w ,]+>)?[\w ,]*>)?)/)?.[1];
  if (explicit) return explicit;
  const prefix = detail.match(/^(?:const\s+)?(\w+)\s+/)?.[1];
  if (prefix && concrete.test(prefix)) return prefix;
  // Only constructors are type names. A function call can return anything.
  const ctor = suffix.match(/^\s*=\s*(\w+)(\s*<\s*\w+\s*>)?\s*\(/);
  return ctor && concrete.test(ctor[1]!) ? ctor[1]! + (ctor[2] ?? '') : '';
}

export type Scope = { from: number; to: number; parent?: Scope; fields?: string };
export function analyze(doc: string) {
  const text = mask(doc),
    root: Scope = { from: 0, to: text.length + 1 },
    scopes = [root];
  let scope = root;
  const params: { from: number; to: number; body: Scope }[] = [];
  const parens: number[] = [];
  const loops = new Set<number>();
  let closed = -1;
  for (const hit of text.matchAll(/[(){}]/g)) {
    const at = hit.index!;
    if (hit[0] === '(') {
      if (/\bfor\s*$/.test(text.slice(Math.max(0, at - 80), at))) loops.add(at);
      parens.push(at);
    }
    if (hit[0] === ')') {
      closed = parens.pop() ?? -1;
      if (loops.has(closed) && !/^\s*\{/.test(text.slice(at + 1))) {
        const end = text.indexOf(';', at + 1);
        scopes.push({ parent: scope, from: closed, to: end < 0 ? root.to : end + 1 });
      }
    }
    if (hit[0] === '{') {
      const fields = text.slice(Math.max(0, at - 160), at).match(/\bstruct\s+(\w+)\s*$/)?.[1];
      const loop = loops.has(closed) && !text.slice(closed, at).includes('{');
      scope = { parent: scope, from: loop ? closed : at, to: root.to, ...(fields ? { fields } : {}) };
      scopes.push(scope);
      if (scope.parent === root && closed >= 0 && !fields && !/[{};]/.test(text.slice(closed, at)))
        params.push({ from: closed, to: at, body: scope });
    }
    if (hit[0] === '}' && scope.parent) {
      scope.to = at;
      scope = scope.parent;
    }
  }
  const base = symbols(text);
  const positions = new Set(base.map((d) => d.at));
  for (const hit of text.matchAll(/\b([A-Za-z_]\w*)\s*:\s*([A-Za-z_]\w*)\b/g)) {
    if (!positions.has(hit.index)) base.push({ label: hit[1]!, at: hit.index!, detail: hit[0], type: 'variable' });
  }
  // Declarations and scope boundaries occur in source order. Walk them once.
  const active: Scope[] = [];
  let region = 0,
    parameter = 0;
  const defs = base
    .sort((a, b) => a.at - b.at)
    .map((d) => {
      while (region < scopes.length && scopes[region]!.from <= d.at) active.push(scopes[region++]!);
      while (active.length > 1 && active.at(-1)!.to <= d.at) active.pop();
      while (parameter < params.length && params[parameter]!.to <= d.at) parameter++;
      const fn = params[parameter];
      const body = fn && d.at > fn.from ? fn.body : undefined;
      const block = body ?? active.at(-1)!;
      const suffix = text.slice(d.at + d.label.length, d.at + d.label.length + 90);
      const type = declaredType(suffix, d.detail);
      return { ...d, block, body, dataType: type };
    });
  const byName = new Map<string, typeof defs>();
  for (const d of defs) {
    if (d.block.fields) continue;
    const list = byName.get(d.label);
    if (list) list.push(d);
    else byName.set(d.label, [d]);
  }
  function resolve(name: string, pos: number) {
    if (/\.\s*$/.test(text.slice(Math.max(0, pos - 15), pos))) return;
    return byName
      .get(name)
      ?.findLast(
        (d) => d.at === pos || (d.block.from <= pos && pos < d.block.to && (d.at <= pos || d.block === root || d.body)),
      );
  }
  return { defs, resolve, root, byName };
}

// Keep only the two visible documents and Common. A text edit invalidates that entry,
// while selection changes can reuse it. Never cache per-project channels or parameters.
const recent = new Map<string, ReturnType<typeof analyze>>();
function indexed(doc: string) {
  const old = recent.get(doc);
  if (old) {
    recent.delete(doc);
    recent.set(doc, old);
    return old;
  }
  const value = analyze(doc);
  if (recent.size >= 3) recent.delete(recent.keys().next().value!);
  recent.set(doc, value);
  return value;
}
export function completions(
  doc: string,
  at: number,
  lang: ShaderLanguage,
  project: Readonly<ShaderProject> | undefined,
  pass: CodeId,
) {
  const { defs, resolve, byName } = indexed(doc);
  const object = doc.slice(0, at).match(/(\w+)\.\w*$/)?.[1];
  if (object && object !== 'gpu' && object !== 'Math') {
    const type =
      resolve(object, doc.lastIndexOf(object + '.', at))?.dataType ??
      ({ iResolution: 'vec3', iMouse: 'vec4', iTime: 'float', iGyro: 'vec3', iDate: 'vec4' } as Record<string, string>)[
        object
      ];
    const n = Number(type?.match(/^(?:[biu]?vec|float|half|int|uint)([234])/)?.[1]);
    if (!n)
      return defs
        .filter((d) => d.block.fields && d.block.fields === type)
        .map((d) => ({ label: d.label, type: 'property', detail: d.detail }));
    const labels: string[] = [];
    for (const chars of ['xyzw', 'rgba']) {
      const add = (s: string) => {
        if (s) labels.push(s);
        if (s.length < 4) for (const c of chars.slice(0, n)) add(s + c);
      };
      add('');
    }
    return labels.map((label) => ({ label, type: 'property', detail: type ?? '', boost: 5 - label.length }));
  }
  const visible = [];
  const declared = new Set<string>();
  for (const label of byName.keys()) {
    const d = resolve(label, at);
    if (d) {
      visible.push({ label, at: d.at, type: d.type, detail: d.detail });
      declared.add(label);
    }
  }
  const common = project && pass !== 'common' ? indexed(sourceOf(project, 'common')) : undefined;
  const shared = common?.defs
    .filter((d) => d.block === common.root && !declared.has(d.label))
    .map(({ label, at, type, detail }) => ({ label, at, type, detail }));
  return suggestions(doc, lang, project, pass, visible, shared);
}
export function boundReferences(project: Readonly<ShaderProject>, pass: CodeId, name: string, pos: number) {
  const info = analyze(sourceOf(project, pass)),
    definition = info.resolve(name, pos);
  const owner = definition ? pass : 'common';
  const target = definition ?? analyze(sourceOf(project, 'common')).resolve(name, 0);
  if (!target || /\.\s*$/.test(mask(sourceOf(project, pass)).slice(0, pos))) return [];
  const cache = new Map<CodeId, ReturnType<typeof analyze>>([[pass, info]]);
  return matches(project, name, true).filter((hit) => {
    if (hit.pass !== owner && owner !== 'common') return false;
    const src = sourceOf(project, hit.pass);
    if (/\.\s*$/.test(src.slice(Math.max(0, hit.at - 16), hit.at))) return false;
    if (!cache.has(hit.pass)) cache.set(hit.pass, analyze(src));
    const d = cache.get(hit.pass)!.resolve(name, hit.at);
    return hit.pass === owner ? d?.at === target.at : !d;
  });
}
export function formatShader(doc: string, level = 0) {
  const code = mask(doc);
  const lines: string[] = [];
  let start = 0,
    parens = 0;
  const flush = (end: number) => {
    const line = doc.slice(start, end).trim();
    if (line) lines.push('  '.repeat(Math.min(level, 100)) + line);
    start = end;
  };
  let macro = false;
  for (let i = 0; i < doc.length; i++) {
    const c = code[i];
    if (c === '#') macro = true;
    if (doc[i] === '\n') {
      flush(i);
      start = i + 1;
      macro = macro && doc[i - 1] === '\\';
      continue;
    }
    if (macro) continue;
    if (c === '(') parens++;
    if (c === ')') parens--;
    if (c === '{') {
      flush(i + 1);
      level++;
    }
    if (c === '}') {
      flush(i);
      level = Math.max(0, level - 1);
      if (!/^\s*[,;)]/.test(code.slice(i + 1, i + 8))) flush(i + 1);
    }
    if (c === ';' && !parens) flush(i + 1);
  }
  flush(doc.length);
  return lines.join('\n') + (doc.endsWith('\n') ? '\n' : '');
}
export function formatSelection(text: string) {
  if (!text.trim()) return text;
  const prefix = text.match(/^\s*/)![0],
    suffix = text.match(/\s*$/)![0];
  return prefix + formatShader(text.trim()) + suffix;
}
export function quickFixes(doc: string, lang: ShaderLanguage) {
  const src = mask(doc),
    fixes: { from: number; to: number; insert: string; message: string }[] = [];
  const add = (from: number, to: number, insert: string, message: string) => fixes.push({ from, to, insert, message });
  for (const m of src.matchAll(
    /(?:^|[;{}])\s*(?:return|let|var|const|(?:float|vec)[234]?)\s+[^;{}\n]*?([\w)\]])[ \t]*(?=\n\s*(?:let|var|const|return|})|})/gm,
  )) {
    const at = m.index! + m[0].trimEnd().length;
    if (lang !== 'typescript') add(at, at, ';', '补充分号');
  }
  for (const m of src.matchAll(
    /\b(?:let\s+\w+\s*:\s*(vec[234]f|f32)|(float[234]|vec[234])\s+\w+)\s*=\s*(-?\d+(?:\.\d+)?)[ \t]*;/g,
  )) {
    const value = m[3]!,
      type = m[1] ?? m[2]!,
      at = m.index! + m[0].lastIndexOf(value);
    if (type === 'f32' && value.includes('.')) continue;
    const valueF = value.includes('.') ? value : value + '.0';
    add(at, at + value.length, type === 'f32' ? valueF : type + '(' + valueF + ')', '使用 ' + type + ' 构造值');
  }
  for (const m of src.matchAll(/\b(vec[234]f?|float[234])\(([\d., \t-]+)\)/g)) {
    const count = m[2]!.split(',').length,
      n = Number(m[1]!.match(/\d/)![0]);
    if (count === n - 1 && count > 1) {
      const at = m.index! + m[0].length - 1;
      add(at, at, n === 4 ? ', 1.0' : ', 0.0', '补全向量分量');
    }
  }
  if (lang === 'wgsl') {
    for (const m of src.matchAll(
      /\b(?:let|var|const)\s+\w+\s*:\s*(f32|i32|u32)\s*=\s*(-?(?:\d+\.?\d*|\.\d+)[fiu]?)\s*;/g,
    )) {
      const value = m[2]!,
        type = m[1]!,
        at = m.index + m[0].lastIndexOf(value);
      if ((type === 'f32' ? /[iu]$/ : /[.f]/).test(value))
        add(at, at + value.length, type + '(' + value + ')', '显式转换为 ' + type);
    }
    for (const m of src.matchAll(
      /\b(?:let|var|const)\s+\w+\s*:\s*vec([234])f\s*=\s*(vec([234])f)\s*\(([^()]+)\)\s*;/g,
    )) {
      const args = m[4]!.split(','),
        target = 'vec' + m[1] + 'f';
      if (m[1] !== m[3] && (args.length === +m[1]! || args.length === 1)) {
        const at = m.index + m[0].lastIndexOf(m[2]!);
        add(at, at + m[2]!.length, target, '匹配声明类型 ' + target);
      }
    }
  }
  return fixes;
}
