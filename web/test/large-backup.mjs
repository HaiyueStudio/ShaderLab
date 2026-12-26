// Standalone disk-backed regression. Run after build:types with ~540 MiB free.
import assert from 'node:assert/strict';
import { mkdtempSync, openAsBlob, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FrameArchive } from '../../shared/dist/domain/sharing.js';
import { restoreBackup } from '../dist/backupRestore.js';
import { courseProject } from '../dist/guidedProjects.js';
const dir = mkdtempSync(join(tmpdir(), 'shaderlab-backup-')),
  files = [],
  paths = [],
  db = new Map();
function make(i) {
  const zip = new FrameArchive(),
    encoder = new TextEncoder();
  zip.add('shaderlab-part.json', encoder.encode(JSON.stringify({ batch: 'large', index: i, last: i === 5 })));
  for (let j = 0; j < 9; j++) {
    const bytes = new Uint8Array(10 * 1024 ** 2).fill(32);
    encoder.encodeInto(JSON.stringify(courseProject(j)), bytes);
    zip.add('projects/' + (i * 9 + j + 1) + '-example.hyshader', bytes);
  }
  const path = join(dir, i + '.zip');
  paths.push(path);
  writeFileSync(path, zip.finish());
  return path;
}
try {
  for (let i = 0; i < 6; i++) files.push(await openAsBlob(make(i)));
  globalThis.confirm = (msg) => {
    console.log(msg);
    return true;
  };
  const count = await restoreBackup(
    {
      restoreTransaction: (fn) =>
        fn({
          get: async (k) => db.get(k),
          set: async (k, v) => db.set(k, v),
          remove: async (k) => db.delete(k),
          keys: async () => [...db.keys()],
        }),
    },
    files.reverse(),
  );
  assert.equal(count, 54);
  assert.equal([...db.keys()].filter((k) => k.startsWith('record:')).length, 54);
  console.log('Restored 54 projects from 540 MiB');
} finally {
  for (const file of paths) unlinkSync(file);
  rmdirSync(dir);
}
