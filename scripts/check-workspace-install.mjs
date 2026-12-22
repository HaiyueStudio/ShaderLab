import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

const workspace = process.argv[2];
assert.ok(['web','mobile'].includes(workspace), 'Expected web or mobile');
const resolve = createRequire(new URL('../'+workspace+'/package.json',import.meta.url)).resolve;
const native = ['nativescript/package.json','@nativescript/core/package.json','@nativescript/canvas/package.json','@nativescript/webpack/package.json','@haiyue/native'];
const browser = ['electron/package.json','codemirror','@codemirror/view'];
const [required,excluded] = workspace === 'web' ? [browser,native] : [native,browser];
for (const name of [...required,'esbuild','typescript','@haiyue/ui/package.json','naga-wasm/naga_bg.wasm']) resolve(name);
for (const name of excluded) {
  assert.throws(() => resolve(name), {code:'MODULE_NOT_FOUND'}, workspace+' unexpectedly includes '+name);
}
console.log(workspace+' workspace dependencies verified');
