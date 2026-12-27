import { courseProject, courses } from './guidedProjects.js';
import { passOf, type ShaderProject } from './model.js';
import { action, productElement as el } from './toolDialog.js';

// Each lesson isolates one expression, leaving a complete runnable pass.
type Step = [string, string, string, string?]; // task, expected expression, starter, diagnostic output
const steps: Step[][] = [
  [
    ['按画面高度归一化居中坐标', '(fragCoord-0.5*iResolution.xy)/iResolution.y', 'uv', 'vec4f(p+0.5,0.,1.)'],
    [
      '构造圆角矩形距离',
      'length(max(q,vec2f(0.0)))+min(max(q.x,q.y),0.0)-0.06',
      'length(p)-0.2',
      'vec4f(vec3f(step(d,0.0)),1.)',
    ],
    ['让窄亮带随时间移动', 'fract(t*0.4)*1.2', '0.6'],
  ],
  [
    ['将半径限制在 0.45 内', 'length(p)', 'abs(p.x)', 'vec4f(vec3f(step(r,0.45)),1.)'],
    ['用极角计算一圈内的进度', 'atan2(p.y,p.x)', 'p.x', 'vec4f(vec3f(a),1.)'],
    ['让角度随时间旋转', 'atan2(p.y,p.x)-t', 'atan2(p.y,p.x)'],
  ],
  [
    ['用鼠标定位圆心', '(fragCoord-iMouse.xy)/iResolution.y', 'p', 'vec4f(vec3f(length(ray)),1.)'],
    ['让相位向外传播', 'r*65.0-t*6.0', 'r*8.0', 'vec4f(vec3f(0.5+wave*20.0),1.)'],
    ['用径向波纹扭曲贴图', 'uv+ray/max(r,0.001)*wave', 'uv'],
  ],
  [
    ['沿时间向上平移噪声', 'p*1.4-vec2f(0.0,t*0.32)', 'p', 'vec4f(channel0(x*0.12).rrr,1.)'],
    ['叠加四层递减权重', 'exp2(-f32(i))', '0.12', 'vec4f(vec3f(n*0.5),1.)'],
    ['让密度随高度和横向距离衰减', 'n*0.65-uv.y-abs(p.x)*1.6', 'n*0.65'],
  ],
  [
    ['根据平面坐标求球面高度', 'sqrt(max(0.001,1.0-dot(q,q)))', '0.5', 'vec4f(vec3f(n.z),1.)'],
    ['归一化球面法线', 'normalize(vec3f(q,sqrt(max(0.001,1.0-dot(q,q)))))', 'vec3f(q,1.0)', 'vec4f(n*0.5+0.5,1.)'],
    ['根据折射方向偏移采样', 'uv+ray.xy*0.15', 'uv'],
  ],
  [
    ['将视野分成星空网格', 'p*12.0*k', 'p', 'vec4f(fract(q),0.0,1.0)'],
    ['按格子坐标生成确定的随机位置', 'fract(sin(dot(floor(q),vec2f(78.1,17.3)))*1357.0)', '0.5', 'vec4f(vec3f(h),1.)'],
    ['使各层以不同速度平移', 't*k*k*0.21', 't*0.21'],
  ],
  [
    ['从上一帧读取染料。用初始图案检验反馈', 'channel0(uv).rgb', 'vec3f(0.0)'],
    ['沿速度场逆向追踪', 'uv-v*iTimeDelta*iResolution.y/iResolution.xy', 'uv'],
    ['在鼠标周围注入染料', 'vec3f(0.16,0.6,1.0)*brush', 'vec3f(0.0)'],
  ],
  [
    ['按球面距离推进射线', 'ray*d', 'ray*0.01', 'vec4f(vec3f(0.85),1.)'],
    ['通过命中点计算球面法线', 'normalize(x)', 'vec3f(0.,0.,1.)', 'vec4f(n*0.5+0.5,1.)'],
    ['叠加掠射角大气光', 'pow(max(0.0,1.0+dot(ray,n)),3.0)', '0.0'],
  ],
  [
    ['读取半径参数', 'iParams[0].x', '0.1', 'vec4f(vec3f(step(length(p),r)),1.)'],
    ['让半径以两秒为周期脉动', 'sin(t*3.14159265)', '0.0', 'vec4f(vec3f(exp(-45.0*abs(length(p)-r))),1.)'],
    ['将辉光写入透明通道', 'vec4f(0.13,0.88,1.0,a)', 'vec4f(0.13,0.88,1.0,1.0)'],
  ],
];
export function stage(i: number, j: number) {
  const [title, expected, stub, output] = steps[i]![j]!;
  const project = courseProject(i),
    pass = i === 6 ? 'buffer-a' : 'image',
    src = passOf(project, pass);
  if (i === 6 && j === 0)
    src.code =
      src.code.slice(0, src.code.indexOf(' let v=')) +
      ' let prior=channel0(uv).rgb;\n return vec4f(select(prior,vec3f(uv,0.),iFrame==0),1.);\n}';
  if (i === 6 && j === 1)
    src.code = src.code.replace(
      'old.rgb*0.985+vec3f(0.16,0.6,1.0)*brush',
      'select(old.rgb*0.985,vec3f(uv,0.),iFrame==0)',
    );
  if (output) {
    if (i === 5) src.code = src.code.replace(/for\(var i=1;i<4;i\+\+\)\{/, 'let i=1;');
    const after = src.code.indexOf(';', src.code.indexOf(expected));
    const end =
      i === 7 && j === 0 ? src.code.indexOf(' let n=') : i === 3 && j === 1 ? src.code.indexOf(' let f=') : after + 1;
    src.code = src.code.slice(0, end) + '\n return ' + output + ';\n}';
  }
  if (!src.code.includes(expected)) throw Error('练习模板与示例不一致');
  project.name += ' · ' + (j + 1);
  const reference = src.code;
  const starter = reference.replace(expected, stub + ' /* TODO */');
  return { title, pass, reference, starter, project, expected } as const;
}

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
