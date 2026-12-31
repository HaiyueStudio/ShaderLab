// Geometry is immutable after upload. Keep triangle order separate from the GPU
// index buffer, so shared edges retain the same tie-break as a linear scan.
export type MeshTree = { nodes: Float32Array; order: Uint32Array };
const trees = new WeakMap<Float32Array, { indices: ArrayLike<number>; tree: MeshTree }>();
export const treeThreshold = 4096 * 3;

export function buildTree(p: Float32Array, indices: ArrayLike<number>): MeshTree {
  const count = indices.length / 3;
  const order = new Uint32Array(count);
  for (let i = 0; i < count; i++) order[i] = 3 * i;
  // Eight values per node: bounds, then [begin,end) or negative child offsets.
  const nodes = new Float32Array(16 * Math.ceil(count / 8));
  let next = 0;
  function split(begin: number, end: number, depth: number): number {
    const at = next;
    next += 8;
    let x = Infinity,
      y = Infinity,
      z = Infinity,
      X = -Infinity,
      Y = -Infinity,
      Z = -Infinity;
    for (let i = begin; i < end; i++) {
      const k = order[i]!;
      for (let j = k; j < k + 3; j++) {
        const base = indices[j]! * 3,
          a = p[base]!,
          b = p[base + 1]!,
          c = p[base + 2]!;
        x = Math.min(x, a);
        y = Math.min(y, b);
        z = Math.min(z, c);
        X = Math.max(X, a);
        Y = Math.max(Y, b);
        Z = Math.max(Z, c);
      }
    }
    nodes.set([x, y, z, X, Y, Z, begin, end], at);
    const size = end - begin;
    if (size <= 24 || depth >= 32) return at;
    const axis = X - x >= Math.max(Y - y, Z - z) ? 0 : Y - y >= Z - z ? 1 : 2;
    const pivot = 1.5 * (nodes[at + axis]! + nodes[at + 3 + axis]!);
    let mid = begin;
    for (let i = begin; i < end; i++) {
      const k = order[i]!;
      if (p[indices[k]! * 3 + axis]! + p[indices[k + 1]! * 3 + axis]! + p[indices[k + 2]! * 3 + axis]! < pivot) {
        order[i] = order[mid]!;
        order[mid++] = k;
      }
    }
    // Keep at least eight triangles per child, even for coincident centroids.
    if (mid - begin < 8 || end - mid < 8) mid = begin + (size >> 1);
    nodes[at + 6] = -split(begin, mid, depth + 1);
    nodes[at + 7] = -split(mid, end, depth + 1);
    return at;
  }
  split(0, count, 0);
  return { nodes: nodes.slice(0, next), order };
}
export function cacheTree(p: Float32Array, indices: ArrayLike<number>, tree: MeshTree) {
  trees.set(p, { indices, tree });
}
export function treeFor(p: Float32Array, indices: ArrayLike<number>) {
  const entry = trees.get(p);
  if (entry?.indices === indices) return entry.tree;
  const tree = buildTree(p, indices);
  cacheTree(p, indices, tree);
  return tree;
}
export function visitRay(
  tree: MeshTree,
  origin: ArrayLike<number>,
  dir: number[],
  near: number,
  far: number,
  visit: (start: number, end: number, order: Uint32Array) => void,
) {
  const { nodes, order } = tree;
  function walk(at: number) {
    let min = near,
      max = far;
    for (let axis = 0; axis < 3; axis++) {
      const lo = nodes[at + axis]! - 1e-6 - origin[12 + axis]!,
        hi = nodes[at + 3 + axis]! + 1e-6 - origin[12 + axis]!,
        d = dir[axis]!;
      if (d === 0) {
        if (lo > 0 || hi < 0) return;
        continue;
      }
      const a = lo / d,
        b = hi / d;
      min = Math.max(min, Math.min(a, b));
      max = Math.min(max, Math.max(a, b));
      if (max < min) return;
    }
    const left = nodes[at + 6]!,
      right = nodes[at + 7]!;
    if (left < 0) {
      walk(-left);
      walk(-right);
    } else visit(left, right, order);
  }
  walk(0);
}
