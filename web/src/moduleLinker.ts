export type Module = { name: string; code: string; deps: string[] };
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
