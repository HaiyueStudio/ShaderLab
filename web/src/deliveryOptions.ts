import { productElement as el, input, select } from './toolDialog.js';
import type { ShaderProject } from './model.js';
export interface CheckOptions {
  duration: number;
  samples: number;
  threshold: number;
  metadata: Record<string, string>;
}
export function deliveryOptions(project: ShaderProject) {
  const panel = el('details'),
    mode = select('检测范围', ['快速', '完整时长', '自定义', '长反馈 60 秒'], '快速'),
    duration = input('自定义秒数（最多 300）', '10', 'number'),
    samples = input('均匀采样点数（2–120）', '5', 'number'),
    threshold = input('通道误差阈值（0–255）', '3', 'number'),
    author = input('作者', ''),
    version = input('素材版本', '1.0.0'),
    description = input('素材说明', project.description),
    category = input('分类', project.library?.tags.join(', ') ?? ''),
    cover = input('可选 PNG 封面（≤ 1 MiB）', '', 'file');
  cover.field.accept = 'image/png';
  panel.append(
    el('summary', '检测策略与素材信息'),
    mode.row,
    duration.row,
    samples.row,
    threshold.row,
    author.row,
    version.row,
    description.row,
    category.row,
    cover.row,
    el('small', '长反馈需不限时长或片长至少 60 秒。交付包默认使用第一帧作为封面。'),
  );
  const read = async (total: number, unlimited: boolean, checking: boolean): Promise<CheckOptions> => {
    const n = +samples.field.value,
      d = [Math.min(3, unlimited ? 3 : total), total, +duration.field.value, 60][mode.field.selectedIndex]!,
      t = +threshold.field.value;
    if (
      checking &&
      (!(d > 0 && d <= 300 && (unlimited || d <= total)) ||
        !Number.isInteger(n) ||
        n < 2 ||
        n > 120 ||
        !threshold.field.value ||
        !(t >= 0 && t <= 255))
    )
      throw Error('请检查时长、采样点与误差阈值，检测时间须在片长内且不超过 300 秒');
    const metadata: Record<string, string> = {
      author: author.field.value.slice(0, 128),
      version: version.field.value.slice(0, 64),
      description: description.field.value.slice(0, 2048),
      category: category.field.value.slice(0, 256),
    };
    const file = cover.field.files?.[0];
    if (file) {
      if (file.size > 1024 ** 2 || file.type !== 'image/png') throw Error('请选择不超过 1 MiB 的 PNG');
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes.slice(0, 8).join() !== '137,80,78,71,13,10,26,10') throw Error('无效 PNG');
      const bitmap = await createImageBitmap(file);
      bitmap.close();
      metadata.cover = 'data:image/png;base64,' + btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''));
    }
    return { samples: n, duration: d, threshold: t, metadata };
  };
  return { panel, read };
}
export function controlSource(project: ShaderProject) {
  const controls = (project.parameters ?? []).map(({ slot, name, kind, min, max, step, value }) => ({
    slot,
    name,
    kind,
    min,
    max,
    step,
    value,
  }));
  return `// Pass an initialized AnimationShaderEffect instance and a DOM element.
// import { mount } from './controls.mjs'
// await effect.ready
// const dispose = mount(document.querySelector('#controls'), effect)
export function mount(host, effect) {
 const group=document.createElement('fieldset');
 for(const p of ${JSON.stringify(controls)}){
   const label=document.createElement('label'),field=document.createElement('input');
   label.textContent=p.name;
   field.type=p.kind==='color'?'color':p.kind==='bool'?'checkbox':'range';
   if(p.kind==='float')Object.assign(field,{min:p.min,max:p.max,step:p.step});
   if(p.kind==='bool')field.checked=p.value;else field.value=p.value;
   field.oninput=()=>effect.setParameter(p.slot,p.kind==='bool'?field.checked:p.kind==='float'?field.valueAsNumber:field.value);
   label.append(field);group.append(label);
 }
 host.append(group);return ()=>group.remove()
}
`;
}
