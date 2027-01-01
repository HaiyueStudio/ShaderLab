import { spatialMode } from './spatialShader.js';
import { parseMesh, readContainer } from './glb.js';
import { buildTree, cacheTree, treeThreshold, type MeshTree } from './meshTree.js';
type Mesh = ReturnType<typeof parseMesh>;
export type PreparedModel = { bytes: ArrayBuffer; mesh: Mesh; tree?: MeshTree };
const ready = new WeakMap<ArrayBuffer, Mesh>();
export function prepareModel(bytes: ArrayBuffer): PreparedModel {
  const mesh = parseMesh(bytes);
  return {
    bytes,
    mesh,
    ...(mesh.indices.length >= treeThreshold ? { tree: buildTree(mesh.positions, mesh.indices) } : {}),
  };
}
export function rememberModel({ bytes, mesh, tree }: PreparedModel) {
  if (tree) cacheTree(mesh.positions, mesh.indices, tree);
  ready.set(bytes, mesh);
  return bytes;
}
export const modelReady = (bytes: ArrayBuffer) => ready.has(bytes);
export function preparedMesh(bytes: ArrayBuffer) {
  if (!ready.has(bytes)) rememberModel(prepareModel(bytes));
  return ready.get(bytes)!;
}
export function modelBuffers({ bytes, mesh, tree }: PreparedModel) {
  return [
    bytes,
    mesh.positions.buffer,
    mesh.indices.buffer,
    mesh.normals.buffer,
    mesh.textureCoordinates[0]!.data.buffer,
    mesh.extra.buffer,
    ...(tree ? [tree.nodes.buffer, tree.order.buffer] : []),
  ] as ArrayBuffer[];
}

function degenerate({ positions: p, indices: t }: Mesh) {
  const step = 3 * Math.ceil(t.length / (3 * 4096));
  for (let i = 0; i < t.length; i += step) {
    const a = t[i]! * 3,
      b = t[i + 1]! * 3,
      c = t[i + 2]! * 3;
    const x = p[b]! - p[a]!,
      y = p[b + 1]! - p[a + 1]!,
      z = p[b + 2]! - p[a + 2]!;
    const u = p[c]! - p[a]!,
      v = p[c + 1]! - p[a + 1]!,
      w = p[c + 2]! - p[a + 2]!;
    if (y * w === z * v && z * u === x * w && x * v === y * u) return true;
  }
  return false;
}
type ModelStyle = { clip: number; particles: number; inspect: number; detail: number };
// Count live typed arrays separately from upload staging. Animation assembly
// and GPU upload are successive peaks, so their temporary copies do not add.
export function modelMemory(bytes: ArrayBuffer, style?: ModelStyle, spatial = true, displaced = false) {
  const mesh = preparedMesh(bytes),
    v = mesh.positions.length / 3,
    t = mesh.indices.length / 3;
  const clip = style?.clip ?? -1,
    a = mesh.animation;
  const motion = a && a.tracks[clip] !== undefined ? a : undefined;
  const morph = motion ? 24 * v * motion.targets : 0;
  const palette = motion ? 64 * motion.joints + 4 * motion.targets : 0;
  const decoded =
    mesh.positions.byteLength +
    mesh.normals.byteLength +
    mesh.textureCoordinates[0]!.data.byteLength +
    mesh.extra.byteLength +
    mesh.indices.byteLength;
  const tree = t * 3 >= treeThreshold ? 4 * t + 64 * Math.ceil(t / 8) : 0;
  const binding = motion ? 32 * v + palette + morph + motion.tracks[clip]! : 0;
  const retained = bytes.byteLength + decoded + tree + binding + (motion || style?.detail ? decoded + tree : 0);
  const upload = (spatial ? 92 : 32) * v + 12 * t;
  const pose = motion ? (spatial ? 72 : 32) * v + morph : 0;
  const pick = motion ? 28 * v + Math.ceil(t / 256) * 48 * (motion.targets + 2) : 0;
  const cpuPeak = retained + Math.max(motion ? decoded : 0, upload + pose, pick);
  const particles =
    spatial && style?.particles && !style.inspect
      ? 16384 * 32 + 16 + (displaced ? Math.ceil(v / 1024) * 1024 * 16 : 0)
      : 0;
  const edges = spatial && style?.inspect === 5 ? 24 * t : 0;
  const gpuResident = upload + pose + palette + particles + edges;
  return { cpuPeak, gpuResident, total: cpuPeak + gpuResident };
}

