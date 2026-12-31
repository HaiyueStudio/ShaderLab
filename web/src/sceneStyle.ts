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
  material: [-1, -1, 65535],
  part: [-1, -1, 65535],
  bloom: [1.45, 0, 6],
  threshold: [0.52, 0, 5],
  spread: [3.5, 0.1, 12],
  exposure: [1, 0.01, 8],
  reflection: [0, 0, 1],
  refraction: [0, 0, 1],
  fresnel: [0, 0, 3],
  shadow: [0, 0, 1],
} as const;
export type Options = Record<keyof typeof settings | keyof typeof sliders, number>;
export function options(input?: Partial<Options>) {
  const result = {} as Options;
  for (const key of Object.keys({ ...sliders, ...settings }) as (keyof Options)[]) {
    const v = input?.[key];
    const list = settings[key as keyof typeof settings];
    const [fallback, min, max] = list ? ([0, 0, list.length - 1] as const) : sliders[key as keyof typeof sliders];
    result[key] =
      typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
        ? list || key === 'part' || key === 'material'
          ? Math.round(v)
          : v
        : fallback;
  }
  return result;
}
export const extraShapes = ['plane', 'cylinder', 'capsule', 'compare'];
export const outputs = ['Basic', 'UV Grid', 'PBR Base', 'PBR Normal', 'PBR Roughness', 'PBR Emissive', 'PBR Multi'];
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
  path?: { start: number[]; end: number[]; duration: number } | undefined;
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
    path:
      path && vector(path.start, 4) && vector(path.end, 4) && Number.isFinite(path.duration) && path.duration > 0
        ? { ...path }
        : undefined,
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
  reflection: '反射',
  refraction: '折射',
  fresnel: '菲涅尔边缘光',
  shadow: '接触阴影',
};
