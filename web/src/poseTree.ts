import type { Geometry3D } from '@haiyue/engine';
import { treeFor } from './meshTree.js';

// Consecutive groups in BVH order are spatially local. A weighted blend of
// transformed vertices stays in the union AABB of the influencing joints
// (the importer guarantees non-negative, normalized weights).
const span = 256;
type Block = { start: number; end: number; joints: Uint32Array; bounds: Float32Array };
function prepare(g: Geometry3D) {
  const skin = g.skinning!,
    idx = g.indices!,
    { order } = treeFor(g.positions, idx);
  const blocks: Block[] = [];
  const targets = g.morphTargets;
  for (let start = 0; start < order.length; start += span) {
    const end = Math.min(start + span, order.length);
    const ids = new Set<number>();
    const bounds = new Float32Array(6 * (targets.length + 1));
    for (let k = 0; k < bounds.length; k += 6)
      bounds.set([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], k);
    for (let i = start; i < end; i++) {
      for (let j = 0; j < 3; j++) {
        const v = idx[order[i]! + j]!;
        for (let k = 4 * v; k < 4 * v + 4; k++) if (skin.weights[k]) ids.add(skin.joints[k]! * 16);
        for (let t = 0; t <= targets.length; t++) {
          const p = t === 0 ? g.positions : targets[t - 1]!.positions;
          for (let a = 0; a < 3; a++) {
            const b = t * 6 + a,
              x = p?.[3 * v + a] ?? 0;
            if (x < bounds[b]!) bounds[b] = x;
            if (x > bounds[b + 3]!) bounds[b + 3] = x;
          }
        }
      }
    }
    blocks.push({ start, end, joints: Uint32Array.from(ids), bounds });
  }
  return { blocks, order, boxes: new Float64Array(blocks.length * 6), version: -1, morph: -1 };
}
const trees = new WeakMap<Geometry3D, ReturnType<typeof prepare>>();
function refit(g: Geometry3D, tree: ReturnType<typeof prepare>) {
  const skin = g.skinning!,
    m = skin.jointMatrices;
  const ext = new Float64Array(6);
  for (let i = 0; i < tree.blocks.length; i++) {
    const { bounds, joints } = tree.blocks[i]!;
    for (let a = 0; a < 3; a++) {
      let lo = bounds[a]!,
        hi = bounds[a + 3]!;
      for (let t = 0; t < g.morphWeights.length; t++) {
        const w = g.morphWeights[t]!;
        if (!w) continue;
        const at = (t + 1) * 6 + a;
        lo += w * bounds[w < 0 ? at + 3 : at]!;
        hi += w * bounds[w < 0 ? at : at + 3]!;
      }
      ext[a] = (lo + hi) * 0.5;
      ext[a + 3] = (hi - lo) * 0.5;
    }
    for (let a = 0; a < 3; a++) {
      let lo = Infinity,
        hi = -Infinity;
      for (let j = 0; j < joints.length; j++) {
        const at = joints[j]! + a,
          x = m[at]!,
          y = m[at + 4]!,
          z = m[at + 8]!;
        const c = x * ext[0]! + y * ext[1]! + z * ext[2]! + m[at + 12]!;
        const r = Math.abs(x) * ext[3]! + Math.abs(y) * ext[4]! + Math.abs(z) * ext[5]!;
        lo = Math.min(lo, c - r);
        hi = Math.max(hi, c + r);
      }
      const eps = 1e-6 * Math.max(1, Math.abs(lo), Math.abs(hi));
      tree.boxes[6 * i + a] = lo - eps;
      tree.boxes[6 * i + a + 3] = hi + eps;
    }
  }
  tree.version = skin.version;
  tree.morph = g.morphVersion;
}
export function visitPose(
  g: Geometry3D,
  origin: number[],
  dir: number[],
  near: number,
  far: number,
  visit: (start: number, end: number, order: Uint32Array) => void,
) {
  let tree = trees.get(g);
  if (!tree) {
    tree = prepare(g);
    trees.set(g, tree);
  }
  if (tree.version !== g.skinning!.version || tree.morph !== g.morphVersion) refit(g, tree);
  const { boxes, blocks, order } = tree;
  outer: for (let i = 0; i < blocks.length; i++) {
    let min = near,
      max = far;
    for (let a = 0; a < 3; a++) {
      const lo = boxes[6 * i + a]! - origin[a]!,
        hi = boxes[6 * i + a + 3]! - origin[a]!,
        d = dir[a]!;
      if (d === 0) {
        if (lo > 0 || hi < 0) continue outer;
        continue;
      }
      min = Math.max(min, (d > 0 ? lo : hi) / d);
      max = Math.min(max, (d > 0 ? hi : lo) / d);
      if (max < min) continue outer;
    }
    const block = blocks[i]!;
    visit(block.start, block.end, order);
  }
}
