import { build, stop, transform } from 'esbuild';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { environmentDuration } from '../scripts/rollup-build-options.mjs';
import { compilerLicenses, compilerWasm } from './compiler-assets.mjs';
import { checkWorkerUrls } from '../scripts/worker-urls.mjs';

const root = import.meta.dirname;
const outdir = resolve(root, 'web');

const browserModules = {
  name: 'shaderlab-browser-modules',
  setup(builder) {
    // Resolve relative to the emitted chunk, including on subpaths and file://.
    builder.onResolve({ filter: /^(naga-wasm\/naga_bg\.wasm|shaderlab:slang-wasm)$/ }, ({ path }) =>
      ({ path, namespace: 'compiler-url' }));
    builder.onLoad({ filter: /.*/, namespace: 'compiler-url' }, ({ path }) => ({
      resolveDir: root,
      contents: `import file from ${JSON.stringify(compilerWasm[path])};
        export default new URL(file, import.meta.url).href;`,
    }));
    builder.onLoad({ filter: /\.[cm]?js$/, namespace: 'file' }, async ({ path }) => {
      const contents = await readFile(path, 'utf8');
      checkWorkerUrls(contents);
      // Let esbuild load the file so package browser exclusions still apply.
    });
  },
};

const timeout = setTimeout(() => {
  console.error('Web bundle timed out.');
  stop();
  process.exitCode = 1;
}, environmentDuration('ROLLUP_BUILD_TIMEOUT_MS', 300_000));
try {
  console.time('Web bundle');
  // build:types has already checked and emitted the application.
  const { outputFiles } = await build({
    absWorkingDir: root,
    entryPoints: ['dist/main.js','dist/sourceWorker.js','dist/modelWorker.js'],
    outdir,
    write: false,
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'browser',
    target: 'esnext',
    chunkNames: 'chunks/[name]-[hash]',
    assetNames: 'assets/[name]-[hash]',
    loader: { '.wgsl': 'text', '.wasm': 'file' },
    external: ['node:module'],
    minify: true,
    charset: 'utf8',
    legalComments: 'none',
    plugins: [browserModules],
  });
  // Keep authored CSS readable. Only strip whitespace and comments in production.
  const styles=await Promise.all(['styles.css','workbench.css'].map(async name=>{
    const { code }=await transform(await readFile(resolve(root,name),'utf8'),{
      loader:'css',minifyWhitespace:true,charset:'utf8',legalComments:'inline'
    });
    return {path:resolve(outdir,name), contents:code};
  }));
  const files = [
    ...styles,
    ...outputFiles,
    ...compilerLicenses().map(({ fileName, source }) => ({ path: resolve(outdir, fileName), contents: source })),
  ];
  await rm(outdir, { recursive: true, force: true });
  await Promise.all(files.map(async ({ path, contents }) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, contents);
  }));
  console.timeEnd('Web bundle');
} finally {
  clearTimeout(timeout);
  await stop();
}
