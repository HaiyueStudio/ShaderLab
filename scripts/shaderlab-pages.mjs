import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const corePaths = new Set([
  'index.html', 'web/styles.css', 'web/workbench.css', 'manifest.webmanifest', 'pwa/register.js', 'web/main.js',
  'assets/favicon.png', 'assets/icon-192.png', 'assets/icon-512.png',
]);

export function shaderLabWorkerSource(namespace, buildHash, files) {
  // esbuild splits static imports into shared chunks. Named compiler entries stay lazy.
  const core = files.filter(path => corePaths.has(path) || path.startsWith('web/chunks/chunk-'));
  return `const SCOPE = self.registration.scope;
const PREFIX = ${JSON.stringify(namespace + ':')} + encodeURIComponent(SCOPE) + ':';
const CACHE = PREFIX + ${JSON.stringify(buildHash)};
const CORE = ${JSON.stringify(core)}.map(path => new URL(path, SCOPE).href);
const FILES = new Set(${JSON.stringify(files)}.map(path => new URL(path, SCOPE).href));
const INDEX = new URL('index.html', SCOPE).href;
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(CORE.map(url => new Request(url, {cache: 'reload'})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(PREFIX) && key !== CACHE)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  const page = request.mode === 'navigate' && (url.origin + url.pathname === SCOPE || url.origin + url.pathname === INDEX);
  const resource = page ? INDEX : url.href;
  if (!FILES.has(resource)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(resource);
    if (hit) return hit;
    const response = await fetch(request);
    if (response.ok && !response.redirected) {
      try { await cache.put(resource, response.clone()); } catch { /* Quota must not block the request. */ }
    }
    return response;
  })());
});
`;
}

// The app kit emits the PWA metadata and Electron renderer. Supply ShaderLab's
// cache policy before validating both output trees and their measured budgets.
export async function applyShaderLabWorker(packageRoot, descriptor, manifest) {
  if (!descriptor.pwa.enabled) return manifest;
  const paths = manifest.files.filter(file => file.path !== 'service-worker.js').map(file => file.path);
  const bytes = Buffer.from(shaderLabWorkerSource(descriptor.storageNamespace, manifest.buildHash, paths));
  const worker = {
    path: 'service-worker.js',
    bytes: bytes.length,
    gzipBytes: gzipSync(bytes, { level: 9 }).length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
  const files = manifest.files.map(file => file.path === worker.path ? worker : file);
  const rawBytes = files.reduce((total,file) => total + file.bytes, 0);
  const gzipBytes = files.reduce((total,file) => total + file.gzipBytes, 0);
  if (rawBytes > descriptor.budget.maxRawBytes || gzipBytes > descriptor.budget.maxGzipBytes) {
    throw Error(`ShaderLab application budget exceeded (${rawBytes} raw / ${gzipBytes} gzip bytes)`);
  }
  const {electronRendererHash: _hash, outputRoot: _root, ...rest} = manifest;
  const updated = {...rest, files, rawBytes, gzipBytes};
  for (const output of [descriptor.outputDirectory, ...(descriptor.electron.enabled ? [descriptor.electronRendererDirectory] : [])]) {
    await writeFile(resolve(packageRoot, output, worker.path), bytes);
    await writeFile(resolve(packageRoot, output, 'app-manifest.json'), JSON.stringify(updated, null, 2) + '\n');
  }
  return updated;
}

export async function stageShaderLabPages(packageRoot, applicationDirectory) {
  // Load the shared validator only for staging, after the build compiles it.
  const {DEFAULT_EXAMPLE_CATALOG,EXAMPLE_CONTRIBUTION_SUFFIX,readExampleCatalog} = await import('../shared/dist/domain/exampleCatalog.js');
  const catalogFiles = new Map();
  const examples = await readExampleCatalog(DEFAULT_EXAMPLE_CATALOG, async (path, limit) => {
    const source = resolve(packageRoot, path);
    const file = await stat(source);
    if (!file.isFile() || file.size > limit) throw Error(`Published example exceeds its file budget: ${path}`);
    const bytes = await readFile(source);
    if (bytes.length > limit) throw Error(`Published example exceeds its file budget: ${path}`);
    if (!path.endsWith(EXAMPLE_CONTRIBUTION_SUFFIX)) catalogFiles.set(path, bytes);
    return new TextDecoder('utf-8', {fatal:true}).decode(bytes);
  }, async directory => {
    const files = await readdir(resolve(packageRoot,directory),{withFileTypes:true});
    return files.filter(file=>file.isFile() && file.name.endsWith(EXAMPLE_CONTRIBUTION_SUFFIX)).map(file=>file.name);
  });
  const folder = dirname(DEFAULT_EXAMPLE_CATALOG);
  const entries = examples.map(({project,...entry}) => {
    const path = folder + '/' + entry.path;
    if (!catalogFiles.has(path)) catalogFiles.set(path,JSON.stringify(project) + '\n');
    return entry;
  });
  catalogFiles.set(DEFAULT_EXAMPLE_CATALOG,JSON.stringify({format:'shaderlab-examples',version:1,examples:entries},null,2) + '\n');
  const output = resolve(packageRoot, 'pages-dist');
  await rm(output, {recursive:true, force:true});
  await cp(resolve(packageRoot, applicationDirectory), output, {recursive:true,dereference:true});
  for (const [path,bytes] of catalogFiles) {
    const destination = resolve(output, path);
    await mkdir(dirname(destination), {recursive:true});
    await writeFile(destination, bytes);
  }
}
