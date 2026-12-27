import type { ShaderParameter as Parameter } from '../../shared/dist/domain/parameters.js';
import { productElement as el, input, select } from './toolDialog.js';

export function sliderPosition(p: Parameter, value: number) {
  if (!p.mapping) return value;
  const ratio = Math.min(1, Math.max(0, (value - p.min!) / (p.max! - p.min!)));
  return 10000 * (p.mapping === 'square' ? Math.sqrt(ratio) : ratio ** 2);
}
export function sliderValue(p: Parameter, value: number) {
  if (!p.mapping) return value;
  const t = value / 10000;
  const delta = (p.max! - p.min!) * (p.mapping === 'square' ? t ** 2 : Math.sqrt(t));
  return t === 1
    ? p.max!
    : Math.max(p.min!, Math.min(p.max!, Number((p.min! + Math.round(delta / p.step!) * p.step!).toPrecision(12))));
}
export function visible(p: Parameter, values: readonly Parameter[]) {
  const c = p.visibleIf;
  return !c || values.some((q) => q.slot === c.slot && q.kind === 'bool' && q.value === c.value);
}
export function displayOptions(
  card: HTMLElement,
  p: Parameter,
  values: readonly Parameter[],
  change: (v: Parameter) => void,
) {
  if (p.kind === 'bool') return;
  const section = el('details');
  section.append(el('summary', '显示与映射'));
  if (p.kind === 'float') {
    const unit = input('单位', p.unit ?? '');
    unit.field.maxLength = 16;
    unit.field.onchange = () => change({ ...p, unit: unit.field.value.trim() });
    const modes = ['线性', '平方 · 低值精调', '平方根 · 高值精调'];
    const mode = select('滑块曲线', modes, modes[p.mapping === 'square' ? 1 : p.mapping ? 2 : 0]!);
    mode.field.onchange = () => {
      const next = { ...p };
      if (mode.field.selectedIndex) next.mapping = mode.field.selectedIndex === 1 ? 'square' : 'sqrt';
      else delete next.mapping;
      change(next);
    };
    section.append(unit.row, mode.row);
  }
  const rules = values
    .filter((q) => q.kind === 'bool')
    .flatMap((q) =>
      [true, false].map((value) => ({
        slot: q.slot,
        value,
        name: q.name + ' [' + q.slot + '] · ' + (value ? '开启' : '关闭'),
      })),
    );
  if (rules.length) {
    const choices = ['始终显示', ...rules.map((q) => q.name)];
    const when = select(
      '显示条件',
      choices,
      choices[rules.findIndex((q) => q.slot === p.visibleIf?.slot && q.value === p.visibleIf?.value) + 1]!,
    );
    when.field.onchange = () => {
      const next = { ...p },
        rule = rules[when.field.selectedIndex - 1];
      if (rule) next.visibleIf = { slot: rule.slot, value: rule.value };
      else delete next.visibleIf;
      change(next);
    };
    section.append(when.row);
  }
  if (section.childElementCount > 1) card.append(section);
}
