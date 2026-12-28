import { action, productDialog, productElement as el, input, select } from './toolDialog.js';
import { examples } from './examples.js';
import { type ShaderProject } from './model.js';
import {
  practiceProject,
  comparePractice,
  PRACTICE_CHALLENGES,
  type PracticeRecords,
} from '../../shared/dist/domain/practice.js';
import type { PracticeRenderer } from './practicePage.js';
import { mask } from './assist.js';
const uv = 'fn mainImage(p:vec2f)->vec4f{let uv=p/iResolution.xy;return vec4f(uv,0.,1.);}';
const disk =
  'fn mainImage(p:vec2f)->vec4f{let q=(2.*p-iResolution.xy)/iResolution.y;let d=length(q);let w=fwidth(d);return vec4f(vec3f(1.-smoothstep(.5-w,.5+w,d)),1.);}';
export type LessonStep = { title: string; body: string; code: string; answer: string };
export function parseSteps(value: unknown): LessonStep[] {
  if (!Array.isArray(value) || !value.length || value.length > 30) throw Error('需要 1–30 个教学步骤');
  return value.map((item) => {
    if (
      !item ||
      !['title', 'body', 'code', 'answer'].every((k) => typeof item[k] === 'string' && item[k].length <= 100000) ||
      !item.title.trim() ||
      !item.code.trim()
    )
      throw Error('步骤缺少标题或 WGSL 代码');
    const { title, body, code, answer } = item;
    return { title, body, code, answer };
  });
}
export function classroom(renderer: PracticeRenderer, open: (p: ShaderProject) => void) {
  const v = productDialog('自编教程与综合挑战'),
    title = input('步骤标题', ''),
    body = el('textarea'),
    code = el('textarea'),
    answer = el('textarea'),
    nav = el('div'),
    file = el('input'),
    canvas = el('canvas'),
    result = el('output');
  const key = 'shaderlab.lessons.v1';
  let steps: LessonStep[] = [
    {
      title: '综合挑战 · 抗锯齿圆',
      body: '把坐标转换到画面中心，以画面高度归一化。用 length 与 fwidth 绘制半径 0.5 的白色圆，边界使用双侧平滑过渡。',
      code: uv,
      answer: disk,
    },
    {
      title: '独立创作 · 交互星球',
      body: '将圆扩展为星球。用 iTime 驱动昼夜，用 iMouse 定位光源。验收时检查宽屏无拉伸、边缘平滑，以及鼠标松开后的表现。',
      code: disk,
      answer: '',
    },
  ];
  try {
    steps = parseSteps(JSON.parse(localStorage.getItem(key) ?? 'null'));
  } catch {}
  let index = 0;
  const capture = () => {
    steps[index] = { title: title.field.value, body: body.value, code: code.value, answer: answer.value };
  };
  const show = (i: number) => {
    index = i;
    const step = steps[i]!;
    title.field.value = step.title;
    body.value = step.body;
    code.value = step.code;
    answer.value = step.answer;
    result.textContent = '';
    canvas.hidden = true;
    nav.replaceChildren(
      ...steps.map((x, j) =>
        action(j + 1 + ' · ' + x.title, () => {
          capture();
          show(j);
        }),
      ),
    );
  };
  file.type = 'file';
  file.accept = '.json';
  code.rows = 9;
  body.rows = 3;
  answer.rows = 6;
  for (const a of [body, code, answer]) a.style.width = '100%';
  body.ariaLabel = '讲解与要求';
  code.ariaLabel = '练习代码 WGSL';
  answer.ariaLabel = '参考答案 WGSL';
  const make = (src: string) => practiceProject(PRACTICE_CHALLENGES[0]!, src, 'wgsl');
  const details = el('details');
  details.append(el('summary', '参考答案（留空为开放创作）'), answer);
  const save = () => {
    capture();
    const data = JSON.stringify(parseSteps(steps));
    localStorage.setItem(key, data);
    show(index);
    return data;
  };
  v.body.append(
    nav,
    title.row,
    body,
    code,
    details,
    action('运行与验收', async () => {
      const source = code.value,
        target = answer.value;
      result.textContent = '正在运行…';
      v.error.textContent = '';
      const scores = [];
      for (const size of [128, 256]) {
        const out = await renderer.render(make(source), size);
        if (!v.root.open) return;
        canvas.width = canvas.height = size;
        canvas.hidden = false;
        canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(out.pixels), size, size), 0, 0);
        if (target.trim()) scores.push(comparePractice(out, await renderer.render(make(target), size)));
      }
      result.textContent = scores.length
        ? (scores.every((x) => x.passed) ? '通过' : '继续调整') +
          ' · ' +
          Math.min(...scores.map((s) => s.score)).toFixed(2) +
          '%'
        : '开放创作 · 按要求自评';
    }),
    canvas,
    result,
    action('在工作台继续', () => {
      const doc = make(code.value);
      doc.name = title.field.value.slice(0, 60);
      doc.id = crypto.randomUUID();
      v.root.close();
      open(doc);
    }),
    action('新增步骤', () => {
      capture();
      steps.push({ title: '新步骤', body: '', code: uv, answer: '' });
      show(steps.length - 1);
    }),
    action('删除本步骤', () => {
      if (steps.length > 1 && confirm('删除此步骤？')) {
        steps.splice(index, 1);
        show(0);
      }
    }),
    action('保存到本机', () => {
      save();
      result.textContent = '已保存';
    }),
    action('导出分享', () => {
      const link = el('a');
      link.href = URL.createObjectURL(new Blob([save()], { type: 'application/json' }));
      link.download = 'ShaderLab-lessons.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    }),
    file,
    action('导入教程', async () => {
      const f = file.files?.[0];
      if (!f || f.size > 4 * 1024 ** 2) throw Error('请选择 4 MiB 内的教程');
      const data = parseSteps(JSON.parse(await f.text()));
      if (confirm('载入所选教程？当前未保存内容将被替换。')) {
        steps = data;
        show(0);
      }
    }),
  );
  show(0);
}
export function walkthrough(open: (p: ShaderProject) => void) {
  const v = productDialog('示例分步运行'),
    all = examples(),
    pick = select(
      '示例',
      all.map((x) => x.project.name),
      all[0]!.project.name,
    ),
    host = el('div');
  const draw = () => {
    host.replaceChildren();
    const project = all[pick.field.selectedIndex]!.project,
      src = project.passes.find((x) => x.id === 'image')!.code;
    function stage(title: string, body: string, code?: string) {
      const panel = el('details');
      panel.append(
        el('summary', title),
        el('p', body),
        el('pre', code ?? src),
        action('运行此步骤', () => {
          const doc = structuredClone(project);
          doc.id = crypto.randomUUID();
          if (code) {
            doc.passes.find((x) => x.id === 'image')!.code = code;
            doc.editorLanguages = { ...doc.editorLanguages, image: 'wgsl' };
          }
          v.root.close();
          open(doc);
        }),
      );
      host.append(panel);
    }
    stage('01 · 坐标', '先沿 X 与 Y 两个方向观察红色和绿色，确认像素坐标系。', uv);
    const image = project.passes.find((v) => v.id === 'image')!;
    image.channels.forEach((c, i) => {
      if (c.kind === 'buffer')
        stage(
          '中间结果 · ' + c.pass,
          '直接查看 ' + c.pass + ' 的输出。观察反馈随时间累积，比较最终合成前后的颜色。',
          'fn mainImage(p:vec2f)->vec4f{return channel' + i + '(p/iResolution.xy);}',
        );
    });
    const hit = /\bfn\s+mainImage\s*\(/.exec(mask(src));
    if (hit) {
      const at = hit.index + hit[0].indexOf('mainImage'),
        wrapped = src.slice(0, at) + 'lessonImage' + src.slice(at + 9);
      stage(
        '02 · 明暗结构',
        '去除色相，查看亮度分布。比较高亮区域与背景的对比度。',
        wrapped +
          '\nfn mainImage(p:vec2f)->vec4f{let c=lessonImage(p);let y=dot(c.rgb,vec3f(.2126,.7152,.0722));return vec4f(vec3f(y),c.a);}',
      );
    }
    stage('03 · 完整合成', project.description + ' 试着修改一个颜色或时间系数，观察变化。');
  };
  pick.field.onchange = draw;
  v.body.append(pick.row, host);
  draw();
}
export function reviewPlan(records: PracticeRecords, go: (id: string) => void) {
  const v = productDialog('薄弱知识点与复习计划'),
    groups = new Map<string, { count: number; miss: number; next: string }>();
  for (const c of PRACTICE_CHALLENGES) {
    const rec = records[c.id];
    if (!rec?.attempts) continue;
    const name = c.topic[0],
      group = groups.get(name) ?? { count: 0, miss: 0, next: c.id };
    group.count++;
    if (!rec.passed || rec.reviewed || rec.attempts >= 3) {
      group.next = c.id;
      group.miss++;
    }
    groups.set(name, group);
  }
  if (!groups.size) v.body.append(el('p', '运行练习后，将按未通过、查看过答案或尝试至少三次的题目安排复习。'));
  for (const [topic, g] of [...groups].sort((a, b) => b[1].miss - a[1].miss)) {
    const key = 'shaderlab.review.' + topic,
      info = el('p');
    const refresh = () => {
      const due = Number(localStorage.getItem(key) ?? 0);
      info.textContent =
        topic +
        ' · 需巩固 ' +
        g.miss +
        ' / ' +
        g.count +
        ' · ' +
        (due > Date.now() ? new Date(due).toLocaleDateString() : '今天');
    };
    refresh();
    v.body.append(
      info,
      action('重新练习', () => {
        v.root.close();
        go(g.next);
      }),
    );
    for (const days of [1, 3, 7])
      v.body.append(
        action(days + ' 天后复习', () => {
          localStorage.setItem(key, String(Date.now() + days * 86400000));
          refresh();
        }),
      );
  }
}
