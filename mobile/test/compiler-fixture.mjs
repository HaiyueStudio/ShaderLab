import {build} from 'esbuild';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

// Use the same TypeScript sources as mobile/src. No Web build is required.
const outfile = resolve(import.meta.dirname, '../artifacts/compiler-fixture.mjs');
await build({
  stdin: {
    resolveDir:resolve(import.meta.dirname,'../../web/src'),
    contents:`
      export {examples} from './examples.ts';
      export {TUTORIAL_CHAPTERS} from '../../shared/dist/domain/tutorials/tutorialContent.js';
      import {makeTutorialProject} from '../../shared/dist/domain/tutorials/tutorialLabs.js';
      import {createProject} from '../../mobile/src/project.ts';
      export const tutorialProject=id=>makeTutorialProject(id,createProject);
      export {refreshProjectGlsl} from './glslProject.ts';
      export {createSourceConverter} from './sourceConversion.ts';
      export {translateGlsl} from './glsl.ts';
    `,
  },
  bundle:true, platform:'node', format:'esm', outfile,
});
export const {examples,TUTORIAL_CHAPTERS,tutorialProject,refreshProjectGlsl,createSourceConverter,translateGlsl} =
  await import(pathToFileURL(outfile).href);
