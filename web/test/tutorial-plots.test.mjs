import test from 'node:test';
import assert from 'node:assert/strict';
import { searchTutorials, TUTORIAL_CHAPTERS } from '../dist/tutorialContent.js';
import { diagramSearchText, diagrams } from '../dist/tutorialFormula.js';
import { closest, smooth } from '../dist/tutorialPlots/drawing.js';

test('every tutorial has an interactive formula with reachable defaults and bounds', () => {
  assert.deepEqual(Object.keys(diagrams).sort(), TUTORIAL_CHAPTERS.map((c) => c.id).sort());
  for (const { id } of TUTORIAL_CHAPTERS) {
    const d = diagrams[id];
    assert.ok(d.label && d.min < d.max && d.step > 0 && d.start >= d.min && d.start <= d.max, id);
    for (const v of [d.start, d.max]) {
      const index = (v - d.min) / d.step;
      assert.ok(Math.abs(index - Math.round(index)) < 1e-8, id + ' ' + v);
    }
    if (id !== 'functions') assert.ok(d.explanation.length > 36, id);
  }
});

test('projection clamps at segment endpoints and remains defined for a zero-length segment', () => {
  assert.deepEqual(closest([2, 3], [0, 0], [1, 0]), [1, 0]);
  assert.deepEqual(closest([0.5, 3], [0, 0], [1, 0]), [0.5, 0]);
  assert.deepEqual(closest([5, 1], [2, 3], [2, 3]), [2, 3]);
  assert.deepEqual([-1, 0, 0.25, 0.5, 1, 2].map(smooth), [0, 0, 0.15625, 0.5, 1, 1]);
});

test('worked examples match the displayed distances, transmission and frame-independent motion', () => {
  const p = { line() {}, text() {}, dot() {}, circle() {}, rect() {}, arrow() {}, path() {} };
  const read = (id, v) => diagrams[id].draw(p, v);
  assert.match(read('sdf3d', 0.25), /0.600.*-0.400/);
  assert.match(read('sdf3d', 0.85), /离开.*0.200/);
  for (const count of [1, 6, 24]) assert.match(read('volume-march', count), /16.5%.*0.835/);
  assert.match(read('volume-box', 0), /1.22/);
  assert.match(read('volume-box', 42), /无重叠/);
  assert.match(read('keyboard-movement', 30), /0.60.*0.30/);
  assert.match(read('keyboard-movement', 120), /0.60.*1.20/);
  assert.match(read('sensor-gyro', 5), /1.40/);
  assert.match(read('sensor-gyro', 0), /0.00/);
  assert.match(read('sensor-orientation', -0.15), /0.00/);
  assert.match(read('workflow-profile', 0.5), /1,843,200/);
  assert.equal(read('workflow-loop', 0), read('workflow-loop', 4));
});

test('tutorial searches include diagram explanations and mixed fields', () => {
  for (const [query, id] of [
    ['体积 光程', 'volume-march'],
    ['半亮宽度', 'material-emission'],
    ['锯齿波', 'param-annotations'],
  ])
    assert.ok(
      searchTutorials(query, diagramSearchText).some((chapter) => chapter.id === id),
      query,
    );
});
