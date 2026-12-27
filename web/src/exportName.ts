export function exportName(
  pattern: string,
  name: string,
  spec: { width: number; height: number; fps: number },
  index: number,
  queue: boolean,
  preset: string,
) {
  const fields = { name, ...spec, index: queue ? index : 1, preset, date: new Date().toISOString().slice(0, 10) };
  const base =
    (pattern.trim() || '{name}')
      .replace(/\{(name|width|height|fps|preset|index|date)\}/g, (_, k: keyof typeof fields) => String(fields[k]))
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .slice(0, 145)
      .replace(/^[. ]+|[. ]+$/g, '') || 'ShaderLab';
  const prefix = queue && !pattern.includes('{index}') ? index + '-' + spec.width + 'x' + spec.height + '-' : '';
  return prefix + (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(base) ? '_' : '') + base;
}
