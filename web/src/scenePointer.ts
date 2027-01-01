import { visitPose } from './poseTree.js';
import { attributes, worldPoint } from './meshInfo.js';
import { treeFor, treeThreshold, visitRay } from './meshTree.js';
import type { Camera3D, Geometry3D, SphericalTransform3D } from '@haiyue/engine';

/** Return bottom-left shader UVs for the visible surface of the preview mesh.
 * The preview object has an identity transform and the camera has no parent.
 * Use the actual triangles, including separate UVs at cube edges and seams. */
export type Hit = { part?: number; material?: number; point: number[]; normal: number[]; uv: [number, number] };
type CachedHit = { camera: number[]; params: number[]; result: Hit | undefined };
const hits = new WeakMap<Geometry3D, CachedHit>();
export function sceneUV(
  geometry: Geometry3D,
  camera: SphericalTransform3D,
  lens: Pick<Camera3D, 'near' | 'far' | 'fov'>,
  aspect: number,
  x: number,
  y: number,
) {
  const uv = sceneHit(geometry, camera, lens, aspect, x, y)?.uv;
  return uv ? ([uv[0], uv[1]] as [number, number]) : undefined;
}
// Basic/PBR material previews use the engine's vertex program. Evaluate its
// palette only for pointer events. Reuse scratch memory without invalidating
// the original mesh's acceleration structure.
const animated = new WeakMap<
  Geometry3D,
  {
    positions: Float32Array;
    normals: Float32Array;
    version: number;
    morph: number;
    ready: Uint32Array;
    stamp: number;
    matrix: Float64Array;
  }
