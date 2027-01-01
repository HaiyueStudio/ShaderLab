import { codeTabs, passOf, COMMON_SOURCE_FIELDS, SOURCE_FIELDS, type ShaderProject } from './project';
import { languageOf, sourceOf } from '../../shared/dist/domain/sourceLanguage.js';
export const functions: Record<string, string> = {
  mix: 'x, y, weight',
  smoothstep: 'edge0, edge1, x',
  step: 'edge, x',
  clamp: 'x, min, max',
  length: 'v',
  distance: 'a, b',
  normalize: 'v',
  dot: 'a, b',
  reflect: 'incident, normal',
  cross: 'a, b',
  fract: 'x',
  sin: 'angle',
  cos: 'angle',
  atan2: 'y, x',
  abs: 'x',
  pow: 'base, exponent',
  fwidth: 'x',
  dpdx: 'x',
  dpdy: 'x',
  max: 'a, b',
  min: 'a, b',
  textureSample: 'texture, sampler, uv',
  channel0: 'uv',
  channel1: 'uv',
  channel2: 'uv',
  channel3: 'uv',
  vec2f: 'x, y',
  vec3f: 'x, y, z',
  vec4f: 'x, y, z, w',
};
export function clean(src: string) {
  return src.replace(/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\])*"/g, (s) => s.replace(/[^\n]/g, ' '));
}
export function pairs(source: string) {
  const src = clean(source),
    stack: number[] = [],
    map = new Map<number, number>();
  for (let i = 0; i < src.length; i++) {
    if ('({['.includes(src[i]!)) stack.push(i);
    else if (')}]'.includes(src[i]!) && stack.length) {
      const last = stack.at(-1)!;
      if ('({['.indexOf(src[last]!) === ')}]'.indexOf(src[i]!)) {
        stack.pop();
        map.set(last, i);
        map.set(i, last);
      }
    }
  }
  return map;
}
export function outline(src: string) {
  const map = pairs(src);
  return [
    ...clean(src).matchAll(
      /\b(?:fn|function|void|float[234]?|vec[234]|int|bool|half[234]?)\s+(\w+)\s*\(([^){}]*)\)[^;{}]*\{/g,
    ),
  ].map((m) => {
    const brace = m.index! + m[0].length - 1;
    return {
      name: m[1]!,
      args: m[2]!.trim(),
      line: src.slice(0, m.index).split('\n').length,
      start: m.index!,
      brace,
      end: map.get(brace) ?? src.length,
    };
  });
}
export function completions(source: string, at: number, project: ShaderProject) {
  const prefix = source.slice(0, at).match(/\w+$/)?.[0] ?? '';
  const all = clean(source + '\n' + sourceOf(project, 'common'));
  const names = new Map<string, string>();
  for (const m of all.matchAll(
    /\b(?:var(?:<[^>]*>)?|let|const|struct|float[234]?|vec[234][fiu]?|int|bool)\s+(\w+)|\b(\w+)\s*:/g,
  ))
    names.set(m[1] ?? m[2]!, '');
  for (const [key, args] of Object.entries(functions)) names.set(key, args);
  for (const f of outline(all)) names.set(f.name, f.args || ' ');
  for (const v of 'iTime iResolution iMouse iFrame iTimeDelta iDate iPosition iWorldPosition iNormal iUV iCameraPosition iViewDirection iHitPosition mainVertex iModelMatrix iViewMatrix iProjectionMatrix iLocalPosition iWorldNormal iTangent iBitangent iUV1 iVertexColor iMaterialID iSubmeshID iBoundsMin iBoundsMax iSceneDepth iBackDepth iScreenUV iLightDirection iLightColor iHitDistance iPreviousHitPosition iHitVelocity iHover iHitUV iHitNormal iVolumeRange iVolumeRanges iVolumeLayer iVolumeLayerCount iSteps iGesture iPencil iGyro iAudioBands iAudioLevel iBeat iBeatPhase iAccelerometer iOrientation iGravity iTouches iTouchCount iPencilAzimuth audioFFT audioWave'.split(
    ' ',
  ))
    names.set(v, '');
  for (const p of project.parameters ?? [])
    names.set('iParams[' + p.slot + ']' + (p.kind === 'color' ? '.rgb' : '.x'), '');
  return {
    prefix,
    options: [...names]
      .map(([key, args]) => {
        const param = project.parameters?.find((p) => key.startsWith('iParams[' + p.slot + ']'));
        return {
          key,
          label: args ? key + '(' + args + ')' : key + (param ? ' · ' + param.name : ''),
          value: key + (args ? '(|)' : ''),
        };
      })
      .filter((x) => x.label.toLowerCase().includes(prefix.toLowerCase()))
      .sort((a, b) => Number(!a.key.startsWith(prefix)) - Number(!b.key.startsWith(prefix))),
  };
}
export function literal(source: string, pos: number) {
  for (const m of clean(source).matchAll(/(?<![\w.])(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?[fhui]?(?![\w.])/g)) {
    const text = m[0].trim(),
      end = m.index! + text.length;
    if (m.index! <= pos && pos <= end) {
      const suffix = text.match(/[fhui]$/)?.[0] ?? '',
        n = Number(text.slice(0, text.length - suffix.length));
      if (!Number.isFinite(n)) return;
      return { n, start: m.index!, end, suffix, integer: !/[.efh]/i.test(text) };
    }
  }
}
export function projectSearch(project: ShaderProject, needle: string, replacement?: string) {
  if (!needle) throw Error('请输入查找内容');
  const hits = [];
  for (const pass of codeTabs(project)) {
    const source = sourceOf(project, pass),
      lang = languageOf(project, pass);
    if (!source.includes(needle)) continue;
    const parts = source.split(needle);
    hits.push({ pass, count: parts.length - 1, line: parts[0]!.split('\n').length });
    if (replacement !== undefined) {
      const next = parts.join(replacement);
      if (next.length > 100000) throw Error('替换后源码过长');
      if (pass === 'common') project[COMMON_SOURCE_FIELDS[lang]] = next;
      else passOf(project, pass)[SOURCE_FIELDS[lang]] = next;
    }
  }
  return hits;
}
export function remedy(error: string) {
  if (/semicolon|expected.*;|分号/i.test(error)) return '检查标记行及上一条语句末尾是否遗漏分号。';
  if (/uniformity|non.uniform|derivative/i.test(error)) return '将 fwidth 或采样移到分支外，再用 select 选择结果。';
  if (/type|类型|convert/i.test(error)) return '核对左右值及返回类型。WGSL 中请显式转换整数、浮点数与向量。';
  if (/undeclared|unknown|unresolved|未定义/i.test(error)) return '检查拼写和作用域，跨 Pass 函数可以移入 Common。';
  return '先修复第一条报错，再用配对按钮检查括号和函数范围。';
}
