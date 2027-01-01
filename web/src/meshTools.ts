import { attachClip } from './modelClip.js';
import { attributes, identity, worldBounds } from './meshInfo.js';
import { generateNormals } from './glb.js';
import { type Options } from './sceneStyle.js';
import { preparedMesh } from './preparedModel.js';
import { type CartesianTransform3D, Geometry3D, createSphere3D, createPlane3D } from '@haiyue/engine';
import { simplified } from './meshDetail.js';
import { createCylinder3D } from '@haiyue/engine/geometry';
import { orientPreviewSphere } from '../../shared/dist/domain/previewGeometry.js';

export function extraMesh(name: string) {
  if (name === 'plane') return createPlane3D({ width: 2, height: 2 });
  if (name === 'cylinder')
    return createCylinder3D({ radiusTop: 0.75, radiusBottom: 0.75, height: 1.8, radialSegments: 64 });
  const sphere = orientPreviewSphere(createSphere3D({ radius: 0.65, widthSegments: 64, heightSegments: 40 }));
  for (let i = 1; i < sphere.positions.length; i += 3) sphere.positions[i]! += sphere.positions[i]! >= 0 ? 0.6 : -0.6;
  return sphere;
}
export type Transform = { x: number; y: number; u: number; v: number; angle: number; wire: boolean };
export const defaults: Transform = { x: 1, y: 1, u: 0, v: 0, angle: 0, wire: false };
export function transformed(base: Geometry3D, options: Transform, style?: Options) {
  const info = attributes.get(base),
    extra = info?.extra;
  let positions = base.positions,
    normals = base.normals,
    src = base.indices!;
  if (style) {
    if (extra && (style.part >= 0 || style.material >= 0)) {
      const filtered: number[] = [];
      for (let i = 0; i < src.length; i += 3) {
        const k = src[i]! * 12;
        if (
          (style.part < 0 || style.part === (extra?.[k + 11] ?? 0)) &&
          (style.material < 0 || style.material === (extra?.[k + 10] ?? 0))
        )
          filtered.push(src[i]!, src[i + 1]!, src[i + 2]!);
      }
      if (!filtered.length) throw Error('没有匹配的材质或子网格');
      src = new Uint32Array(filtered);
    }
    if (style.normals === 2) normals = generateNormals(positions, src);
    if (style.normals === 1) {
      normals = (normals ?? generateNormals(positions, src)).map((v) => -v);
      src = src.slice();
      for (let i = 0; i < src.length; i += 3) {
        const a = src[i]!;
        src[i] = src[i + 2]!;
        src[i + 2] = a;
      }
    }
  }
  const uv = base.textureCoordinates.get(base.textureCoordinateLayout[0] ?? 0)!.slice();
  const c = Math.cos((options.angle * Math.PI) / 180),
    s = Math.sin((options.angle * Math.PI) / 180);
  for (let i = 0; i < uv.length; i += 2) {
    if (style?.projection) {
      const k = i / 2,
        j = k * 3,
        x = base.positions[j]!,
        y = base.positions[j + 1]!,
        z = base.positions[j + 2]!;
      if (style.projection === 1 && extra) {
        uv[i] = extra[k * 12 + 8]!;
        uv[i + 1] = extra[k * 12 + 9]!;
      }
      if (style.projection === 2) {
        const a = Math.abs(base.normals?.[j] ?? 0),
          b = Math.abs(base.normals?.[j + 1] ?? 0),
          d = Math.abs(base.normals?.[j + 2] ?? 0);
        uv[i] = 0.5 + 0.5 * (a > Math.max(b, d) ? z : x);
        uv[i + 1] = 0.5 - 0.5 * (b > Math.max(a, d) ? z : y);
      }
      if (style.projection === 3) {
        uv[i] = 0.5 + Math.atan2(z, x) / (2 * Math.PI);
        uv[i + 1] = 0.5 - Math.asin(y / (Math.hypot(x, y, z) || 1)) / Math.PI;
      }
    }
    const x = (uv[i]! - 0.5) * options.x,
      y = (uv[i + 1]! - 0.5) * options.y;
    uv[i] = x * c - y * s + 0.5 + options.u;
    uv[i + 1] = x * s + y * c + 0.5 + options.v;
  }
  const lines = options.wire ? new Uint32Array(src.length * 2) : undefined;
  if (lines)
    for (let i = 0; i < src.length; i += 3)
      lines.set([src[i]!, src[i + 1]!, src[i + 1]!, src[i + 2]!, src[i + 2]!, src[i]!], i * 2);
  const result = new Geometry3D({
    positions,
    ...(normals ? { normals } : {}),
    indices: lines ?? src,
    topology: lines ? 'line-list' : 'triangle-list',
    textureCoordinates: [{ set: 0, data: uv }],
  });
  attributes.set(result, { extra, matrix: modelMatrix(style), face: style?.face });
  return result;
}
export function uvGrid() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  drawUVGrid(canvas.getContext('2d')!);
  return canvas;
}
export function drawUVGrid(ctx: CanvasRenderingContext2D) {
  ctx.font = '18px monospace';
  ctx.textAlign = 'center';
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 8; j++) {
      ctx.fillStyle = (i + j) % 2 ? '#137a88' : '#103755';
      ctx.fillRect(i * 64, j * 64, 64, 64);
      ctx.strokeStyle = '#6adce5';
      ctx.strokeRect(i * 64, j * 64, 64, 64);
      ctx.fillStyle = 'white';
      ctx.fillText('ABCDEFGH'[i]! + (8 - j), i * 64 + 32, j * 64 + 38);
    }
}

