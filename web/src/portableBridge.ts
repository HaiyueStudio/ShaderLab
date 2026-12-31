import {sceneView,type SceneView} from './sceneStyle.js';
import {
  pack,
  unpack,
  decodePack,
  encodePack,
  validateAttachments,
  PACK_LIMIT,
  type NativeFrame,
} from './portablePack.js';
import type { ShaderRuntime } from './runtime.js';
import type { ShaderProject } from './model.js';
import type { VersionFiles } from '../../shared/dist/application/project-archive.js';
import { parseScene } from './sceneSnapshot.js';
import type { GalleryStore } from './storage.js';
import { restoreStudioExtra } from './studioExtras.js';
type Scene = ReturnType<ShaderRuntime['sceneSnapshot']>;
type Track = ShaderRuntime['input']['track'];
export function toMobile(project: ShaderProject, { saved: s, sky, model }: Scene, track: Track) {
  const { assets, ...doc } = project,
    entries = new Map<string, unknown>();
  const add = (v: unknown) => {
    const id = 'asset-' + entries.size;
    entries.set(id, v);
    return id;
  };
  const takes = track.length ? [{ name: 'Web', count: track.length }] : [];
  const files = {
    saved: add({
      view:sceneView({...s,skyPreset:typeof sky==='string'?sky:undefined}),
      useModel: s.shape === 'GLB',
      camera: { radius: s.radius, theta: s.theta, phi: s.phi },
      uv: s.uv,
      intensity: s.env,
      index: 0,
      takes,
    }),
    sky: sky instanceof ArrayBuffer ? add(sky) : undefined,
    model: model ? add(model) : undefined,
    track: track.length
      ? add(
          pack([
            {
              name: 'Web',
              frames: track.map((f) => {
                const signals = new Float32Array(32);
                signals.set(f.acc);
                signals.set(f.rotation, 4);
                return { ...f, gesture: f.gesture ?? [1, 0, 0], signals };
              }),
            },
          ]),
        )
      : undefined,
  };
  const saved = { project: doc, assets: assets.map(add), files };
  return encodePack({
    records: [
      {
        format: 1,
        id: doc.id,
        name: doc.name,
        modifiedAt: doc.updatedAt,
        saved,
        versions: [],
        assetRefs: {},
        blobs: [...entries.keys()],
      },
    ],
    entries,
  });
}
function convert(f: NativeFrame): Track[number] {
  const keys: number[] = [];
  for (let k = 0; k < 256; k++) if (f.keyboard[k >> 3]! & (1 << (k & 7))) keys.push(k);
  const vec = (n: number): [number, number, number] =>
    [0, 1, 2].map((j) => f.signals?.[n + j] ?? 0) as [number, number, number];
  return { ...f, keys, acc: vec(0), rotation: vec(4) };
}
export function fromMobile(files: VersionFiles, _id?:string,project?:Readonly<ShaderProject>) {
  validateAttachments(files);
  if (!files.saved) return;
  const s = files.saved as {
    view?:SceneView;
    useModel?:boolean;
    camera: object;
    uv: object;
    intensity: number;
    index: number;
    takes: { name: string; count: number }[];
  };
  const view=sceneView(s.view,!!files.sky);
  const saved = {
    ...view,...s.camera,uv:s.uv,env:s.intensity,
    shape:files.model&&s.useModel!==false?'GLB':view.shape||project?.preview.mesh||'sphere',
  };
  if(!files.sky&&view.skyPreset)files.sky=view.skyPreset;
  const passes=project?.passes?.filter(p=>p.enabled).map(p=>p.id)??['image'];
  for(const k of Object.keys(view.maps) as (keyof typeof view.maps)[])if(!passes.some(id=>id===view.maps[k]))view.maps[k]='none';
  const scene=parseScene({saved,model:files.model,sky:files.sky},passes,true);
  const takes = unpack(s.takes, (files.track as ArrayBuffer) ?? new ArrayBuffer(0)).map((t) => ({
    id: crypto.randomUUID(),
    name: t.name,
    track: t.frames.map(convert),
  }));
  files.saved = scene.saved;
  files.track = takes[s.index]?.track ?? [];
  return takes;
}
export async function restoreMobile(store: GalleryStore, file: File) {
  if (file.size > PACK_LIMIT) throw Error('工程包超过 128 MiB');
  const { records, entries } = decodePack(await file.arrayBuffer());
  if (
    !confirm(
      '以新编号导入 ' +
        records.length +
        ' 个 App 作品记录？仅打开可信来源。\n' +
        records
          .slice(0, 6)
          .map((v) => String((v as { name?: string })?.name ?? '').slice(0, 60))
          .join('\n'),
    )
  )
    return 0;
  await store.ready();
  const tracks = new Map<string, ReturnType<typeof fromMobile>>();
  let total = 0;
  const ids = await store.archive.importBundle(records, entries, (files, id,project) => {
    if (files.track instanceof ArrayBuffer && (total += files.track.byteLength) > 64 * 1024 * 1024)
      throw Error('录制过大，请分批导入');
    const takes = fromMobile(files,id,project);
    if (takes) tracks.set(id, takes);
  });
  for (const id of ids) {
    const { saved, sky, model, track } = await store.archive.versionFiles(id);
    if (saved && tracks.get(id)?.length) await restoreStudioExtra('takes:' + id, tracks.get(id));
    if (saved) await restoreStudioExtra('scene:' + id, { saved, sky, model });
    if (Array.isArray(track) && track.length) await restoreStudioExtra('input:' + id, track);
  }
  return ids.length;
}
