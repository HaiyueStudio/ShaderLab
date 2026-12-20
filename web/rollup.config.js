import { cleanOutputDirectory, haiyuePlugins } from '../config/rollup.shared.js';
import { readFileSync } from 'node:fs';
import { compilerLicenses, compilerWasm } from './compiler-assets.mjs';

const compilerAssets = {
  name: 'shader-compiler-assets',
  buildStart() {
    for (const license of compilerLicenses()) this.emitFile({ type: 'asset', ...license });
  },
  resolveId(id) {
    if (id === 'node:module') return { id, external: true };
    if (Object.hasOwn(compilerWasm, id)) return '\0' + id;
  },
  load(id) {
    if (!id.startsWith('\0') || !Object.hasOwn(compilerWasm, id.slice(1))) return null;
    const name = id === '\0shaderlab:slang-wasm' ? 'slang-2026.19.wasm' : 'naga_bg.wasm';
    const ref = this.emitFile({ type: 'asset', name, source: readFileSync(compilerWasm[id.slice(1)]) });
    return `export default import.meta.ROLLUP_FILE_URL_${ref};`;
  },
};

export default {
  input: 'src/main.ts',
  output: { dir: 'web', format: 'es', entryFileNames: 'main.js', chunkFileNames: 'chunks/[name]-[hash].js', sourcemap: false },
  plugins: [cleanOutputDirectory('web'), compilerAssets, ...haiyuePlugins({
    tsconfig: './tsconfig.web.json', declaration: false, minify: true, mangle: true,
    // The Web output is ESM. Shorten internal function names while retaining class names.
    minifyModule: true, keepFunctionNames: false,
  })],
};
