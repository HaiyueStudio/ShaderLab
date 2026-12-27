import type { ShaderProject } from './model.js';
import { targetSpec } from '../../shared/dist/domain/bufferSpec.js';
export function compatibility(
  project: Readonly<ShaderProject>,
  issues: string[],
  notes: string[],
  width = 512,
  height = 512,
  cap: 'rgba16float' | 'rgba32float' = 'rgba32float',
) {
  const out = [...issues.map((s) => '阻止 · ' + s), ...notes];
  for (const v of project.passes.filter((x) => x.enabled)) {
    if (v.id !== 'image') {
      const before = targetSpec(v, width, height, cap);
      out.push(
        v.id +
          ' · ' +
          before.width +
          '×' +
          before.height +
          ' ' +
          before.format +
          ' → ' +
          width +
          '×' +
          height +
          ' rgba16float',
      );
    }
    v.channels.forEach((c, i) => {
      const label = v.id + ' · iChannel' + i;
      if (['keyboard', 'camera', 'video', 'audio'].includes(c.kind)) out.push(label + ' · 不支持 ' + c.kind);
      const sample = v.sampling?.[i];
      if (c.kind === 'cubemap') out.push(label + ' · 立方贴图使用默认采样');
      else if (sample)
        out.push(label + ' · ' + sample.filter + ' / ' + sample.wrap + ' · 仅基础层，LOD ' + sample.lod + ' → 0');
    });
  }
  return out.length ? out : ['未发现已知输入、精度或采样差异'];
}
