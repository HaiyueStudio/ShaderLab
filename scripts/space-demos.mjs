import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createExampleContribution } from '../shared/dist/domain/exampleCatalog.js';
import { spatialExamples } from '../web/dist/spatialExamples.js';
import { showcase } from '../web/dist/showcase.js';

const base = resolve(import.meta.dirname, '..');
const ids = new Set(showcase.map(([name]) => 'space-' + name));
for (const { project, id, category } of spatialExamples()) {
  if (!ids.has(id)) continue;
  const updatedAt = ['space-singularity', 'space-magma', 'space-nebula'].includes(id) ? '2027-01-01' : '2026-12-31';
  project.updatedAt = updatedAt + 'T00:00:00.000Z';
  const { filename, text } = createExampleContribution(project, { author: 'HaiyueStudio', category, updatedAt });
  const path = resolve(base, 'web/examples/contributions', filename);
  if (process.argv.includes('--check')) {
    if (readFileSync(path, 'utf8').replaceAll('\r', '') !== text) throw Error('Outdated demo ' + id);
  } else {
    writeFileSync(path, text);
    copyFileSync(
      resolve(base, 'mobile/artifacts/gpu', id + '.png'),
      resolve(base, 'mobile/resources/gallery', id + '.png'),
    );
  }
}
console.log(ids.size + ' spatial projects');
