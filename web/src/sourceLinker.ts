import { refreshProjectSources } from './sourceProject.js';
import { translateHlsl } from './hlsl.js';
import { translateWgsl } from './wgsl.js';
import { languageOf } from './sourceLanguage.js';
import type { ShaderProject, ShaderDiagnostic } from './model.js';

type Result = { snapshot: ShaderProject; linked: ShaderDiagnostic[] };
let entry: URL | undefined,
  worker: Worker | undefined,
  serial = 0,
  idle: number | undefined;
const pending = new Map<number, (result?: Result) => void>();
export function configureLinker(url: URL) {
  entry = url;
}
function shutdown() {
  worker?.terminate();
  worker = undefined;
  for (const finish of [...pending.values()]) finish();
}
function request(snapshot: ShaderProject) {
  return new Promise<Result | undefined>((resolve) => {
    clearTimeout(idle);
    const id = ++serial;
    const timer = setTimeout(shutdown, 60000);
    pending.set(id, (result) => {
      pending.delete(id);
      clearTimeout(timer);
      if (!pending.size) idle = window.setTimeout(shutdown, 30000);
      resolve(result);
    });
    try {
      if (!worker) {
        worker = new Worker(entry!, { type: 'module', name: 'ShaderLab source translator' });
        worker.onerror = (e) => {
          e.preventDefault();
          entry = undefined;
          shutdown();
        };
        worker.onmessage = ({ data }) => pending.get(data.id)?.(data.error ? undefined : data);
        worker.onmessageerror = shutdown;
      }
      worker.postMessage({ id, snapshot: { ...snapshot, assets: [] } });
    } catch {
      entry = undefined;
      shutdown();
    }
  });
}
export async function linkSnapshot(snapshot: ShaderProject): Promise<Result> {
  const needsTranslation =
    languageOf(snapshot, 'common') !== 'wgsl' ||
    [...snapshot.passes, snapshot.sound].some((pass) => pass.enabled && languageOf(snapshot, pass.id) !== 'wgsl');
  if (entry && typeof Worker !== 'undefined' && needsTranslation) {
    const result = await request(snapshot);
    if (result) {
      result.snapshot.assets = snapshot.assets;
      return result;
    }
  }
  return { snapshot, linked: await refreshProjectSources(snapshot, translateHlsl, translateWgsl) };
}
