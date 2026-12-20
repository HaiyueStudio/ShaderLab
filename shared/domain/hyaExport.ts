export interface HyaExportOptions {width: number; height: number; duration: number; loop: boolean; unlimited: boolean}
export const DEFAULT_HYA_EXPORT: Readonly<HyaExportOptions> = Object.freeze({width: 512, height: 512, duration: 60, loop: true, unlimited: false});
export function hyaExportOptions(input: Partial<HyaExportOptions> = {}): HyaExportOptions {
  const options = {...DEFAULT_HYA_EXPORT, ...input};
  if (![options.width, options.height].every(value => Number.isSafeInteger(value) && value >= 1 && value <= 2048))
    throw Error('HYA 画面宽高须为 1–2048。');
  if (typeof options.loop !== 'boolean' || typeof options.unlimited !== 'boolean') throw Error('HYA 播放设置无效。');
  // Duration remains the finite authored sampling span; the player's clock does not end or wrap.
  if (options.unlimited) {options.duration = DEFAULT_HYA_EXPORT.duration; options.loop = false;}
  if (!Number.isFinite(options.duration) || options.duration < 1 || options.duration > 3600)
    throw Error('HYA 时长须为 1–3600 秒。');
  return options;
}
export function hyaFilename(name: string): string {
  const base = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/[. ]+$/g, '').trim().slice(0, 120) || 'ShaderLab-effect';
  return (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(base) ? 'ShaderLab-' : '') + base + '.hya';
}
