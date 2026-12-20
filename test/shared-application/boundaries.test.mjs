import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {boundaryViolations} from '../../scripts/check-boundaries.mjs';

test('import boundaries reject platform leaks on the current OS, including dynamic imports', () => {
  const root = mkdtempSync(join(tmpdir(), 'shaderlab-boundaries-'));
  const write = (file, source) => {
    const target = join(root, file);
    mkdirSync(dirname(target), {recursive: true});
    writeFileSync(target, source);
  };
  try {
    for (const dir of ['web/src','mobile/src','shared/domain','shared/application','shared/ports','shared/views']) {
      mkdirSync(join(root, dir), {recursive: true});
    }
    for (const file of ['package.json','web/package.json','mobile/package.json']) write(file, '{}');
    write('shared/domain/invalid.ts', "import '@haiyue/engine';");
    write('shared/views/invalid.ts', "export * from '../../web/src/main.js';");
    write('mobile/src/invalid.ts', "import '../../web/dist/main.js'; import('../../web/src/main.js');");
    write('web/src/invalid.ts', "import '@haiyue/ui/dist/private.js';");
    assert.deepEqual(boundaryViolations(root), [
      'web/src/invalid.ts imports private package implementation: @haiyue/ui/dist/private.js',
      'mobile/src/invalid.ts depends on Web build artifacts: ../../web/dist/main.js',
      'mobile/src/invalid.ts imports unapproved Web code: ../../web/src/main.js',
      'shared/domain/invalid.ts imports a runtime package: @haiyue/engine',
      'shared/views/invalid.ts imports a platform adapter: ../../web/src/main.js',
    ]);
    write('shared/domain/invalid.ts', "export const source = \"import '@haiyue/engine';\";");
    write('shared/views/invalid.ts', "import '@haiyue/ui/portable';");
    write('mobile/src/invalid.ts', "import '../../web/src/enginePackage.js';");
    write('web/src/invalid.ts', "import '@haiyue/ui/core';");
    assert.deepEqual(boundaryViolations(root), []);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
