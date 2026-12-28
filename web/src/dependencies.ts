import { inspectProject } from "./projectAnalysis.js";
export { inspectProject };
import type { CodeId } from "./model.js";
import { action, input, productElement as el, productDialog, type ProductPorts } from './toolDialog.js';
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
