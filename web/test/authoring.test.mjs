import test from 'node:test';
import assert from 'node:assert/strict';
import { boundReferences, completions, quickFixes, formatShader } from '../dist/authoring.js';
import { createProject } from '../dist/model.js';
test('rename resolves locals, arguments, shadowing and member names', () => {
  const p = createProject(),
    src =
      'fn first(gain:f32)->f32{let a=gain;{let gain=1.;x.gain=gain;}return gain;} fn other()->f32{let gain=2.;return gain;}';
  p.passes[4].code = src;
  assert.equal(boundReferences(p, 'image', 'gain', src.indexOf('gain')).length, 3);
  assert.equal(boundReferences(p, 'image', 'gain', src.lastIndexOf('gain')).length, 2);
});
test('type completion, quick fixes and formatting', () => {
  for (const [text, yes, no] of [
    ['let uv=vec2f(1.); uv.', 'yx', 'z'],
    ['struct Foo { color: vec4f, } var pixel: Foo;pixel.', 'color', 'xyz'],
  ]) {
    const items = completions(text, text.length, 'wgsl', undefined, 'image').map((x) => x.label);
    assert.ok(items.includes(yes));
    assert.ok(!items.includes(no));
  }
  assert.ok(quickFixes('fn f(){let a=vec3f(1.,2.)\n}', 'wgsl').length >= 2);
  assert.match(formatShader('void main(){float a=2.;}'), /\n  float a=2.;\n/);
});

test('rename confines for variables and formatting preserves selection boundaries', async () => {
  const { formatSelection } = await import('../dist/authoring.js');
  const p = createProject(),
    src = 'fn f(index:i32)->i32{for(var index=0;index<3;index++){}return index;}';
  p.passes[4].code = src;
  assert.deepEqual(
    boundReferences(p, 'image', 'index', src.lastIndexOf('index')).map((x) => x.at),
    [src.indexOf('index'), src.lastIndexOf('index')],
  );
  assert.equal('let' + formatSelection(' color = 0.2;'), 'let color = 0.2;');
});

test('cached declarations follow the cursor, shadowing, edits, and current project inputs', () => {
  const p = createProject();
  p.common = 'fn helper()->f32 {let hidden=1.;return hidden;}';
  const text = 'fn a(local:vec2f)->f32{let value=local.x;return value;} fn b(local:vec3f)->f32{return local.z;}';
  const options = (doc, pos) => completions(doc, pos, 'wgsl', p, 'image');
  const first = options(text, text.indexOf('return'));
  assert.equal(first.filter((d) => d.label === 'local').length, 1);
  assert.ok(first.some((d) => d.label === 'helper'));
  assert.ok(first.some((d) => d.label === 'value'));
  assert.ok(!first.some((d) => d.label === 'hidden'));
  p.common = 'fn changed()->f32{return 1.;}';
  p.passes[4].channels[0] = { kind: 'builtin', texture: 'noise-small' };
  const second = options(text, text.lastIndexOf('return'));
  assert.ok(!second.some((d) => d.label === 'helper' || d.label === 'value'));
  assert.ok(second.some((d) => d.label === 'changed'));
  assert.equal(second.find((d) => d.label === 'iChannel0').detail, 'noise-small');
  const fields = (doc, pos) => options(doc, pos).map((x) => x.label);
  const at = text.lastIndexOf('local.') + 6;
  assert.ok(fields(text, at).includes('z'));
  assert.ok(!fields(text.replace('vec3f', 'vec2f'), at).includes('z'));
  assert.ok(fields(text, at).includes('z'));
});
test('large document completion keeps all declarations on repeated queries', () => {
  const text = Array.from({ length: 2000 }, (_, i) => 'let n' + i + ':f32=1.;').join('\n');
  for (const pos of [text.length, text.length - 8, text.length]) {
    const names = completions(text, pos, 'wgsl', undefined, 'image').filter((x) => /^n\d+$/.test(x.label));
    assert.equal(names.length, 2000);
  }
});
