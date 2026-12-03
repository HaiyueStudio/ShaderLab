import { packagedElectronPath } from './editor-electron-layout.mjs';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { applyShaderLabWorker, stageShaderLabPages } from './shaderlab-pages.mjs';
import { correlateElectronCloseRequests } from './shaderlab-electron.mjs';
import {
  assembleEditorApp,
  loadEditorAppDescriptor,
  previewEditorApp,
  validateAssembledEditorApp,
} from '@haiyue/editor-app-kit/node';

const [command] = process.argv.slice(2);
const packageRoot = resolve(process.cwd());
const descriptorPath = resolve(packageRoot, 'app/descriptor.json');

if (command === 'assemble') {
  const descriptor = await loadEditorAppDescriptor(descriptorPath);
  const assembled = await assembleEditorApp({ descriptorPath, packageRoot });
  const result = await applyShaderLabWorker(packageRoot, descriptor, assembled);
  if (descriptor.electron.enabled && descriptor.electron.unsavedCloseProtection) await correlateElectronCloseRequests(packageRoot);
  console.log(`[editor-app-kit] ${result.descriptor.id}@${result.descriptor.version}: ${result.files.length} files, ${result.rawBytes}B raw, ${result.gzipBytes}B gzip.`);
} else if (command === 'validate') {
  const result = await validateAssembledEditorApp({ descriptorPath, packageRoot });
  console.log(`[editor-app-kit] ${result.descriptor.id} artifact validated (${result.files.length} files, ${result.manifest.buildHash.slice(0, 16)}).`);
} else if (command === 'preview') {
  const port = positiveInteger(process.env.EDITOR_APP_PORT, 4176);
  const basePath = process.env.EDITOR_APP_BASE ?? '/';
  const descriptor = await loadEditorAppDescriptor(descriptorPath);
  await stageShaderLabPages(packageRoot, descriptor.outputDirectory);
  const temporary = await mkdtemp(resolve(tmpdir(),'shaderlab-pages-'));
  try {
    const previewDescriptor = resolve(temporary, 'descriptor.json');
    await writeFile(previewDescriptor, JSON.stringify({...descriptor, outputDirectory:'pages-dist'}));
    await previewEditorApp({ descriptorPath:previewDescriptor, packageRoot, port, basePath });
  } finally {
    await rm(temporary, {recursive:true, force:true});
  }
  console.log(`[editor-app-kit] preview: http://127.0.0.1:${port}${basePath}`);
} else if (command === 'stage-pages') {
  const {descriptor} = await validateAssembledEditorApp({ descriptorPath, packageRoot });
  await stageShaderLabPages(packageRoot, descriptor.outputDirectory);
} else if (command === 'electron-smoke') {
  await smokePackagedElectron({ descriptorPath, packageRoot, outputDirectory: process.argv[3] });
} else if (command === 'electron-pack') {
  await packageElectron({ descriptorPath, packageRoot, directoryOnly: true });
} else if (command === 'electron-dist') {
  await packageElectron({ descriptorPath, packageRoot, directoryOnly: false });
} else {
  throw new Error(`Usage: node scripts/run-editor-app-kit.mjs <assemble|validate|preview|stage-pages|electron-pack|electron-dist|electron-smoke>`);
}

function positiveInteger(raw, fallback) {
  const value = Number.parseInt(raw ?? '', 10);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

async function smokePackagedElectron({ descriptorPath, packageRoot, outputDirectory }) {
  const descriptor = await loadEditorAppDescriptor(descriptorPath);
  if (!outputDirectory) {
    const pointer = JSON.parse(await readFile(resolve(packageRoot, '.electron-candidate.json'), 'utf8'));
    outputDirectory = pointer.outputDirectory;
  }
  const executable = packagedElectronPath({ packageRoot, outputDirectory, productName: descriptor.productName, appName: descriptor.id });
  if (!existsSync(executable)) throw new Error(`Packaged Electron executable is missing: ${executable}`);
  const result = await new Promise((resolveExit, rejectExit) => {
    const child = spawn(executable, [], {
      cwd: dirname(executable),
      env: { ...process.env, HAIYUE_ELECTRON_SMOKE: '1' },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', rejectExit);
    child.once('exit', (code, signal) => resolveExit({ code, signal, stdout, stderr }));
    setTimeout(() => {
      if (child.exitCode === null) child.kill();
    }, 45_000).unref();
  });
  if (result.code !== 0) throw new Error(`Packaged Electron smoke failed (${result.code ?? result.signal}).\n${result.stdout}\n${result.stderr}`);
  console.log(`[editor-app-kit] ${descriptor.id} packaged Electron renderer smoke passed.`);
}

async function packageElectron({ descriptorPath, packageRoot, directoryOnly }) {
  const descriptor = await loadEditorAppDescriptor(descriptorPath);
  const outputDirectory = `release-electron/candidate-${Date.now()}-${process.pid}`;
  const resolveTool = createRequire(resolve(packageRoot,'package.json'));
  const builderManifest = resolveTool.resolve('electron-builder/package.json');
  const builder = JSON.parse(await readFile(builderManifest,'utf8'));
  const cli = resolve(dirname(builderManifest),builder.bin['electron-builder']);
  const args = [cli];
  if (directoryOnly) args.push('--dir');
  const {devDependencies:{electron}} = JSON.parse(await readFile(resolve(packageRoot,'package.json'),'utf8'));
  args.push('--config', 'electron-builder.generated.json', `--config.directories.output=${outputDirectory}`,`--config.electronVersion=${electron}`);
  const installedRuntime = process.env.ELECTRON_OVERRIDE_DIST_PATH ?? resolve(packageRoot, '../node_modules/electron/dist');
  const installedVersion = await readFile(resolve(installedRuntime,'version'),'utf8').then(version=>version.trim(),()=>null);
  if (installedVersion === electron) {
    args.push(`--config.electronDist=${installedRuntime}`);
  }
  const code = await new Promise((resolveExit, rejectExit) => {
    const child = spawn(process.execPath, args, { cwd: packageRoot, stdio: 'inherit', windowsHide: true, env: directoryOnly ? { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' } : process.env });
    child.once('error', rejectExit);
    child.once('exit', (exitCode, signal) => {
      if (signal) rejectExit(new Error(`Electron Builder terminated by ${signal}.`));
      else resolveExit(exitCode ?? 1);
    });
  });
  if (code !== 0) throw new Error(`Electron Builder exited with code ${code}.`);
  await writeFile(resolve(packageRoot, '.electron-candidate.json'), `${JSON.stringify({
    schemaVersion: 1,
    productId: descriptor.id,
    outputDirectory,
  }, null, 2)}\n`);
  console.log(`[editor-app-kit] ${descriptor.id} Electron candidate: ${outputDirectory}`);
}
