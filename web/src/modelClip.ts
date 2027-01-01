import type { Geometry3D } from '@haiyue/engine';
import { meshReader, normalizeMesh } from './glb.js';
import { identity, worldPoint } from './meshInfo.js';
import { local, mergeScene, multiply, type Segment } from './sceneGeometry.js';
import type { Options } from './sceneStyle.js';

type Matrix = number[];
type Pose = {
  matrix?: Matrix;
  translation?: number[];
  scale?: number[];
  rotation?: number[];
  weights?: number[];
  children?: number[];
  skin?: number;
  mesh?: number;
};
type Channel = { sampler: number; target: { node: number; path: 'translation' | 'rotation' | 'scale' | 'weights' } };
type Sampler = { input: number; output: number; interpolation?: string };
type Skin = { joints: number[]; inverseBindMatrices?: number };
function inverse(m: Matrix) {
  const a = m[0]!,
    b = m[4]!,
    c = m[8]!,
    d = m[1]!,
    e = m[5]!,
    f = m[9]!,
    g = m[2]!,
    h = m[6]!,
    i = m[10]!;
  const det = a * (e * i - f * h) + b * (f * g - i * d) + c * (d * h - g * e);
  if (Math.abs(det) < 1e-15) throw Error('动画节点缩放无效');
  const r = [
    e * i - f * h,
    f * g - d * i,
    d * h - e * g,
    0,
    c * h - b * i,
    a * i - c * g,
    b * g - a * h,
    0,
    b * f - c * e,
    c * d - a * f,
    a * e - b * d,
    0,
  ].map((x) => x / det);
  return [...r, ...worldPoint(r, m, 12, 0).map((v) => -v), 1];
}
function keys(times: Float32Array, data: Float32Array, n: number, method: string, quat: boolean) {
  const cubic = method === 'CUBICSPLINE';
  if (
    !['STEP', 'LINEAR', 'CUBICSPLINE'].includes(method) ||
    !n ||
    data.length !== times.length * n * (cubic ? 3 : 1) ||
    times.some((v, j) => v < 0 || (j > 0 && v <= times[j - 1]!))
  )
    throw Error('glTF 动画关键帧无效');
  const out = Array<number>(n).fill(0);
  return (t: number) => {
    let lo = 0,
      hi = times.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid]! <= t) lo = mid;
      else hi = mid;
    }
    const j = Math.min(hi, times.length - 1),
      dt = times[j]! - times[lo]!;
    const u = method === 'STEP' || !dt ? 0 : Math.min(1, Math.max(0, (t - times[lo]!) / dt));
    const a = n * (cubic ? 3 * lo + 1 : lo),
      b = n * (cubic ? 3 * j + 1 : j);
    let l = 1 - u,
      r = u;
    if (quat && !cubic) {
      let dot = 0;
      for (let k = 0; k < 4; k++) dot += data[a + k]! * data[b + k]!;
      const angle = Math.acos(Math.min(1, Math.abs(dot)));
      if (angle > 0.001) {
        l = Math.sin((1 - u) * angle) / Math.sin(angle);
        r = Math.sin(u * angle) / Math.sin(angle);
      }
      if (dot < 0) r = -r;
    }
    for (let k = 0; k < n; k++) {
      const x = data[a + k]!,
        y = data[b + k]!;
      out[k] = cubic
        ? x * (1 - 3 * u * u + 2 * u * u * u) +
          y * (3 * u * u - 2 * u * u * u) +
          dt * (data[a + n + k]! * u * (1 - u) ** 2 - data[b - n + k]! * u * u * (1 - u))
        : l * x + r * y;
    }
    if (quat) {
      const len = Math.hypot(...out) || 1;
      for (let k = 0; k < n; k++) out[k] = out[k]! / len;
    }
    return out;
  };
}
// Imported meshes already include their static node transform and normalization.
// Convert joint matrices into that same space, preserving the shared vertex streams.
export function attachClip(geometry: Geometry3D, bytes: ArrayBuffer, style: Options) {
  const { doc, values } = meshReader(bytes);
  const clip = doc.animations?.[style.clip] as { channels: Channel[]; samplers: Sampler[] } | undefined;
  if (!clip) return;
  if (
    !Array.isArray(doc.nodes) ||
    doc.nodes.length > 4096 ||
    !Array.isArray(clip.channels) ||
    clip.channels.length > 4096
  )
    throw Error('glTF 动画过大');
  const poses: Pose[] = doc.nodes.map((n: Pose) => ({ ...n }));
  const parents = new Map<number, number>();
  poses.forEach((p, i) => p.children?.forEach((child) => parents.set(child, i)));
  const pieces: Segment[] = [];
  const raw = mergeScene(doc, values, pieces);
  const { scale, center } = normalizeMesh(raw.positions);
  const N = [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, ...center.map((v) => -scale * v), 1];
  const count = geometry.vertexCount;
  if (raw.positions.length !== count * 3) throw Error('请先关闭网格简化再播放动画');
  let duration = 0,
    trackBytes = 0;
  const channels = clip.channels.map(({ sampler, target }) => {
    const channel = clip.samplers[sampler],
      node = poses[target.node];
    if (!channel || !node || !['translation', 'scale', 'rotation', 'weights'].includes(target.path))
      throw Error('不支持的动画通道');
    const times = values(channel.input, 1),
      weights = target.path === 'weights';
    const width = weights ? doc.meshes[node.mesh!]?.primitives[0]?.targets?.length : target.path === 'rotation' ? 4 : 3;
    if (!width || width > 64) throw Error('变形权重数量无效');
    const output = values(channel.output, weights ? 1 : width);
    trackBytes += times.byteLength + output.byteLength;
    if (!times.length || trackBytes > 48 * 1024 ** 2) throw Error('动画轨道为空或超过 48 MiB');
    const sample = keys(times, output, width, channel.interpolation ?? 'LINEAR', target.path === 'rotation');
    duration = Math.max(duration, times[times.length - 1]!);
    return (t: number) => {
      node[target.path] = sample(t);
    };
  });
  const joints = new Float32Array(count * 4),
    weights = new Float32Array(count * 4);
  const bones: { node: number; bind: Matrix }[] = [];
  const targets: { positions: Float32Array; normals: Float32Array }[] = [];
  const morphKeys: { node: number; index: number }[] = [];
  for (const seg of pieces) {
    const node = poses[seg.node]!,
      p = seg.primitive;
    const transform = multiply(N, seg.matrix),
      undo = inverse(transform);
    const skin = node.skin === undefined ? undefined : (doc.skins?.[node.skin] as Skin);
    const start = bones.length;
    const normalSource = p.attributes.NORMAL === undefined ? undefined : values(p.attributes.NORMAL, 3);
    const normalTransform = inverse(seg.matrix);
    const transformNormal = (v: Float32Array, offset: number) =>
      [0, 4, 8].map(
        (j) =>
          normalTransform[j]! * v[offset]! +
          normalTransform[j + 1]! * v[offset + 1]! +
          normalTransform[j + 2]! * v[offset + 2]!,
      );
    if (skin) {
      if (!skin.joints.length || start + skin.joints.length > 4096) throw Error('骨骼数量超限');
      const ibm = skin.inverseBindMatrices === undefined ? undefined : values(skin.inverseBindMatrices, 16);
      if (ibm && ibm.length !== skin.joints.length * 16) throw Error('逆绑定矩阵不完整');
      skin.joints.forEach((id, j) =>
        bones.push({ node: id, bind: multiply(ibm ? Array.from(ibm.subarray(j * 16, j * 16 + 16)) : identity, undo) }),
      );
      const indices = values(p.attributes.JOINTS_0!, 4),
        w = values(p.attributes.WEIGHTS_0!, 4);
      for (let j = 0; j < seg.count; j++) {
        const at = (seg.source?.[j] ?? j) * 4,
          offset = (seg.start + j) * 4;
        let total = 0;
        for (let k = 0; k < 4; k++) {
          const id = indices[at + k]!,
            v = w[at + k]!;
          if (!Number.isInteger(id) || id < 0 || id >= skin.joints.length || !(v >= 0)) throw Error('骨骼权重无效');
          joints[offset + k] = start + id;
          weights[offset + k] = v;
          total += v;
        }
        if (!total) throw Error('缺少骨骼权重');
        for (let k = 0; k < 4; k++) weights[offset + k] = weights[offset + k]! / total;
      }
    } else {
      if (start >= 4096) throw Error('动画部件数量超限');
      bones.push({ node: seg.node, bind: undo });
      for (let j = seg.start; j < seg.start + seg.count; j++) {
        joints[4 * j] = start;
        weights[4 * j] = 1;
      }
    }
    for (let k = 0; k < (p.targets?.length ?? 0); k++) {
      let idx = morphKeys.findIndex((key) => key.node === seg.node && key.index === k);
      if (idx < 0) {
        if (targets.length >= 64 || (targets.length + 1) * count * 24 > 48 * 1024 ** 2) throw Error('变形数据过大');
        idx = targets.length;
        morphKeys.push({ node: seg.node, index: k });
        targets.push({ positions: new Float32Array(count * 3), normals: new Float32Array(count * 3) });
      }
      const target = p.targets![k]!;
      for (const kind of ['POSITION', 'NORMAL']) {
        if (target[kind] === undefined) continue;
        const delta = values(target[kind]!, 3),
          out = targets[idx]!;
        for (let j = 0; j < seg.count; j++) {
          const at = (seg.source?.[j] ?? j) * 3;
          if (at + 3 > delta.length) throw Error('变形顶点数量无效');
          const xyz = kind === 'POSITION' ? worldPoint(transform, delta, at, 0) : transformNormal(delta, at);
          if (kind === 'NORMAL') {
            const divisor = normalSource ? Math.hypot(...transformNormal(normalSource, at)) || 1 : 1;
            for (let k = 0; k < 3; k++) xyz[k]! *= (style.normals === 1 ? -1 : 1) / divisor;
          }
          (kind === 'POSITION' ? out.positions : out.normals).set(xyz, (seg.start + j) * 3);
        }
      }
    }
  }
  const matrices = new Float32Array(bones.length * 16);
  const morph = new Float32Array(targets.length);
  let previous = -1,
    lastTime = 0;
  function update(time: number) {
    lastTime = time;
    const t = time * style.clipSpeed + style.clipOffset;
    const phase =
      duration <= 0
        ? 0
        : style.playback === 1
          ? Math.min(t, duration)
          : style.playback === 2
            ? duration - Math.abs((t % (2 * duration)) - duration)
            : t % duration;
    if (phase === previous) return;
    previous = phase;
    for (const animate of channels) animate(phase);
    const computed = new Map<number, Matrix>();
    function world(id: number, depth = 0): Matrix {
      const existing = computed.get(id);
      if (existing) return existing;
      if (depth > 100 || !poses[id]) throw Error('无效骨骼层级');
      const matrix = multiply(parents.has(id) ? world(parents.get(id)!, depth + 1) : N, local(poses[id]!));
      computed.set(id, matrix);
      return matrix;
    }
    for (let j = 0; j < bones.length; j++) {
      const bone = bones[j]!;
      matrices.set(multiply(world(bone.node), bone.bind), 16 * j);
    }
    for (let i = 0; i < morph.length; i++) {
      const key = morphKeys[i]!,
        pose = poses[key.node]!;
      morph[i] = pose.weights?.[key.index] ?? doc.meshes[pose.mesh!]?.weights?.[key.index] ?? 0;
    }
    if (geometry.skinning) geometry.updateSkinningMatrices(matrices);
    if (morph.length) geometry.setMorphWeights(morph);
  }
  if (targets.length) geometry.setMorphTargets(targets, morph);
  update(0);
  geometry.setSkinning({ joints, weights, jointMatrices: matrices });
  return Object.assign(update, {
    configure(next: Options) {
      style = next;
      update(lastTime);
    },
  });
}
