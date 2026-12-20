import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const web = resolve(root, 'web');
const target = process.argv[2];
if (!['shared', 'types', 'web', 'app'].includes(target)) {
  throw new Error('Expected build target: shared, types, web or app.');
}

// Keep one npm process even for a full build. Stop at the first failed stage.
function run(script, args, cwd = root) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const tsc = fileURLToPath(import.meta.resolve('typescript/bin/tsc'));
function compile(project, cache) {
  run(tsc, ['-p', project, '--incremental', '--tsBuildInfoFile', cache]);
}

console.time('TypeScript');
compile('shared/tsconfig.json', 'shared/dist/core.tsbuildinfo');
compile('shared/tsconfig.views.json', 'shared/dist/views.tsbuildinfo');
await import('./build-presentation.mjs');
if (target !== 'shared') compile('web/tsconfig.json', 'web/dist/web.tsbuildinfo');
console.timeEnd('TypeScript');

if (target === 'web' || target === 'app') await import('../web/build-web.mjs');
if (target === 'app' && !process.exitCode) {
  console.time('App assembly');
  run(resolve(root, 'scripts/run-editor-app-kit.mjs'), ['assemble'], web);
  console.timeEnd('App assembly');
}
