import { formatShader } from '../../shared/dist/domain/shaderFormatting.js';
import type { ShaderLanguage } from './project';
export function editCode(
  source: string,
  start: number,
  end: number,
  command: string,
  language: ShaderLanguage = 'wgsl',
) {
  const boundary = (offset: number, direction = -1) => {
    const x = Math.max(0, Math.min(source.length, offset));
    return /[\ud800-\udbff]/.test(source.charAt(x - 1)) && /[\udc00-\udfff]/.test(source.charAt(x)) ? x + direction : x;
  };
  const a = boundary(start),
    b = end <= start ? a : Math.max(a, boundary(end, 1)),
    selection = source.slice(a, b);
  const replace = (from: number, to: number, v: string, x: number, y = x) => ({
    source: source.slice(0, from) + v + source.slice(to),
    start: x,
    end: y,
  });
  const move = (x: number) => ({ source, start: boundary(x), end: boundary(x) });
  const left = source.slice(0, a).lastIndexOf('\n') + 1;
  if (command === 'left' || command === 'right') {
    const dir = command === 'left' ? -1 : 1;
    if (a !== b) return move(dir < 0 ? a : b);
    return move(boundary(a + dir, dir));
  }
  if (command === 'up' || command === 'down') {
    const next = source.indexOf('\n', a) + 1,
      prev = source.slice(0, Math.max(0, left - 1)).lastIndexOf('\n') + 1;
    const to = command === 'up' ? prev : next;
    if (command === 'up' ? !left : !next) return move(a);
    return move(Math.min(to + a - left, source.indexOf('\n', to) < 0 ? source.length : source.indexOf('\n', to)));
  }
  if (command === 'format') {
    const s = formatShader(source, language);
    return replace(0, source.length, s, Math.min(s.length, a));
  }
  if (['indent', 'outdent', 'comment'].includes(command)) {
    const e = source.indexOf('\n', b > a ? b - 1 : b),
      right = e < 0 ? source.length : e;
    const lines = source.slice(left, right).split('\n');
    const remove = lines.filter((l) => l.trim()).every((l) => /^\s*\/\//.test(l));
    const block = lines
      .map((l) =>
        command === 'indent'
          ? '  ' + l
          : command === 'outdent'
            ? l.replace(/^(  ?|\t)/, '')
            : remove
              ? l.replace(/^(\s*)\/\/ ?/, '$1')
              : l.replace(/^(\s*)/, '$1// '),
      )
      .join('\n');
    return replace(left, right, block, left, left + block.length);
  }
  const marker = command.indexOf('|');
  if (marker >= 0 && command !== '||') {
    const v = command.slice(0, marker) + selection + command.slice(marker + 1);
    return replace(a, b, v, a + marker, a + marker + selection.length);
  }
  return replace(a, b, command, a + command.length);
}
export function definition(source: string, at: number) {
  const word = (source.slice(0, at).match(/[\w]+$/)?.[0] ?? '') + (source.slice(at).match(/^\w+/)?.[0] ?? '');
  if (!/^[a-zA-Z_]\w*$/.test(word)) return;
  const rows = source.split('\n');
  const re = new RegExp(
    '(?:\\b(?:var(?:<[^>]+>)?|let|const|fn|struct|uniform|float[234]?|vec[234][fiu]?|int|void|bool)\\s+' +
      word +
      '\\b|\\b' +
      word +
      '\\s*:)',
  );
  const index = rows.findIndex((row) => re.test(row.replace(/\/\/.*/, '')));
  return index < 0 ? undefined : { word, line: index + 1, source: rows[index]!.trim() };
}
export const snippets = [
  'mix(|, , )',
  'smoothstep(0.0, 1.0, |)',
  'clamp(|, 0.0, 1.0)',
  'normalize(|)',
  'length(|)',
  'dot(|, )',
  'sin(|)',
  'cos(|)',
  'fract(|)',
  'iTime',
  'iResolution.xy',
  'iMouse.xy',
  'iGyro',
  'iGesture',
  'channel0(|)',
];
