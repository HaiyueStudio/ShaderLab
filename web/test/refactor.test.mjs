import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../dist/authoring.js';
import { extractionParameters } from '../dist/codeStructure.js';
import { refactorCheck } from '../dist/refactorCheck.js';
import { translateWgsl } from '../dist/wgsl.js';
import { courseProject } from '../dist/guidedProjects.js';

function args(src, selection, wg = true) {
  const start = src.indexOf(selection);
  return Object.fromEntries(extractionParameters(src, start, start + selection.length, analyze(src), wg));
}
test('extraction distinguishes normalize, constructors and unknown calls in nested scopes', () => {
  const src =
    'fn test(p:vec3<f32>)->f32 {let n=normalize(p);let b=vec2f(0.0);let a=sampleValue(p);{let b:i32=1;return f32(b);}return n.x + b.y + a.x;}';
  assert.deepEqual(args(src, 'n.x + b.y + a.x'), { n: 'vec3<f32>', b: 'vec2f', a: '' });
  assert.deepEqual(args(src, 'f32(b)'), { b: 'i32' });
  assert.deepEqual(args('fn test(p:vec2f)->f32 {let n=normalize(p);return length(n);}', 'length(n)'), { n: 'vec2f' });
  assert.deepEqual(args('fn test(p:vec2f)->f32 {let n=normalize(p.xy);return length(n);}', 'length(n)'), { n: '' });
});
test('GLSL and HLSL/Slang use declared parameter and local types', () => {
  for (const type of ['float3', 'vec3']) {
    const src = 'float f(' + type + ' p){const ' + type + ' n=normalize(p);return dot(n,p);}';
    assert.deepEqual(args(src, 'dot(n,p)', false), { n: type, p: type });
  }
});
test('validate extracted code against a temporary module without publishing broken types', async () => {
  const p = courseProject(0),
    original = structuredClone(p);
  const check = refactorCheck(async () => assert.fail(), translateWgsl);
  const valid =
    'fn factor(n:vec2f)->f32{return length(n);}\nfn mainImage(p:vec2f)->vec4f{let n=normalize(p);return vec4f(factor(n));}';
  await check(p, 'image', 'wgsl', valid);
  await assert.rejects(check(p, 'image', 'wgsl', valid.replace('n:vec2f', 'n:normalize')), /normalize/);
  await assert.rejects(check(p, 'buffer-a', 'wgsl', valid.replace('n:vec2f', 'n:vec3f')));
  await check(
    p,
    'image',
    'glsl',
    'float factor(vec2 n){return length(n);} void mainImage(out vec4 c,in vec2 p){c=vec4(factor(p));}',
  );
  assert.deepEqual(p, original);
});
