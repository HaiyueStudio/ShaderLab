import type { ShaderRuntime } from './runtime.js';
import { parseMesh } from './glb.js';
import { decodeHDR } from './environment.js';

type SceneSnapshot = ReturnType<ShaderRuntime['sceneSnapshot']>;
const vector = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
const camera = (v: unknown) => vector(v, 4) && v[0]! > 0 && v[2]! >= 0 && v[2]! <= Math.PI && v[3]! > 0 && v[3]! < 180;

// Runtime decodes binary resources during upload. Backup preflight must also
// validate them before accepting an optional attachment, without a GPU.
export function parseScene(value: unknown, passes: readonly string[], preflight = false): SceneSnapshot {
  const { saved: s, model, sky } = (value ?? {}) as SceneSnapshot;
  if (!s || typeof s !== 'object' || Array.isArray(s) || (s.version !== undefined && s.version !== 1))
    throw Error('不支持的场景版本');
  const fov = s.fov === undefined ? 45 : s.fov,
    env = s.env === undefined ? 1 : s.env;
  if (!camera([s.radius, s.theta, s.phi, fov]) || !Number.isFinite(s.spin)) throw Error('镜头参数无效');
  if (
    s.path !== undefined &&
    (!camera(s.path?.start) || !camera(s.path.end) || !Number.isFinite(s.path.duration) || s.path.duration <= 0)
  )
    throw Error('镜头路径无效');
  const uv = s.uv;
  if (!uv || ![uv.x, uv.y, uv.u, uv.v, uv.angle].every(Number.isFinite) || typeof uv.wire !== 'boolean')
    throw Error('UV 参数缺失或无效');
  if (
    !vector(s.direction, 3) ||
    Math.hypot(...s.direction) < 0.0001 ||
    typeof s.color !== 'string' ||
    !/^#[0-9a-f]{6}$/i.test(s.color) ||
    ![s.intensity, env].every(Number.isFinite) ||
    s.intensity < 0 ||
    s.intensity > 100 ||
    env < 0 ||
    env > 5
  )
    throw Error('灯光参数无效');
  if (!['sphere', 'box', 'torus', 'plane', 'cylinder', 'capsule', 'GLB', 'compare'].includes(s.shape))
    throw Error('模型类型无效');
  if (
    !['Basic', 'UV Grid', 'PBR Base', 'PBR Normal', 'PBR Roughness', 'PBR Emissive', 'PBR Multi'].includes(s.output) ||
    (s.checker !== undefined && typeof s.checker !== 'boolean')
  )
    throw Error('材质无效');
  for (const field of ['base', 'normal', 'roughness', 'emissive'] as const) {
    const id = s.maps?.[field];
    if (id !== 'none' && !passes.includes(id)) throw Error('找不到材质通道 ' + field);
  }
  if (s.shape === 'GLB') {
    if (!(model instanceof ArrayBuffer) || model.byteLength > 32 * 1024 ** 2) throw Error('GLB 模型缺失或过大');
    if (preflight) parseMesh(model);
  } else if (model !== undefined) throw Error('模型引用不匹配');
  if (sky instanceof ArrayBuffer) {
    if (sky.byteLength > 96 * 1024 ** 2) throw Error('HDR 过大');
    if (preflight) decodeHDR(new Uint8Array(sky));
  } else if (sky !== undefined && !['Studio', 'Ice', 'Dusk'].includes(sky)) throw Error('环境贴图无效');
  return { saved: { ...s, version: 1, fov, env, checker: s.checker ?? false }, model, sky };
}