>();
function samplePose(g: Geometry3D) {
  const skin = g.skinning!;
  let cache = animated.get(g);
  if (!cache) {
    cache = {
      matrix: new Float64Array(16),
      stamp: 0,
      ready: new Uint32Array(g.vertexCount),
      positions: new Float32Array(g.positions.length),
      normals: new Float32Array(g.positions.length),
      version: -1,
      morph: -1,
    };
    animated.set(g, cache);
  }
  if (cache.version !== skin.version || cache.morph !== g.morphVersion) {
    cache.version = skin.version;
    cache.morph = g.morphVersion;
    if (++cache.stamp >= 0xffffffff) {
      cache.ready.fill(0);
      cache.stamp = 1;
    }
  }
  return cache;
}
function vertex(g: Geometry3D, cache: ReturnType<typeof samplePose>, j: number) {
  if (cache.ready[j] === cache.stamp) return;
  cache.ready[j] = cache.stamp;
  const skin = g.skinning!,
    m = skin.jointMatrices;
  const k = j * 3;
  let x = g.positions[k]!,
    y = g.positions[k + 1]!,
    z = g.positions[k + 2]!,
    a = g.normals?.[k] ?? 0,
    b = g.normals?.[k + 1] ?? 0,
    c = g.normals?.[k + 2] ?? 0;
  for (let t = 0; t < g.morphTargets.length; t++) {
    const w = g.morphWeights[t]!,
      d = g.morphTargets[t]!;
    if (!w) continue;
    if (d.positions) {
      x += w * d.positions[k]!;
      y += w * d.positions[k + 1]!;
      z += w * d.positions[k + 2]!;
    }
    if (d.normals) {
      a += w * d.normals[k]!;
      b += w * d.normals[k + 1]!;
      c += w * d.normals[k + 2]!;
    }
  }
  const blend = cache.matrix;
  blend.fill(0);
  for (let l = j * 4; l < j * 4 + 4; l++) {
    const w = skin.weights[l]!;
    if (!w) continue;
    const base = skin.joints[l]! * 16;
    for (let i = 0; i < 15; i++) blend[i]! += w * m[base + i]!;
  }
  for (let i = 0; i < 3; i++)
    cache.positions[k + i] = blend[i]! * x + blend[4 + i]! * y + blend[8 + i]! * z + blend[12 + i]!;
  // Cofactor columns, divided by determinant sign before normalizing.
  const xx = blend[0]!,
    xy = blend[1]!,
    xz = blend[2]!,
    yx = blend[4]!,
    yy = blend[5]!,
    yz = blend[6]!,
    zx = blend[8]!,
    zy = blend[9]!,
    zz = blend[10]!;
  const ux = yy * zz - yz * zy,
    uy = yz * zx - yx * zz,
    uz = yx * zy - yy * zx;
  const det = xx * ux + xy * uy + xz * uz;
  let nx = ux * a + (zy * xz - zz * xy) * b + (xy * yz - xz * yy) * c;
  let ny = uy * a + (zz * xx - zx * xz) * b + (xz * yx - xx * yz) * c;
  let nz = uz * a + (zx * xy - zy * xx) * b + (xx * yy - xy * yx) * c;
  if (Math.hypot(nx, ny, nz) < 1e-12) {
    nx = a;
    ny = b;
    nz = c;
  }
  const inv = (det < 0 ? -1 : 1) / (Math.hypot(nx, ny, nz) || 1);
  cache.normals[k] = nx * inv;
  cache.normals[k + 1] = ny * inv;
  cache.normals[k + 2] = nz * inv;
}
export function sceneHit(
  geometry: Geometry3D,
  camera: SphericalTransform3D,
  lens: Pick<Camera3D, 'near' | 'far' | 'fov'>,
  aspect: number,
  x: number,
  y: number,
): Hit | undefined {
  const { indices, textureCoordinates, textureCoordinateLayout } = geometry;
  const uv = textureCoordinates.get(textureCoordinateLayout[0] ?? 0);
  if (!indices || !uv || !(aspect > 0)) return;
  // Perspective ray, with t measured along the camera's forward axis.
  const info = attributes?.get(geometry),
    model = info?.matrix;
  const m = camera.localMatrix,
    halfHeight = Math.tan(lens.fov / 2);
  const side = info?.face ?? 0;
  const params = [
    aspect,
    x,
    y,
    lens.near,
    lens.far,
    lens.fov,
    side,
    geometry.skinning?.version ?? 0,
    geometry.morphVersion ?? 0,
    ...(model ?? []),
  ];
  const cached = hits.get(geometry);
  if (
    cached &&
    cached.params.length === params.length &&
    params.every((v, i) => v === cached.params[i]) &&
    cached.camera.every((v, i) => v === m[i])
  )
    return cached.result;
  const animatedPose = geometry.skinning ? samplePose(geometry) : undefined;
  const pose = animatedPose ?? geometry;
  const p = pose.positions;
  const sx = (2 * x - 1) * aspect * halfHeight,
    sy = (2 * y - 1) * halfHeight;
  const world = [0, 1, 2].map((j) => m[j]! * sx + m[j + 4]! * sy - m[j + 8]!);
  // Transform the ray instead of rebuilding the triangle tree after a pose edit.
  const origin = [m[12]!, m[13]!, m[14]!];
  const inverse = (v: number[], w: number) => {
    if (!model) return v;
    const scale2 = model[0]! ** 2 + model[1]! ** 2 + model[2]! ** 2;
    return [0, 4, 8].map((k) => v.reduce((sum, a, j) => sum + (a - w * model[j + 12]!) * model[k + j]!, 0) / scale2);
  };
  const local = inverse(origin, 1),
    d = inverse(world, 0);
  const dx = d[0]!,
    dy = d[1]!,
    dz = d[2]!;
  let nearest = lens.far,
    result: Hit | undefined;
  // Möller–Trumbore. The engine's RayHit omits the triangle and barycentric
  // weights needed for interpolation. Only run this loop on pointer input.
  let face = Infinity;
  const scan = (begin: number, end: number, order?: Uint32Array) => {
    for (let slot = begin; slot < end; slot++) {
      const i = order ? order[slot]! : 3 * slot;
      const a = indices[i]!,
        b = indices[i + 1]!,
        c = indices[i + 2]!;
      if (animatedPose) {
        vertex(geometry, animatedPose, a);
        vertex(geometry, animatedPose, b);
        vertex(geometry, animatedPose, c);
      }
      const ax = p[3 * a]!,
        ay = p[3 * a + 1]!,
        az = p[3 * a + 2]!;
      const ex = p[3 * b]! - ax,
        ey = p[3 * b + 1]! - ay,
        ez = p[3 * b + 2]! - az;
      const fx = p[3 * c]! - ax,
        fy = p[3 * c + 1]! - ay,
        fz = p[3 * c + 2]! - az;
      const px = dy * fz - dz * fy,
        py = dz * fx - dx * fz,
        pz = dx * fy - dy * fx;
      const det = ex * px + ey * py + ez * pz;
      if (side === 2 ? Math.abs(det) <= 1e-9 : side === 1 ? det >= -1e-9 : det <= 1e-9) continue;
      const tx = local[0]! - ax,
        ty = local[1]! - ay,
        tz = local[2]! - az;
      const u = (tx * px + ty * py + tz * pz) / det;
      if (u < -1e-7 || u > 1.0000001) continue;
      const qx = ty * ez - tz * ey,
        qy = tz * ex - tx * ez,
        qz = tx * ey - ty * ex;
      const v = (dx * qx + dy * qy + dz * qz) / det;
      if (v < -1e-7 || u + v > 1.0000001) continue;
      const t = (fx * qx + fy * qy + fz * qz) / det;
      if (t < lens.near || t >= lens.far || t > nearest || (t === nearest && i >= face)) continue;
      face = i;
      nearest = t;
      const w = 1 - u - v;
      const n = pose.normals;
      const normal = n
        ? [0, 1, 2].map((j) => w * n[3 * a + j]! + u * n[3 * b + j]! + v * n[3 * c + j]!)
        : [ey * fz - ez * fy, ez * fx - ex * fz, ex * fy - ey * fx];
      const nWorld = model ? worldPoint(model, normal, 0, 0) : normal;
      const len = Math.hypot(...nWorld) || 1;
      result = {
        ...(info?.extra ? { material: info.extra[12 * a + 10]!, part: info.extra[12 * a + 11]! } : {}),
        point: origin.map((v, k) => v + world[k]! * t),
        normal: nWorld.map((v) => v / len),
        uv: [
          w * uv[2 * a]! + u * uv[2 * b]! + v * uv[2 * c]!,
          1 - (w * uv[2 * a + 1]! + u * uv[2 * b + 1]! + v * uv[2 * c + 1]!),
        ],
      };
    }
  };
  if (animatedPose && indices.length >= treeThreshold) visitPose(geometry, local, d, lens.near, lens.far, scan);
  else if (indices.length >= treeThreshold)
    visitRay(
      treeFor(p, indices),
      model ? new Float32Array([...new Array(12).fill(0), ...local, 1]) : m,
      [dx, dy, dz],
      lens.near,
      lens.far,
      scan,
    );
  else scan(0, indices.length / 3);
  hits.set(geometry, { camera: Array.from(m), params, result });
  return result;
}