export function readMesh(buffer: ArrayBuffer) {
  const mesh = preparedMesh(buffer),
    result = new Geometry3D(mesh);
  attributes.set(result, { extra: mesh.extra, bytes: buffer });
  return result;
}

export function comparison(models: Geometry3D[]) {
  const positions: number[] = [],
    normals: number[] = [],
    indices: number[] = [],
    uv: number[] = [];
  models.forEach((g, i) => {
    const offset = positions.length / 3;
    g.indices!.forEach((v) => indices.push(v + offset));
    g.positions.forEach((v, k) => positions.push(0.46 * v + (k % 3 === 0 ? (i - 1) * 1.12 : 0)));
    g.normals!.forEach((v) => normals.push(v));
    g.textureCoordinates.get(g.textureCoordinateLayout[0] ?? 0)!.forEach((v) => uv.push(v));
  });
  return new Geometry3D({
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
    textureCoordinates: [{ set: 0, data: new Float32Array(uv) }],
  });
}

function modelMatrix(style?: Options) {
  if (!style || !(style.x || style.y || style.z || style.rx || style.ry || style.rz || style.scale !== 1)) return;
  // Preserve the original ShaderLab XYZ rotation order on both renderers.
  const rotate = (x: number, y: number, z: number) => {
    const a = (style.rx * Math.PI) / 180,
      b = (style.ry * Math.PI) / 180,
      c = (style.rz * Math.PI) / 180;
    [y, z] = [y * Math.cos(a) - z * Math.sin(a), z * Math.cos(a) + y * Math.sin(a)];
    [x, z] = [x * Math.cos(b) + z * Math.sin(b), z * Math.cos(b) - x * Math.sin(b)];
    return [x * Math.cos(c) - y * Math.sin(c), y * Math.cos(c) + x * Math.sin(c), z];
  };
  const f = style.scale;
  return [...rotate(f, 0, 0), 0, ...rotate(0, f, 0), 0, ...rotate(0, 0, f), 0, style.x, style.y, style.z, 1];
}
export function styledMesh(
  base: Geometry3D,
  uv: Transform,
  style?: Options,
  previous?: Geometry3D,
  transform?: CartesianTransform3D,
) {
  const bytes = attributes.get(base)?.bytes;
  const animation = style && style.clip >= 0 && bytes;
  if (animation && style.detail) throw Error('请先将网格细节设为原始网格，再播放 glTF 动画');
  base = simplified(base, style?.detail ?? 0);
  const key = JSON.stringify([
    uv.x,
    uv.y,
    uv.u,
    uv.v,
    uv.angle,
    uv.wire,
    style?.normals,
    style?.projection,
    style?.part,
    style?.material,
    style?.face,
    style?.clip,
    style?.playback,
    style?.clipSpeed,
    style?.clipOffset,
  ]);
  const prior = previous && attributes.get(previous);
  let result: Geometry3D;
  const matrix = modelMatrix(style);
  if (prior?.source === base && prior.key === key) {
    prior.matrix = matrix;
    result = previous!;
  } else {
    const edit =
      animation ||
      (style && (style.normals || style.projection || style.part >= 0 || style.material >= 0 || style.face));
    if (!edit && Object.keys(defaults).every((k) => uv[k as keyof Transform] === defaults[k as keyof Transform])) {
      result = matrix
        ? new Geometry3D({
            positions: base.positions,
            ...(base.normals ? { normals: base.normals } : {}),
            indices: base.indices!,
            textureCoordinates: [{ set: 0, data: base.textureCoordinates.get(base.textureCoordinateLayout[0] ?? 0)! }],
          })
        : base;
    } else result = transformed(base, uv, style);
    if (result !== base)
      attributes.set(result, {
        source: base,
        key,
        extra: attributes.get(base)?.extra,
        face: style?.face,
        matrix,
        ...(animation ? { play: attachClip(result, bytes, style) } : {}),
      });
  }
  transform?.setMatrix(new Float32Array(matrix ?? identity));
  return result;
}
export function fitGeometry(g: Geometry3D, fov: number, aspect: number) {
  const b = new Float32Array([Infinity, Infinity, Infinity, 0, -Infinity, -Infinity, -Infinity, 0]);
  for (const id of g.indices!)
    for (let k = 0; k < 3; k++) {
      const v = g.positions[id * 3 + k]!;
      b[k] = Math.min(b[k]!, v);
      b[k + 4] = Math.max(b[k + 4]!, v);
    }
  const bounds = worldBounds(b, attributes.get(g)?.matrix);
  const target = [0, 1, 2].map((k) => (bounds[k]! + bounds[k + 4]!) * 0.5);
  const radius = Math.hypot(...target.map((x, i) => bounds[i + 4]! - x));
  return {
    target,
    radius: Math.min(
      250,
      Math.max(0.05, (1.08 * radius) / Math.sin(Math.atan(Math.tan(fov / 2) * Math.min(1, Math.max(0.01, aspect))))),
    ),
  };
}
