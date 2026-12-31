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
  const memory = Math.ceil((size + vertices * 184 + triangles * 44) / 1048576);
  const warnings = [
    degenerate(mesh) ? '抽样检测到退化三角面' : '',
    !attrs.has('NORMAL') ? '已生成法线' : '',
    !attrs.has('TEXCOORD_0') ? '已生成投影 UV' : '',
    doc.animations?.length || doc.skins?.length ? '仅显示静态网格' : '',
    memory > 64 ? '大网格，建议降低预览质量' : '',
  ].filter(Boolean);
  return [
    (size / 1048576).toFixed(2) + ' MiB · ' + vertices + ' 顶点 · ' + triangles + ' 三角面',
    parts + ' 图元 · ' + (doc.materials?.length ?? 0) + ' 材质 · 网格预算约 ' + memory + ' MiB',
    Array.from(attrs).join(' · '),
    ...warnings,
  ].join('\n');
}
