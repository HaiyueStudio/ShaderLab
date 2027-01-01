export const inspections = [
  'Shader',
  'UV',
  'Normal',
  'Position',
  'Depth',
  'Wire',
  'Color',
  'Material',
  'Grid',
  'Axes',
  'Bounds',
  'Normals',
] as const;
export const tones = ['Linear', 'ACES', 'Reinhard'] as const;
export const faces = ['Front', 'Back', 'Double'] as const;
export const blending = ['Opaque', 'Alpha', 'Additive', 'Premultiplied'] as const;
export const qualities = ['Auto', 'Economy', 'Balanced', 'High'] as const;
export const normalModes = ['Original', 'Flip', 'Recalculate'] as const;
export const uvModes = ['UV0', 'UV1', 'Box', 'Sphere'] as const;
export const settings = {
  detail: ['原始网格', '简化至 75%', '简化至 50%', '简化至 25%'],
  layers: ['单层', '双层', '四层'],
  particles: ['关闭', '表面喷射', '消散与重组', '点云'],
  gyroAxis: ['XY', 'X', 'Y', 'YX'],
  post: ['关闭', 'FXAA', 'SSAO + FXAA', 'GTAO + FXAA', '轮廓', '运动模糊'],
  lightShadow: ['关闭', '开启'],
  playback: ['循环', '单次', '往返'],
  inspect: inspections,
  face: faces,
  blend: blending,
  tone: tones,
  quality: qualities,
  normals: normalModes,
  projection: uvModes,
};
export const sliders = {
  x: [0, -5, 5],
  y: [0, -5, 5],
  z: [0, -5, 5],
  rx: [0, -360, 360],
  ry: [0, -360, 360],
  rz: [0, -360, 360],
  scale: [1, 0.01, 10],
  clip: [-1, -1, 65535],
  clipSpeed: [1, 0, 4],
  clipOffset: [0, 0, 3600],
  material: [-1, -1, 65535],
  part: [-1, -1, 65535],
  bloom: [1.45, 0, 6],
  threshold: [0.52, 0, 5],
  spread: [3.5, 0.1, 12],
  exposure: [1, 0.01, 8],
  ssr: [0, 0, 1],
  reflection: [0, 0, 1],
  refraction: [0, 0, 1],
  fresnel: [0, 0, 3],
  shadow: [0, 0, 1],
  particleSize: [1, 0.1, 6],
  gyroX: [1, -4, 4],
  gyroY: [1, -4, 4],
} as const;
export type Options = Record<keyof typeof settings | keyof typeof sliders, number>;
export const spatialEffects: readonly (keyof Options)[] = [
  'particles',
  'particleSize',
  'inspect',
  'face',
  'blend',
  'tone',
  'quality',
  'bloom',
  'threshold',
  'spread',
  'exposure',
  'layers',
  'ssr',
  'reflection',
  'refraction',
  'fresnel',
  'shadow',
];
export function availableOption(key: keyof Options, spatial: boolean, animated: boolean) {
  if (spatialEffects.includes(key)) return spatial;
  if (key === 'lightShadow' || key === 'post') return !spatial;
  if (key === 'playback' || key.startsWith('clip')) return animated;
  return true;
}
export function options(input?: Partial<Options>) {
  const result = {} as Options;
  for (const key of Object.keys({ ...sliders, ...settings }) as (keyof Options)[]) {
    const v = input?.[key];
    const list = settings[key as keyof typeof settings];
    const [fallback, min, max] = list ? ([0, 0, list.length - 1] as const) : sliders[key as keyof typeof sliders];
    result[key] =
      typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
        ? list || key === 'clip' || key === 'part' || key === 'material'
          ? Math.round(v)
          : v
        : fallback;
  }
  return result;
}
export const extraShapes = ['plane', 'cylinder', 'capsule', 'compare'];
export const outputs = ['Basic', 'UV Grid', 'PBR Base', 'PBR Normal', 'PBR Roughness', 'PBR Emissive', 'PBR Multi'];
export type CameraPath = { start: number[]; end: number[]; duration: number; keys?: number[][]; curve?: number };
export function cameraPath(path?: CameraPath) {
  const valid = (v: unknown): v is number[] =>
    Array.isArray(v) &&
    v.length === 4 &&
    v.every(Number.isFinite) &&
    v[0] > 0 &&
    v[2] >= 0 &&
    v[2] <= Math.PI &&
    v[3] > 0 &&
    v[3] < 180;
  if (!path || !valid(path.start) || !valid(path.end) || !Number.isFinite(path.duration) || path.duration <= 0) return;
  const keys =
    Array.isArray(path.keys) && path.keys.length <= 30 && path.keys.every(valid) ? path.keys.map((k) => [...k]) : [];
  return {
    start: [...path.start],
    end: [...path.end],
    duration: path.duration,
    ...(keys.length ? { keys } : {}),
    ...(Number.isInteger(path.curve) && path.curve! >= 0 && path.curve! <= 5 ? { curve: path.curve! } : {}),
  };
}
export type SceneView = {
  target: number[];
  gyroCamera: boolean;
  shape: string;
  fov: number;
  spin: number;
  direction: number[];
  color: string;
  intensity: number;
  output: string;
  maps: { base: string; normal: string; roughness: string; emissive: string };
  checker: boolean;
  path?: CameraPath | undefined;
  options: Options;
  skyPreset?: string | undefined;
};
export function sceneView(raw?: Partial<SceneView>, hasSky = false): SceneView {
  const number = (n: number | undefined, d: number, l: number, h: number) =>
    typeof n === 'number' && Number.isFinite(n) && n >= l && n <= h ? n : d;
  const vector = (a: unknown, len: number): a is number[] =>
    Array.isArray(a) && a.length === len && a.every(Number.isFinite);
  const path = raw?.path;
  const maps = { base: 'image', normal: 'none', roughness: 'none', emissive: 'none' };
  for (const key of Object.keys(maps) as (keyof typeof maps)[]) {
    const value = raw?.maps?.[key];
    if (typeof value === 'string' && value.length < 64) maps[key] = value;
  }
  return {
    target: vector(raw?.target, 3) ? [...raw.target] : [0, 0, 0],
    gyroCamera: raw?.gyroCamera === true,
    shape: raw?.shape && extraShapes.includes(raw.shape) ? raw.shape : '',
    spin: number(raw?.spin, 0, -3600, 3600),
    fov: number(raw?.fov, 45, 1, 179),
    direction: vector(raw?.direction, 3) && Math.hypot(...raw.direction) > 0.0001 ? [...raw.direction] : [-0.6, -1, -1],
    color: raw?.color && /^#[a-f0-9]{6}$/i.test(raw.color) ? raw.color : '#ffffff',
    intensity: number(raw?.intensity, 3, 0, 100),
    output: raw?.output && outputs.includes(raw.output) ? raw.output : hasSky ? 'PBR Base' : 'Basic',
    maps,
    checker: raw?.checker === true,
    path: cameraPath(path),
    options: options(raw?.options),
    skyPreset: raw?.skyPreset && ['Studio', 'Ice', 'Dusk'].includes(raw.skyPreset) ? raw.skyPreset : undefined,
  };
}
export const cameras = [
  ['正视', 0, Math.PI / 2],
  ['侧视', Math.PI / 2, Math.PI / 2],
  ['俯视', 0, 0.01],
  ['等轴测', Math.PI / 4, Math.acos(1 / Math.sqrt(3))],
] as const;
export const labels: Record<keyof Options, string> = {
  detail: '网格细节 · 保留边界',
  particles: '空间粒子',
  particleSize: '粒子尺寸',
  gyroAxis: '陀螺仪轴向',
  gyroX: '横向灵敏度',
  gyroY: '纵向灵敏度',
  post: '引擎后期 · Image 3D',
  lightShadow: '方向光阴影 · PBR',
  clip: 'glTF 动画',
  clipSpeed: '动画速度',
  clipOffset: '动画偏移（秒）',
  playback: '动画播放',
  inspect: '网格检查',
  face: '可见面',
  blend: '混合',
  tone: '色调映射',
  quality: '体积质量',
  normals: '法线',
  projection: 'UV 投影',
  x: '位置 X',
  y: '位置 Y',
  z: '位置 Z',
  rx: '旋转 X °',
  ry: '旋转 Y °',
  rz: '旋转 Z °',
  scale: '模型缩放',
  material: '材质 ID · -1 全部',
  part: '子网格 ID · -1 全部',
  bloom: '辉光强度',
  threshold: '辉光阈值',
  spread: '辉光半径',
  exposure: '曝光',
  ssr: '屏幕空间反射 · SSR',
  layers: '体积分层 · Volume',
  reflection: '反射',
  refraction: '折射',
  fresnel: '菲涅尔边缘光',
  shadow: '接触阴影',
};
