import { lessonExperiment } from './tutorialExperiments.js';

const normalize = (s: string) => s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '').replace(/\s+/g, '');
export function lessonChallenge(id: string) {
  const ex = lessonExperiment(id),
    { start, target } = ex.rule;
  const before = ex.line(start),
    after = ex.line(target);
  const re = /[a-z_]\w*|\d+(?:\.\d+)?|[^\s]/gi;
  const base = before.match(re) ?? [],
    tokens = Array.from(after.matchAll(re));
  const gap = tokens.find((v, i) => base[i] !== v[0]) ?? tokens.at(-1)!;
  const prompt = after.slice(0, gap.index) + '____' + after.slice(gap.index + gap[0].length);
  const expected = after
    .split('\n')
    .map(normalize)
    .filter((line) => line && !normalize(before).includes(line));
  return {
    prompt,
    answer: gap[0],
    pass: ex.pass,
    verify(source: string) {
      const text = normalize(source);
      return expected.length > 0 && expected.every((part) => text.includes(part));
    },
  };
}
export const concepts: Record<string, string> = {
  mix: 'color',
  step: 'functions',
  smoothstep: 'functions',
  fwidth: 'functions',
  fract: 'transforms',
  floor: 'patterns',
  length: 'circle',
  dot: 'plane-distance',
  clamp: 'segments',
  min: 'boolean',
  max: 'intersection',
  reflect: 'reflection',
  normalize: 'normals',
  textureSample: 'textures',
  sin: 'animation',
  pow: 'lighting',
};
export function diagnosticLesson(message: string) {
  if (/derivative|dpdx|dpdy|fwidth|uniform control flow|导数/i.test(message)) return 'functions';
  if (/normalize|normal vector|法线/i.test(message))return 'normals';
  if (/reflect|反射/i.test(message))return 'reflection';
  if (/sin\b|cos\b|iTime|动画/i.test(message))return 'animation';
  if (/smoothstep|\bmix\b|\bclamp\b/i.test(message))return 'functions';
  if (/texture|sampler|纹理|采样/i.test(message)) return 'textures';
  if (/channel|pass|反馈|通道/i.test(message)) return 'workflow-passes';
  if (/vector|vec[234]|swizzle|component|分量/i.test(message)) return 'coordinates';
  if (/type|semicolon|expected|return|类型|分号/i.test(message)) return 'pixels';
  return 'workflow-debug';
}
