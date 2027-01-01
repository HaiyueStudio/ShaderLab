import { FrameArchive } from '../../shared/dist/domain/sharing.js';
import type { ShaderProject } from './model.js';
import type { ShaderRuntime } from './runtime.js';
import { studioExtra } from './studioExtras.js';
type SceneData = { saved: unknown; model?: ArrayBuffer | undefined; sky?: ArrayBuffer | string | undefined };
export function backupPack(active = () => true) {
  const encoder = new TextEncoder();
  const parts: Blob[] = [];
  let zip = new FrameArchive(),
    count = 0,
    bytes = 0;
  let partIndex = 0;
  const batch = crypto.randomUUID();
  const finish = (last = false) => {
    if (!count) return;
    zip.add('shaderlab-part.json', encoder.encode(JSON.stringify({ batch, index: partIndex++, last })));
    parts.push(new Blob([zip.finish()], { type: 'application/zip' }));
    zip = new FrameArchive();
    count = bytes = 0;
  };
  const add = (name: string, text: string | Uint8Array) => {
    if (!active()) throw Error('Backup cancelled');
    const data = typeof text === 'string' ? encoder.encode(text) : text;
    if (count >= 290 || bytes + data.length > 96 * 1024 * 1024) finish();
    zip.add(name, data);
    count++;
    bytes += data.length;
  };

  function studio(path: string, id: string, scene: SceneData | undefined, track: unknown) {
    if (scene) {
      if (scene.model) add(path + 'model.glb', new Uint8Array(scene.model));
      if (scene.sky instanceof ArrayBuffer) add(path + 'environment.hdr', new Uint8Array(scene.sky));
      add(
        path + 'scene.json',
        JSON.stringify({ id, settings: scene.saved, sky: typeof scene.sky === 'string' ? scene.sky : undefined }),
      );
    }
    if (track)
      add(
        path + 'input.json',
        JSON.stringify({ id, track }, (_, v) =>
          ArrayBuffer.isView(v) ? Array.from(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) : v,
        ),
      );
  }
  return { parts, add, studio, finish };
}
export async function fullBackup(project: ShaderProject, runtime?: ShaderRuntime) {
  const zip = backupPack();
  zip.add('projects/1-project.hyshader', JSON.stringify(project));
  const id = project.id;
  if (runtime?.projectId === id) await runtime.sceneReady;
  const live = runtime?.projectId === id ? runtime : undefined;
  if(live?.input.pendingHits?.size||live?.input.hitError)await live.input.flushHits();
  if(live&&live.projectId!==id)throw Error('已切换作品');
  const scene = live?.sceneSnapshot() ?? (await studioExtra<SceneData>('scene:' + id));
  const track = live?.input.track.length ? live.input.track : await studioExtra('input:' + id);
  zip.studio('studio/1/', id, scene, track);
  zip.finish(true);
  return zip.parts;
}
