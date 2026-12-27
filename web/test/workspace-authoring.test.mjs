import test from 'node:test';
import assert from 'node:assert/strict';
import { literalAt } from '../dist/numericDrag.js';
import { literalColors } from '../dist/assist.js';
import { quickFixes } from '../dist/authoring.js';
import { visible, sliderPosition, sliderValue } from '../dist/parameterDisplay.js';
import { snippetInfo, insertSnippet } from '../dist/snippets.js';
import { courseProject } from '../dist/guidedProjects.js';
import { validateProject, createProject } from '../dist/model.js';
import { ShaderApplication } from '../../shared/dist/application/application.js';
import { validateCreation } from '../../shared/dist/domain/creationLibrary.js';

test('drag respects comments, identifiers, exponents, negative values and unsigned literals', () => {
  assert.equal(literalAt('vec3f', 3), undefined);
  assert.equal(literalAt('/* 0.5 */', 4), undefined);
  assert.equal(literalAt('let x=-0.25f;', 9).at(40, false), '-0.24f');
  assert.equal(literalAt('0u', 0).at(-40, false), '0u');
  assert.equal(literalAt('1e-2', 2).at(40, true), '0.0101');
  assert.equal(literalAt('a-1.0', 2).at(-800, false), ' -1.0');
});
test('a long gesture undoes independently from adjacent typing', () => {
  let time = 0;
  const app = new ShaderApplication({
    ids: { next: () => crypto.randomUUID() },
    clock: { nowISO: () => new Date(time).toISOString() },
  });
  for (const [s, g] of [
    ['a', true],
    ['b', 41],
    ['c', 41],
    ['d', 42],
    ['e', true],
  ]) {
    if (s === 'c') time += 4000;
    app.setSource('image', s, 'wgsl', g);
  }
  for (const s of ['d', 'c', 'a']) {
    app.replayProject();
    assert.equal(app.snapshot().passes[4].code, s);
  }
  app.dispose();
});
test('vector swatches preserve alpha, ignore comments and reject HDR literals', () => {
  const s = 'vec4<f32>(1., .5, 0.25f, a) // vec3f(1,0,0)\nfloat3(2.,.2,.1)\nhalf3(.0h,.5h,1.0h)';
  const marks = literalColors(s);
  assert.deepEqual(
    marks.map((m) => m.value),
    ['#ff8040', '#0080ff'],
  );
  assert.equal(marks[0].text, '1., .5, 0.25f');
});
test('type mismatches offer explicit repairs', () => {
  const f = quickFixes('let x:f32=2u; let tint:vec3f=vec2f(1.,2.,3.);', 'wgsl');
  assert.ok(f.some((v) => v.insert === 'f32(2u)'));
  assert.ok(f.some((v) => v.insert === 'vec3f'));
});
test('visibility and nonlinear mappings preserve shader values and project format', () => {
  const p = courseProject(8),
    x = p.parameters[0];
  p.parameters.push({ slot: 2, name: 'Enable', kind: 'bool', value: true, initial: true });
  x.visibleIf = { slot: 2, value: false };
  x.unit = 'px';
  x.mapping = 'square';
  assert.equal(visible(x, p.parameters), false);
  for (const mode of ['square', 'sqrt']) {
    x.mapping = mode;
    validateProject(p);
    for (const v of [x.min, 0.24, x.max]) assert.equal(sliderValue(x, sliderPosition(x, v)), v);
  }
  x.visibleIf.slot = 0;
  assert.throws(() => validateProject(p));
});
test('snippet includes transitive helpers and parameters with conflict checks', () => {
  const p = courseProject(8),
    code = 'radius(p)';
  p.common = 'fn scale(x:f32)->f32{return x*iParams[0].x;}';
  p.passes[4].code =
    'fn radius(p:vec2f)->f32{return scale(length(p));}\nfn mainImage(p:vec2f)->vec4f{return vec4f(radius(p));}';
  const snippet = snippetInfo(p, 'image', code);
  assert.deepEqual(
    snippet.parameters.map((q) => q.slot),
    [0],
  );
  assert.match(snippet.helpers, /fn scale.*\s+fn radius/);
  const item = validateCreation({
    id: crypto.randomUUID(),
    kind: 'function',
    updatedAt: p.updatedAt,
    description: '',
    name: 'test',
    tags: [],
    favorite: true,
    sources: { wgsl: code },
    snippet,
  });
  const q = createProject();
  q.passes[4].code = 'fn mainImage(p:vec2f)->vec4f{return vec4f(1.0);}';
  const at = q.passes[4].code.indexOf('1.0');
  insertSnippet(q, 'image', item, at, at + 3);
  assert.match(q.passes[4].code, /vec4f\(radius\(p\)\)/);
  assert.equal(q.parameters[0].name, 'Radius');
  validateProject(q);
  q.parameters[0].name = 'Occupied';
  const second = q.passes[4].code.lastIndexOf(code);
  assert.throws(() => insertSnippet(q, 'image', item, second, second + code.length), /冲突/);
});

test('scene changes during an in-flight draft still trigger a second write', async () => {
  const app = new ShaderApplication({
    ids: { next: () => crypto.randomUUID() },
    clock: { nowISO: () => new Date().toISOString() },
  });
  let writes = 0;
  app.connect({
    projects: {
      async saveDraft() {
        if (++writes === 1) app.markModified();
      },
    },
  });
  app.markModified();
  await app.saveDraft();
  await app.saveDraft();
  await app.saveDraft();
  assert.equal(writes, 2);
  app.dispose();
});