export function sceneModelBytes(
  bytes: ArrayBuffer | undefined,
  style: ModelStyle | undefined,
  passes: readonly { id: string; enabled: boolean; code: string }[],
  scene: boolean,
) {
  if (!bytes) return 0;
  const code = passes.find((p) => p.enabled && p.id === 'image')?.code ?? '';
  const spatial = !!spatialMode(code);
  if (!spatial && !scene) return 0;
  return modelMemory(bytes, style, spatial, /\bfn\s+mainVertex\s*\(/.test(code)).total;
}

export function describeModel(bytes: ArrayBuffer) {
  const mesh = preparedMesh(bytes),
    doc = readContainer(bytes).doc;
  const attrs = new Set<string>();
  let parts = 0;
  for (const m of doc.meshes)
    for (const p of m.primitives) {
      parts++;
      for (const a of Object.keys(p.attributes)) attrs.add(a);
    }
  const size = bytes.byteLength,
    triangles = mesh.indices.length / 3,
    vertices = mesh.positions.length / 3;
  const memory = Math.ceil(modelMemory(bytes).total / 1048576);
  const warnings = [
    degenerate(mesh) ? '抽样检测到退化三角面' : '',
    !attrs.has('NORMAL') ? '已生成法线' : '',
    !attrs.has('TEXCOORD_0') ? '已生成投影 UV' : '',
    doc.animations?.length || doc.skins?.length ? '可在 Image 3D 选择 glTF 动画' : '',
    memory > 64 ? '大网格，建议降低预览质量' : '',
  ].filter(Boolean);
  return [
    (size / 1048576).toFixed(2) + ' MiB · ' + vertices + ' 顶点 · ' + triangles + ' 三角面',
    parts + ' 图元 · ' + (doc.materials?.length ?? 0) + ' 材质 · 网格预算约 ' + memory + ' MiB',
    Array.from(attrs).join(' · '),
    ...warnings,
  ].join('\n');
}

/** Mirror the active glTF scene traversal so labels and shader IDs match. */
export function meshChoices(bytes?: ArrayBuffer) {
  const part = ['全部'],
    material = ['全部'],
    clip = ['关闭'];
  if (!bytes) return { part, material, clip };
  const doc = readContainer(bytes).doc;
  const name = (s: unknown) => (typeof s === 'string' ? s.slice(0, 64) : '');
  const emit = (mesh: any, path: string) => {
    for (const p of mesh.primitives) {
      const id = p.material ?? 0;
      const label = name(doc.materials?.[id]?.name) || '材质 ' + id;
      part.push(part.length - 1 + ' · ' + [path, name(mesh.name), label].filter(Boolean).join(' / '));
    }
  };
  for (let i = 0; i < Math.min(65536, doc.materials?.length || 1); i++)
    material.push(i + ' · ' + (name(doc.materials?.[i]?.name) || '材质 ' + i));
  const nodes = doc.nodes ?? [],
    visited = new Set<number>();
  function walk(i: number, path: string[]) {
    if (visited.has(i) || path.length > 100 || visited.size >= 4096) return;
    visited.add(i);
    const node = nodes[i];
    if (!node) return;
    const next = path.concat(name(node.name) || '节点 ' + i);
    if (node.mesh !== undefined) emit(doc.meshes[node.mesh], next.join(' / '));
    for (const child of node.children ?? []) walk(child, next);
  }
  if (nodes.length) {
    const children = new Set(nodes.flatMap((n: any) => n.children ?? []));
    for (const id of doc.scenes?.[doc.scene ?? 0]?.nodes ??
      nodes.map((_: any, i: number) => i).filter((i: number) => !children.has(i)))
      walk(id, []);
  } else for (const mesh of doc.meshes) emit(mesh, '');
  for (let i = 0; i < Math.min(doc.animations?.length ?? 0, 65536); i++)
    clip.push(i + ' · ' + (name(doc.animations[i].name) || '动画 ' + i));
  return { part, material, clip };
}
