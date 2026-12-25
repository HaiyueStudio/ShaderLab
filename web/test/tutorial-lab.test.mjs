import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { parseWgsl, validate } from 'naga-wasm';
import { wrapShader } from '../dist/shaders.js';
import { TUTORIAL_CHAPTERS, searchTutorials } from '../dist/tutorialContent.js';
import { tutorialProject } from '../dist/tutorialLabs.js';
import { stepSource, lessonStep } from '../dist/tutorialSteps.js';
import { lessonExperiment } from '../dist/tutorialExperiments.js';
import { practiceForChapter } from '../../shared/dist/domain/learning.js';
import { PRACTICE_CHALLENGES } from '../../shared/dist/domain/practice.js';

test('search includes source, formulas and both passes', () => {
  for (const query of ['smoothstep', 'fwidth', 'iResolution', 'iTimeDelta', 'keyDirection']) {
    const results = searchTutorials(query);
    for (const { id } of TUTORIAL_CHAPTERS) {
      if (tutorialProject(id).passes.some((p) => p.enabled && p.code.includes(query)))
        assert.ok(
          results.some((c) => c.id === id),
          id + ' ' + query,
        );
    }
  }
  assert.equal(practiceForChapter('keyboard-movement'), undefined);
  assert.equal(practiceForChapter('mouse-drag'), undefined);
  assert.equal(practiceForChapter('curves'), 'flower');
});

for (const { id, steps } of TUTORIAL_CHAPTERS)
  test('tutorial experiments and intermediate WGSL · ' + id, () => {
    assert.ok(existsSync(new URL('../assets/tutorial/' + id + '.webp', import.meta.url)));
    const challenge = practiceForChapter(id);
    if (challenge) assert.ok(PRACTICE_CHALLENGES.some((p) => p.id === challenge));
    const project = tutorialProject(id),
      original = JSON.stringify(project),
      experiment = lessonExperiment(id);
    assert.equal(experiment.line(experiment.rule.start), experiment.apply(project, experiment.rule.start).line);
    const outputs = steps.map((_, i) => lessonStep(project, id, i));
    for (const [i, output] of outputs.entries()) {
      const { pass, source, line } = stepSource(id, i);
      assert.equal(output.project.passes.find((p) => p.id === pass).code, source);
      assert.ok(source.includes(line));
    }
    assert.equal(new Set(outputs.map((o) => o.line)).size, 3);
    assert.deepEqual(outputs[2].project, project);
    for (const live of [false, true]) {
      const changed = experiment.apply(project, experiment.rule.target, live);
      assert.deepEqual(changed.project.parameters?.filter((p) => p.slot !== 7) ?? [], project.parameters ?? []);
      if (!live) assert.ok(changed.project.passes.find((p) => p.id === experiment.pass).code.includes(changed.line));
      outputs.push(changed);
    }
    for (const output of outputs) {
      for (const pass of output.project.passes.filter((p) => p.enabled)) {
        let module, info;
        try {
          module = parseWgsl(wrapShader(pass, '').code);
          info = validate(module);
        } catch (error) {
          assert.fail(output.line + ' ' + String(error));
        } finally {
          info?.free();
          module?.free();
        }
      }
    }
    assert.equal(JSON.stringify(project), original);
  });

test('advanced lessons preserve controls, keys, intermediate buffers and independent projects', () => {
  const vec = tutorialProject('param-vector');
  assert.deepEqual(vec.parameters[0].control.slots, [0, 1]);
  assert.deepEqual(
    tutorialProject('param-annotations').parameters.map((p) => p.kind),
    ['float', 'color', 'bool'],
  );
  const timeline = tutorialProject('param-keyframes').parameters[0].keys;
  assert.deepEqual(
    timeline.map((k) => k.time),
    [0, 1, 2],
  );
  timeline[1].value = 0;
  assert.equal(tutorialProject('param-keyframes').parameters[0].keys[1].value, 0.85);
  assert.equal(tutorialProject('param-easing').parameters[0].keys[0].ease, 'smooth');
  const multi = tutorialProject('workflow-passes');
  assert.equal(multi.passes[0].enabled, true);
  assert.equal(multi.passes[4].channels[0].pass, 'buffer-a');
  assert.ok(searchTutorials('42.0*length').some((c) => c.id === 'workflow-passes'));
  for (const term of ['iGyro', 'audioFFT', 'iAccelerometer', 'iOrientation', 'iAudioBands', 'HYA', 'GLB', 'HDR'])
    assert.ok(
      searchTutorials(term).some((c) => c.stage >= 8),
      term,
    );
});
