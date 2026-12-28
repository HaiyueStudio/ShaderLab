import { mask, symbols } from './assist.js';
import { sourceOf } from './sourceLanguage.js';
import { codeTabs, type ShaderProject, type CodeId } from './model.js';
import { action, input, productElement as el, productDialog, type ProductPorts } from './toolDialog.js';
export function inspectProject(project: ShaderProject) {
  const problems: string[] = [],
    assets = new Set<string>(),
    bodies = new Map<string, string>(),
    params = new Set<number>();
  const pages = codeTabs(project).map((id) => {
    const code = sourceOf(project, id),
      text = mask(code);
    const functions = symbols(code)
      .filter((s) => s.type === 'function')
      .map((s) => {
        const start = text.indexOf('{', s.at);
        let end = start,
          depth = 0;
        if (start >= 0)
          do {
            const c = text[end++];
            depth += c === '{' ? 1 : c === '}' ? -1 : 0;
          } while (end < text.length && depth > 0);
        const body = text.slice(start, end),
          compact = body.replace(/\s+/g, ''),
          name = id + '.' + s.label;
        if (compact.length > 30) {
          const previous = bodies.get(compact);
          if (previous) problems.push('重复函数体 ' + previous + ' / ' + name);
          else bodies.set(compact, name);
        }
        return { ...s, body, id };
      });
    const channels = (
      id === 'common'
        ? []
        : id === 'sound'
          ? project.sound.channels
          : (project.passes.find((p) => p.id === id)?.channels ?? [])
    ).flatMap((c, i) => {
      if (c.kind === 'none') {
        if (new RegExp('\\b(?:channel|iChannel)' + i + '\\b').test(text))
          problems.push(id + ' · iChannel' + i + ' 未绑定');
        return [];
      }
      let name: string = c.kind;
      if ('assetId' in c) {
        assets.add(c.assetId);
        const a = project.assets.find((a) => a.id === c.assetId);
        if (!a) problems.push(id + ' · 缺失资源 ' + c.assetId);
        name = a?.name ?? c.assetId;
      }
      if (c.kind === 'buffer') {
        name = c.pass;
        if (!project.passes.some((a) => a.id === name && a.enabled)) problems.push(id + ' · 未启用 ' + name);
      }
      if (c.kind === 'builtin') name = c.texture;
      return ['iChannel' + i + ' → ' + name];
    });
    for (const m of text.matchAll(/\biParams\s*\[\s*(\d+)/g)) {
      const slot = +m[1]!,
        v = project.parameters?.find((v) => v.slot === slot);
      params.add(slot);
      if (!v) problems.push(id + ' · 未定义 iParams[' + slot + ']');
      channels.push('iParams[' + slot + '] → ' + (v?.name ?? '?'));
    }
    return { id, functions, code, text, channels: [...new Set(channels)] };
  });
  for (const asset of project.assets) if (!assets.has(asset.id)) problems.push('未绑定资源 ' + asset.name);
  for (const p of project.parameters ?? [])
    if (!params.has(p.slot) && !project.parameters?.some((v) => v.driver?.slot === p.slot))
      problems.push('未找到直接读取 · ' + p.name);
  return { pages, problems: [...new Set(problems)] };
}
export function dependencies(p: ProductPorts) {
  p.flush();
  const { pages, problems } = inspectProject(p.app.snapshot()),
    view = productDialog('工程依赖与健康检查'),
    summary = el('pre'),
    query = input('查找全部引用', ''),
    refs = el('div');
  const { revision, session } = p.app.state;
  const jump = (id: CodeId, pos: number) => {
    if (revision !== p.app.state.revision || session !== p.app.state.session) throw Error('工程已更改，请重新分析');
    view.root.close();
    p.selectPass?.(id, pos);
  };
  const lookup = () => {
    refs.replaceChildren();
    const value = query.field.value.trim();
    if (!/^[a-zA-Z_]\w*$/.test(value)) return;
    for (const page of pages)
      for (const m of page.text.matchAll(new RegExp('\\b' + value + '\\b', 'g'))) {
        const line = page.code.slice(0, m.index).split('\n').length;
        refs.append(action(page.id + ' · L' + line, () => jump(page.id, m.index!)));
      }
  };
  query.field.oninput = lookup;
  const report = () => (summary.textContent = problems.join('\n') || '未发现明显问题');
  report();
  view.body.append(
    summary,
    query.row,
    refs,
    el('small', '单击函数跳至定义，引用包含同名符号。采样、循环和分支为静态计数。'),
  );
  const all = pages.flatMap((v) => v.functions);
  for (const page of pages) {
    view.body.append(el('h3', page.id), el('div', page.channels.join(' · ')));
    for (const f of page.functions) {
      const row = el('div', '', 'parameter-card'),
        n = (r: RegExp) => f.body.match(r)?.length ?? 0;
      row.append(
        action(f.label, () => jump(page.id, f.at)),
        action('引用', () => {
          query.field.value = f.label;
          lookup();
          query.field.scrollIntoView();
        }),
        el(
          'small',
          '采样 ' +
            n(/\b(?:channel\d|texture\w*|tex2D)\s*\(/g) +
            ' · 循环 ' +
            n(/\b(?:loop|for|while)\b/g) +
            ' · 分支 ' +
            n(/\b(?:if|switch|select)\b|\?/g),
        ),
      );
      const seen = new Set([f]);
      function tree(node: typeof f, parent: HTMLElement) {
        for (const g of all)
          if ((g.id === node.id || g.id === 'common') && new RegExp('\\b' + g.label + '\\s*\\(').test(node.body)) {
            const d = el('details'),
              head = el('summary', '↳ ' + g.id + ' · ' + g.label);
            d.append(
              head,
              action('定义', () => jump(g.id, g.at)),
            );
            parent.append(d);
            if (!seen.has(g) && seen.size < 80) {
              seen.add(g);
              tree(g, d);
            }
          }
      }
      tree(f, row);
      view.body.append(row);
    }
  }
  void (async () => {
    for (const asset of p.app.state.project.assets) {
      if (!view.root.open || asset.kind === 'video') continue;
      for (const src of asset.kind === 'cubemap' ? Object.values(asset.faces) : [asset.dataUrl]) {
        const image = new Image();
        image.src = src;
        try {
          await image.decode();
          if (Math.max(image.width, image.height) > 2048) {
            problems.push('大纹理 ' + asset.name + ' · ' + image.width + '×' + image.height);
            break;
          }
        } catch {
          problems.push('无法解码 ' + asset.name);
          break;
        }
      }
      report();
    }
  })();
}
