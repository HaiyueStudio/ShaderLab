import { parseMesh } from './glb.js';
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
    ...(tree ? [tree.nodes.buffer, tree.order.buffer] : []),
  ] as ArrayBuffer[];
}
