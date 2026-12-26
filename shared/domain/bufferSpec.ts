import type { ShaderPass } from './model.js';
export function targetSpec(pass: ShaderPass, w: number, h: number, cap: 'rgba32float' | 'rgba16float') {
  const config = pass.id === 'image' ? undefined : pass.target;
  const scale = config?.scale ?? 1;
  const width = config?.width ?? Math.max(1, Math.floor(w * scale));
  const height = config?.height ?? Math.max(1, Math.floor(h * scale));
  const format =
    pass.id === 'image'
      ? 'rgba8unorm'
      : config?.format === 'rgba8unorm' || config?.format === 'rgba16float'
        ? config.format
        : cap;
  const bytes = width * height * (format === 'rgba32float' ? 16 : format === 'rgba16float' ? 8 : 4);
  return { width, height, format, bytes } as const;
}
