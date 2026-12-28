import { sourceOf } from './sourceLanguage.js';
import { codeTabs, CUBE_FACES, type ShaderProject, type TextureAsset } from './model.js';
// Preserve source offsets, including inside nested WGSL block comments.
export function mask(code: string) {
  const token = /\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\*/g;
  const delimiter = /\/\*|\*\//g;
  const parts: string[] = [];
  let start = 0;
  for (let hit; (hit = token.exec(code));) {
    if (hit[0] === '/*') {
      delimiter.lastIndex = token.lastIndex;
      let depth = 1;
      while (depth) {
        const edge = delimiter.exec(code);
        if (!edge) break;
        depth += edge[0] === '/*' ? 1 : -1;
      }
      token.lastIndex = depth ? code.length : delimiter.lastIndex;
    }
    parts.push(code.slice(start, hit.index), code.slice(hit.index, token.lastIndex).replace(/[^\n]/g, ' '));
    start = token.lastIndex;
  }
  return parts.join('') + code.slice(start);
}
export function symbols(code: string) {
  const source = mask(code),
    out: { label: string; at: number; detail: string; type: string }[] = [];
  const pattern =
    /\b(fn|function|struct|const(?!\s+\w+\s+\w+)|var|let|override|void|(?:bool|int|uint|float|double|half)(?:[234](?:x[234])?)?|[biud]?vec[234][fiuh]?|mat[234](?:x[234][fh]?)?|[fiu]32|f16)\s+(?:<[^>\n]+>\s*)?([A-Za-z_]\w*)|([a-zA-Z_]\w*)\s*:\s*(?:vec[234]\w*|[fiu]32|bool|number)\b/g;
  for (const m of source.matchAll(pattern)) {
    const label = m[2] ?? m[3]!,
      at = m.index! + (m[2] ? m[0].lastIndexOf(label) : 0),
      detail = source
        .slice(m.index!)
        .split(/[;{\n]/, 1)[0]!
        .trim()
        .slice(0, 150);
    out.push({
      label,
      at,
      detail,
      type:
        m[1] === 'struct'
          ? 'class'
          : source
                .slice(at + label.length)
                .trimStart()
                .startsWith('(')
            ? 'function'
            : 'variable',
    });
  }
  return out;
}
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
export const urls = (a: TextureAsset) => (a.kind === 'cubemap' ? CUBE_FACES.map((face) => a.faces[face]) : [a.dataUrl]);
export function references(project: Readonly<ShaderProject>, id: string) {
  return [...project.passes, project.sound].flatMap((pass) =>
    pass.channels.flatMap((c, i) => ('assetId' in c && c.assetId === id ? [pass.id + ' · iChannel' + i] : [])),
  );
}
export function compactAssets(project: ShaderProject, duplicates: boolean) {
  const kept: TextureAsset[] = [];
  for (const a of project.assets) {
    if (!duplicates && !references(project, a.id).length) continue;
    const match =
      duplicates &&
      kept.find((b) => (a.kind ?? 'image') === (b.kind ?? 'image') && urls(a).every((v, i) => v === urls(b)[i]));
    if (!match) kept.push(a);
    else
      for (const pass of [...project.passes, project.sound])
        for (const c of pass.channels) if ('assetId' in c && c.assetId === a.id) c.assetId = match.id;
  }
  project.assets = kept;
}
