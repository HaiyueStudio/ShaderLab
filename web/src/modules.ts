import { action, input, productDialog, productElement as el, select, type ProductPorts } from './toolDialog.js';
import { languageOf } from './sourceLanguage.js';
type Module = { name: string; code: string; deps: string[] };
const key = 'shaderlab.modules.v1';
const pattern = /^\/\/ @shaderlab-module (\w+)\n([\s\S]*?)^\/\/ @end-module$/gm;
export function linkModules(source: string, items: Module[], names: string[]) {
  const registry = new Map(items.map((x) => [x.name, x])),
    seen = new Set<string>(),
    stack = new Set<string>(),
    blocks: string[] = [];
  const visit = (name: string) => {
    if (seen.has(name)) return;
    if (stack.has(name)) throw Error('模块循环依赖 ' + name);
    const item = registry.get(name);
    if (!item) throw Error('缺少依赖 ' + name);
    stack.add(name);
    for (const dep of item.deps) visit(dep);
    stack.delete(name);
    seen.add(name);
    blocks.push('// @shaderlab-module ' + name + '\n' + item.code.trim() + '\n// @end-module');
  };
  const updated = source.replace(pattern, (block, name: string) => {
    if (!registry.has(name)) return block;
    visit(name);
    return '';
  });
  for (const name of names) visit(name);
  return [...blocks, updated.trim()].filter(Boolean).join('\n\n');
}
export function modules(p: ProductPorts) {
  p.flush();
  const v = productDialog('WGSL 公共函数库'),
    pick = select<string>('本机模块', [], ''),
    name = input('模块名', ''),
    deps = input('依赖模块（逗号分隔）', ''),
    code = el('textarea'),
    preview = el('pre');
  const project = p.app.state.project;
  code.rows = 9;
  code.style.width = '100%';
  code.placeholder = 'fn ...';
  code.value = p.selectedCode?.().text ?? '';
  const read = () => JSON.parse(localStorage.getItem(key) ?? '[]') as Module[];
  const refresh = () => {
    pick.field.replaceChildren(...read().map((x) => new Option(x.name, x.name)));
  };
  refresh();
  const load = () => {
    const item = read().find((x) => x.name === pick.field.value);
    if (item) {
      name.field.value = item.name;
      code.value = item.code;
      deps.field.value = item.deps.join(', ');
    }
  };
  const save = () => {
    const item = {
      name: name.field.value.trim(),
      code: code.value.trim(),
      deps: deps.field.value.split(/[,，\s]+/).filter(Boolean),
    };
    if (
      !/^[a-zA-Z_]\w{0,50}$/.test(item.name) ||
      !item.code ||
      item.code.length > 100000 ||
      /@(?:shaderlab-module|end-module)/.test(item.code)
    )
      throw Error('请填写有效的模块名和函数代码');
    const list = [...read().filter((x) => x.name !== item.name), item];
    linkModules('', list, [item.name]);
    if (read().some((x) => x.name === item.name) && !confirm('更新本机同名模块？')) return;
    localStorage.setItem(key, JSON.stringify(list));
    refresh();
    pick.field.value = item.name;
  };
  const apply = async (add: boolean) => {
    if (p.app.state.project.id !== project.id || languageOf(project, 'common') !== 'wgsl')
      throw Error('请选择当前工程的 WGSL Common');
    const next = linkModules(p.app.state.project.common, read(), add ? [pick.field.value] : []);
    preview.textContent = next;
    if (next === p.app.state.project.common) return;
    if (!confirm('同步至 Common 并替换模块块内的本地编辑？将先创建检查点。')) return;
    await p.app.checkpoint();
    if (!v.root.open) return;
    p.app.setSource('common', next, 'wgsl');
    p.changed();
    p.selectPass?.('common');
    await p.compile();
  };
  v.body.append(
    el('small', '模块保存在本机。依赖按顺序写到 Common，所有引用它的 Pass 一起更新。'),
    pick.row,
    action('载入模块', load),
    name.row,
    deps.row,
    code,
    action('保存到模块库', save),
    action('引用所选及依赖', () => apply(true)),
    action('更新全部已引用模块', () => apply(false)),
    preview,
  );
}
