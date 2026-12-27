import { mask } from './assist.js';
import { languageOf, sourceOf } from './sourceLanguage.js';
import { COMMON_SOURCE_FIELDS, SOURCE_FIELDS, passOf, type CodeId, type ShaderProject } from './model.js';
import { insertCreationFunction, type CreationItem } from '../../shared/dist/domain/creationLibrary.js';
import { renderingParameters } from '../../shared/dist/domain/automation.js';

type Snippet = Extract<CreationItem, { kind: 'function' }>;
function declarations(source: string) {
  const text = mask(source),
    defs = new Map<string, string>();
  const re = /(?:^|[;}])\s*((?:(?:fn|function|[a-zA-Z_]\w*(?:<[^;{}>]+>)?)\s+)([a-zA-Z_]\w*)\s*\([^;{}]*\)[^;{}]*\{)/g;
  for (const m of text.matchAll(re)) {
    const start = m.index + m[0].indexOf(m[1]!);
    let end = m.index + m[0].length,
      depth = 1;
    for (; depth && end < text.length; end++) {
      if (text[end] === '{') depth++;
      if (text[end] === '}') depth--;
    }
    if (!depth && !/^main(Image|Sound)$/.test(m[2]!)) defs.set(m[2]!, source.slice(start, end));
  }
  return defs;
}
export function snippetInfo(project: Readonly<ShaderProject>, pass: CodeId, selection: string) {
  const language = languageOf(project, pass),
    common = pass !== 'common' && languageOf(project, 'common') === language ? sourceOf(project, 'common') : '';
  const defs = declarations(common + '\n' + sourceOf(project, pass));
  const used = declarations(selection),
    helpers = new Map<string, string>(),
    slots = new Set<number>();
  const visit = (src: string) => {
    const text = mask(src);
    for (const m of text.matchAll(/\biParams\s*\[\s*([0-7])u?\s*\]/g)) slots.add(+m[1]!);
    for (const m of text.matchAll(/\b([a-zA-Z_]\w*)\s*\(/g)) {
      const name = m[1]!,
        value = defs.get(name);
      if (!value || used.has(name)) continue;
      used.set(name, value);
      visit(value);
      helpers.set(name, value);
    }
  };
  const inline = !used.size && !/^\s*(struct|alias|enable)\b/.test(selection);
  visit(selection);
  const all = renderingParameters(project);
  for (const slot of slots) {
    const p = all.find((q) => q.slot === slot);
    if (p?.driver) slots.add(p.driver.slot);
    if (p?.visibleIf) slots.add(p.visibleIf.slot);
    p?.control?.slots.forEach((s) => slots.add(s));
  }
  return { inline, helpers: [...helpers.values()].join('\n\n'), parameters: all.filter((p) => slots.has(p.slot)) };
}
export function insertSnippet(project: ShaderProject, pass: CodeId, item: Snippet, from: number, to: number) {
  const lang = languageOf(project, pass),
    content = item.sources[lang],
    source = sourceOf(project, pass);
  if (!content || from < 0 || to > source.length || from > to) throw Error('选区或语言已改变');
  const s = item.snippet!;
  let next = source;
  if (s.inline) next = source.slice(0, from) + content + source.slice(to);
  else next = insertCreationFunction(source, item, lang);
  const existing = declarations((pass === 'common' ? '' : sourceOf(project, 'common')) + '\n' + next);
  const missing = [];
  for (const [name, code] of declarations(s.helpers)) {
    if (existing.has(name)) {
      if (existing.get(name) !== code) throw Error('同名依赖不同 · ' + name);
    } else missing.push(code);
  }
  if (missing.length) next = insertCreationFunction(next, { ...item, sources: { [lang]: missing.join('\n\n') } }, lang);
  if (s.parameters.length) {
    const values = renderingParameters(project);
    for (const p of s.parameters) {
      const taken = values.find((q) => q.slot === p.slot);
      if (!taken) values.push(structuredClone(p));
      else if (taken.name !== p.name || taken.kind !== p.kind) throw Error('参数槽位冲突 · iParams[' + p.slot + ']');
    }
    project.parameters = values;
  }
  if (pass === 'common') project[COMMON_SOURCE_FIELDS[lang]] = next;
  else passOf(project, pass)[SOURCE_FIELDS[lang]] = next;
}
