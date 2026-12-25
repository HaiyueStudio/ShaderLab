import { code, bufferSources } from '../../shared/dist/domain/tutorials/tutorialSources.js';
import { advancedById } from '../../shared/dist/domain/tutorials/advanced.js';
import { sourceExcerpt } from './tutorialSteps.js';
import { passOf, type ShaderProject } from './model.js';

// Use a uniform while dragging and materialize ordinary WGSL literals for editing/export.
// Integer loop bounds and declarations must stay compile-time constants.
type Edit = { source: string; replacement: string };
type Rule = {
  start: number;
  target: number;
  min: number;
  max: number;
  step: number;
  uniform: boolean;
  changes: (v: string) => Edit[];
  choices?: [string, string];
};
function numberRule(
  pattern: string,
  start: number,
  target: number,
  step = 0.01,
  min = Math.min(start, target),
  max = Math.max(start, target),
  uniform = true,
  literal = decimal(start),
): Rule {
  const fill = (value: string) => pattern.replaceAll('$', value);
  return { start, target, min, max, step, uniform, changes: (v) => [{ source: fill(literal), replacement: fill(v) }] };
}
function integer(
  pattern: string,
  start: number,
  target: number,
  min = Math.min(start, target),
  max = Math.max(start, target),
  denominator?: string,
): Rule {
  const patterns = denominator ? [pattern, denominator] : [pattern];
  return {
    start,
    target,
    min,
    max,
    step: 1,
    uniform: false,
    changes: (v) => patterns.map((p) => ({ source: p.replace('$', String(start)), replacement: p.replace('$', v) })),
  };
}
function choice(pair: [string, string], labels = pair, ...extra: [string, string][]): Rule {
  return {
    start: 0,
    target: 1,
    min: 0,
    max: 1,
    step: 1,
    uniform: false,
    choices: labels,
    changes: (v) => [pair, ...extra].map(([source, other]) => ({ source, replacement: v === '1' ? other : source })),
  };
}
function decimal(n: number) {
  return Number.isInteger(n) ? n.toFixed(1) : String(n);
}
const n = numberRule;
const offset = n('sdCircle(p-vec2f($,0.0)', 0.25, 0.75);
const rules: Record<string, Rule> = {
  pixels: n('vec4f($,0.55', 0.12, 0.8, 0.01, 0, 1),
  coordinates: n('uv,$,1.0', 0.25, 0, 0.01, 0, 1),
  color: choice(['uv.x', 'uv.y']),
  functions: n('sin(p.x*$)', 4, 12, 0.1, 1, 16),
  circle: n('length(p)-$;', 0.5, 0.7, 0.01, 0.1, 0.95),
  ellipse: choice(['vec2f(0.75,0.35)', 'vec2f(0.6,0.6)']),
  segments: n('vec2f(0.6,$)', 0.4, -0.3, 0.01, -0.8, 0.8),
  curves: n('cos($*angle)', 5, 7, 1, 3, 12),
  sdf: n('d * $)', 62.83185, 31.415925, 0.000025),
  'circle-distance': choice(['vec2f(0.88,0.38)', 'vec2f(0.7,0.0)']),
  'plane-distance': n('dot(p,normal)-$', 0.15, 0.4),
  primitives: choice(['vec2f(0.65,0.38)', 'vec2f(0.4,0.4)']),
  'rounded-box': n('0.38),$)', 0.15, 0, 0.01, 0, 0.3),
  'capsule-distance': n('0.25))-$', 0.18, 0.08),
  'triangle-distance': n('sdPolygon(p,3,$)', 0.7, 0.45),
  'polygon-distance': integer('sdPolygon(p,$,', 6, 12, 3, 16),
  'star-distance': n('select(0.65, $,', 0.29, 0.5),
  'ellipse-distance': integer('j < $;', 64, 16, 8, 96, '/ $.0;'),
  'arc-distance': n('0.52,$,0.07', 2.2, 1.2),
  transforms: n('let scale = $;', 1.25, 0.75),
  boolean: offset,
  intersection: n('sdCircle(p-vec2f($,0.0)', 0.25, 0.6),
  difference: choice(['max(a,-b)', 'max(b,-a)']),
  smooth: n('smoothUnion(a,b,$)', 0.28, 0.06),
  patterns: n('vec2f($,0.44)', 0.62, 0.8),
  noise: integer('NOISE_SEED: u32 = $u', 17, 29),
  'noise-1d-linear': n('(p.x+2.0)*$', 3, 6),
  'noise-1d-smooth': choice(['f*f*(3.0-2.0*f)', 'f']),
  'noise-2d': n('p*$', 4, 8),
  'noise-fbm': integer('octave<$;', 4, 1, 1, 6),
  'noise-heightmap': n('h*$', 12, 6),
  'noise-3d': n('iTime*$', 0.25, 0.75),
  'noise-fbm3d': n('amplitude *= $', 0.5, 0.7),
  warp: n('p+$*(field', 0.5, 0),
  rays: n('vec3f(p,-$)', 1.8, 1),
  sdf3d: n('sceneDistance(vec3f(p,$))', 0.25, 0.55),
  march: n('distance < $', 0.001, 0.02, 0.001),
  'sphere-distance': n('0.58,0.0))-$', 0.17, 0.25),
  'box-distance-3d': choice(['vec3f(0.35)', 'vec3f(0.35,0.6,0.2)']),
  'torus-distance': n('0.37,$)', 0.1, 0.18, 0.01, 0.1, 0.18, true, '0.10'),
  'cylinder-distance': n('0.17,$)', 0.43, 0.65),
  'extrusion-distance': n('0.65,0.0),$)', 0.13, 0.4),
  normals: n('let e = $;', 0.001, 0.05, 0.001),
  'volume-sphere': n('EXTINCTION: f32 = $;', 1.2, 0.4, 0.01, 0.4, 2.4, false),
  'volume-box': n('let yaw = $;', -0.55, -1),
  'volume-march': integer('VOLUME_STEPS: i32 = $;', 64, 16, 16, 128),
  'voxel-height': n('3.0+$*fbm2', 18, 8),
  'voxel-caves': n('CAVE_THRESHOLD: f32 = $;', 0.46, 0.35, 0.01, 0.35, 0.55, false),
  lighting: n('0.0),$);', 48, 12, 1),
  shadows: n('visibility,$*d/t', 12, 5),
  occlusion: n('f32(j)*$', 0.06, 0.12),
  reflection: n('0.0),$);', 64, 16, 1),
  animation: n('sin(iTime*$)', 1.5, 3),
  textures: n('length(p-center)-$', 0.65, 0.35),
  'mouse-position': choice(
    ['(2.0*iMouse.xy-iResolution.xy)/iResolution.y', 'iMouse.xy/iResolution.xy'],
    ['居中等比', '归一化 UV'],
  ),
  'mouse-drag': n('origin,center)-$', 0.006, 0.02, 0.001),
  'keyboard-held': n('keyDirection()*$', 0.4, 0.15),
  'keyboard-toggle': choice(['keyState(32u,2u)', 'keyState(32u,0u)'], ['按下切换', '按住生效']),
  'keyboard-movement': n('keyDirection()*$*iTimeDelta', 0.6, 1.2),
  interaction: choice(['65u', '48u'], ['A–Z', '0–9'], ['90u', '57u']),
  feedback: n('exp(-$*iTimeDelta)', 1.4, 4),
  atmosphere: n('exp(-$*hitInfo.x)', 0.12, 0.15, 0.001),
  glow: { ...n('', 1, 2), changes: (v) => [{ source: '*emission*', replacement: '*emission*' + v + '*' }] },
  scene: n('angle = $*sin', 0.25, 0.5),
  performance: integer('j < $;', 80, 40, 40, 80, 'hitInfo.y/$.0'),
};
export function lessonExperiment(id: string) {
  const lab = advancedById.get(id);
  const rule = lab ? n('let amount = $;', lab.start, lab.target, lab.step) : rules[id]!;
  const pass = id === 'keyboard-movement' || id === 'feedback' ? 'buffer-a' : 'image';
  function line(value: number) {
    const source = pass === 'image' ? code[id]! : bufferSources[id]!;
    const edits = rule.changes(rule.uniform || rule.step < 1 ? decimal(value) : String(value));
    const anchor = edits[0]!.source;
    let text = sourceExcerpt(source, id === 'functions' ? [anchor, 'let mask ='] : anchor);
    if (value !== rule.start) for (const edit of edits) text = text.replaceAll(edit.source, edit.replacement);
    return text.trim();
  }
  function apply(project: ShaderProject, value: number, live = false) {
    const result = structuredClone(project),
      shader = passOf(result, pass);
    const dynamic = live && rule.uniform;
    if (dynamic)
      result.parameters = [
        ...(result.parameters ?? []),
        {
          name: 'Lesson',
          slot: 7,
          kind: 'float',
          value,
          initial: rule.start,
          min: rule.min,
          max: rule.max,
          step: rule.step,
        },
      ];
    const edits = rule.changes(
      dynamic ? 'iParams[7].x' : rule.uniform || rule.step < 1 ? decimal(value) : String(value),
    );
    if (!live && value === rule.start) return { project: result, line: line(value) };
    for (const { source, replacement } of edits) {
      if (!shader.code.includes(source)) throw Error('实验代码与示例不匹配 · ' + id + ' ' + source);
      shader.code = shader.code.replaceAll(source, replacement);
    }
    return { project: result, line: line(value) };
  }
  return { rule, pass, apply, line } as const;
}
