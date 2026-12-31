import {attributes} from './meshInfo.js';
import { treeFor, treeThreshold, visitRay } from './meshTree.js';
import type { Camera3D, Geometry3D, SphericalTransform3D } from '@haiyue/engine';

/** Return bottom-left shader UVs for the visible surface of the preview mesh.
 * The preview object has an identity transform and the camera has no parent.
 * Use the actual triangles, including separate UVs at cube edges and seams. */
export type Hit = { point: number[]; normal: number[]; uv: [number, number] };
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
export function sceneHit(
  geometry: Geometry3D,
  camera: SphericalTransform3D,
  lens: Pick<Camera3D, 'near' | 'far' | 'fov'>,
  aspect: number,
  x: number,
  y: number,
): Hit | undefined {
  const { positions: p, indices, textureCoordinates, textureCoordinateLayout } = geometry;
  const uv = textureCoordinates.get(textureCoordinateLayout[0] ?? 0);
  if (!indices || !uv || !(aspect > 0)) return;
  // Perspective ray, with t measured along the camera's forward axis.
  const m = camera.localMatrix,
    halfHeight = Math.tan(lens.fov / 2);
  const side=attributes?.get(geometry)?.face??0;
  const params = [aspect, x, y, lens.near, lens.far, lens.fov];
  const cached = hits.get(geometry);
  if (cached && params.every((v, i) => v === cached.params[i]) && cached.camera.every((v, i) => v === m[i]))
    return cached.result;
  const sx = (2 * x - 1) * aspect * halfHeight,
    sy = (2 * y - 1) * halfHeight;
  const dx = m[0]! * sx + m[4]! * sy - m[8]!;
  const dy = m[1]! * sx + m[5]! * sy - m[9]!;
  const dz = m[2]! * sx + m[6]! * sy - m[10]!;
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
      if(side===2?Math.abs(det)<=1e-9:side===1?det>=-1e-9:det<=1e-9)continue;
      const tx = m[12]! - ax,
        ty = m[13]! - ay,
        tz = m[14]! - az;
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
      const n = geometry.normals;
      const normal = n
        ? [0, 1, 2].map((j) => w * n[3 * a + j]! + u * n[3 * b + j]! + v * n[3 * c + j]!)
        : [ey * fz - ez * fy, ez * fx - ex * fz, ex * fy - ey * fx];
      const len = Math.hypot(...normal) || 1;
      result = {
        point: [m[12]! + dx * t, m[13]! + dy * t, m[14]! + dz * t],
        normal: normal.map((v) => v / len),
        uv: [
          w * uv[2 * a]! + u * uv[2 * b]! + v * uv[2 * c]!,
          1 - (w * uv[2 * a + 1]! + u * uv[2 * b + 1]! + v * uv[2 * c + 1]!),
        ],
      };
    }
  };
  if (indices.length >= treeThreshold) visitRay(treeFor(p, indices), m, [dx, dy, dz], lens.near, lens.far, scan);
  else scan(0, indices.length / 3);
  hits.set(geometry, { camera: Array.from(m), params, result });
  return result;
}
