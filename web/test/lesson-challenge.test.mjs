import test from 'node:test';
import assert from 'node:assert/strict';
import { lessonExperiment } from '../dist/tutorialExperiments.js';
import { lessonChallenge, concepts, diagnosticLesson } from '../dist/lessonChallenge.js';
import { TUTORIAL_CHAPTERS as chapters } from '../dist/tutorialContent.js';
import { tutorialProject } from '../dist/tutorialLabs.js';
import { passOf } from '../dist/model.js';
test('each challenge distinguishes starter and target code and the answer reconstructs its target', () => {
  const errors = [];
  for (const { id } of chapters) {
    const quiz = lessonChallenge(id),
      ex = lessonExperiment(id),
      base = tutorialProject(id);
    assert.equal(quiz.prompt.replace('____', quiz.answer), ex.line(ex.rule.target), id);
    if (
      quiz.verify(passOf(base, quiz.pass).code) ||
      !quiz.verify(passOf(ex.apply(base, ex.rule.target).project, quiz.pass).code)
    )
      errors.push(id);
  }
  assert.deepEqual(errors, []);
  for (const id of Object.values(concepts)) assert.ok(chapters.some((c) => c.id === id));
  assert.equal(diagnosticLesson('invalid derivative'), 'functions');
});
