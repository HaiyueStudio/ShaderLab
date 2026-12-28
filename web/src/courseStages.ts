import { stage } from './lessonStages.js';
export { stage };
import { courses } from './guidedProjects.js';
import { passOf, type ShaderProject } from './model.js';
import { action, productElement as el } from './toolDialog.js';

export function stagePanel(i: number, j: number, open: (project: ShaderProject) => void) {
  const { title, pass, starter, project, expected } = stage(i, j);
  const root = el('details'),
    summary = el('summary'),
    code = el('textarea'),
    status = el('p'),
    result = el('div'),
    hint = el('details');
  const key = 'shaderlab.tutorial.stage.' + i + '.' + j;
  const mark = (done: boolean) => (summary.textContent = (done ? '✓ ' : '') + (j + 1) + ' · ' + title);
  let passed = false;
  code.value = starter;
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (typeof saved?.code === 'string') {
      code.value = saved.code;
      passed = saved.passed === true;
    }
  } catch {}
  mark(passed);
  const save = () => {
    mark(passed);
    try {
      localStorage.setItem(key, JSON.stringify({ code: code.value, passed }));
    } catch {
      status.textContent += ' · 无法保存练习';
    }
  };
  code.oninput = () => {
    passed = false;
    status.textContent = '';
    result.replaceChildren();
    save();
  };
  code.spellcheck = false;
  code.ariaLabel = title;
  code.rows = 10;
  code.maxLength = 20000;
  const current = () => {
    const copy = structuredClone(project);
    passOf(copy, pass).code = code.value;
    return copy;
  };
  hint.append(el('summary', '查看参考表达式'), el('pre', expected));
  const check = action('运行并验收', async () => {
    const before = code.value;
    const cancel = () => !root.isConnected || !root.open || code.value !== before;
    result.replaceChildren();
    status.textContent = '正在编译…';
    try {
      const { compareProjects, displayGrade } = await import('./lessonCheck.js');
      const start = structuredClone(project);
      passOf(start, pass).code = starter;
      const sample = await compareProjects(current(), project, pass, cancel, (s) => (status.textContent = s), start);
      if (cancel()) return;
      passed = sample.ok;
      save();
      displayGrade(result, sample);
      status.textContent = (passed ? '本阶段通过 · ' : '继续调整 · ') + sample.message;
    } catch (e) {
      if (!cancel()) status.textContent = String(e);
    }
  });
  root.append(
    summary,
    el('p', courses[i]![2].split('|')[j]! + ' 修改 TODO 所在表达式。'),
    code,
    check,
    action('打开本阶段', () => open(current())),
    action('查看目标', () => open(structuredClone(project))),
    action('重置本阶段', () => {
      if (code.value === starter || confirm('重置本阶段代码？')) {
        code.value = starter;
        code.dispatchEvent(new Event('input'));
      }
    }),
    hint,
    status,
    result,
  );
  return root;
}
