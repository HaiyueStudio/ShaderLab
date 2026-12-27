import test from 'node:test';
import assert from 'node:assert/strict';
import { highlight, hints } from '../dist/diagnosticTools.js';
import { expression, slope } from '../dist/curveMath.js';
import { BatchZip } from '../dist/batchZip.js';
import { exportName } from '../dist/exportName.js';
import { stage } from '../dist/courseStages.js';
import { courses } from '../dist/guidedProjects.js';
import { heatmap, cases } from '../dist/lessonCheck.js';
import { markdown, recommendChapter } from '../dist/learningTools.js';
import { compatibility } from '../dist/hyaCompatibility.js';
import { validateProject } from '../dist/model.js';
test('non-finite, out-of-gamut and negative pixels remain distinct', () => {
  const pixels = new Uint8ClampedArray(16);
  const legend = highlight(new Float32Array([NaN, 0, 0, 1, Infinity, 0, 0, 1, -1, 0, 0, 1, 1.1, 0, 0, 1]), pixels);
  assert.match(legend, /NaN 1.*Inf 1.*< 0 1.*> 1 1/);
  assert.equal(new Set([0, 4, 8, 12].map((i) => pixels.slice(i, i + 3).join())).size, 4);
});
test('performance hints keep source offsets across comments', () => {
  const code = '// channel0(uv);\nchannel0(uv);\nchannel0(uv);\nfor(var i=0;i<128;i++){}';
  assert.deepEqual(
    hints(code).map((x) => x.line),
    [3, 4],
  );
  assert.equal(code.slice(hints(code)[1].at, hints(code)[1].at + 3), 'for');
});
test('archives split before crossing byte and entry limits', () => {
  const z = new BatchZip(10);
  for (let i = 0; i < 5; i++) z.add('file' + i, new Uint8Array(5));
  assert.equal(z.finish().length, 3);
  const many = new BatchZip();
  for (let i = 0; i < 301; i++) many.add('file' + i, new Uint8Array(1));
  assert.equal(many.finish().length, 2);
});
test('custom export names safely expand tokens', () => {
  const spec = { width: 200, height: 100, fps: 60 };
  assert.equal(
    exportName('{name}-{width}x{height}-{fps}-{index}', 'a/b', spec, 2, true, 'Current'),
    'a_b-200x100-60-2',
  );
  assert.equal(exportName('{name}', 'test', spec, 2, true, 'Current'), '2-200x100-test');
});
test('27 standalone tasks have a different starter, valid target and binding', () => {
  for (let i = 0; i < courses.length; i++)
    for (let j = 0; j < 3; j++) {
      const st = stage(i, j);
      assert.ok(st.starter.includes('TODO'));
      assert.notEqual(st.starter, st.reference);
      assert.equal(validateProject(st.project).passes.find((p) => p.id === st.pass).code, st.reference);
    }
  assert.ok(compatibility(stage(6, 1).project, [], []).some((line) => line.includes('buffer-a')));
});
test('expression grammar observes precedence, rejects JS and provides derivative', () => {
  assert.equal(expression('1 - x * 2 + pow(k,2)').at(0.25, 0.5), 0.75);
  assert.equal(expression('smoothstep(0.,1.,.5)').at(0, 0), 0.5);
  assert.ok(Math.abs(slope(expression('x*x').at, 0.75, 0) - 1.5) < 0.00001);
  for (const s of ['window.location', 'x;fetch(x)', 'Math.sin(x)', 'sin(1,2)', '1+', 'x(1)', 'constructor(x)'])
    assert.throws(() => expression(s));
});
test('self check matrix, difference heatmap, recommendation and fenced Markdown', () => {
  assert.equal(new Set(cases.map((x) => x.width)).size, 4);
  assert.deepEqual([...heatmap(Uint8Array.of(0, 0, 0, 10), Uint8Array.of(0, 0, 0, 50))], [160, 30, 40, 255]);
  assert.equal(
    recommendChapter([{ id: 'a', learned: true }, { id: 'b' }, { id: 'c', attempts: 3 }], 'a').chapter.id,
    'c',
  );
  assert.match(
    markdown([
      { chapter: { title: 'UV' }, book: { note: 'tip', clips: [{ time: 'now', pass: 'image', code: '// ```' }] } },
    ]),
    /````wgsl/,
  );
});
