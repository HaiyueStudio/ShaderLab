import { expression, slope } from './curveMath.js';
import { action, productDialog, productElement as el, input } from './toolDialog.js';
import { TutorialPlayer } from './tutorialPlayer.js';
import { createProject, passOf } from './model.js';
import { practiceForChapter } from '../../shared/dist/domain/learning.js';
import { concepts } from './lessonChallenge.js';
type Example = [string, string, string, (x: number, k: number) => number];
export const functions: Record<string, Example> = {
  mix: [
    'mix(a,b,t) = a(1−t)+bt · 权重 t 控制两个端点间的插值',
    'mix(k,1.0,x)',
    't 超出 0–1 会外插。',
    (x, k) => k * (1 - x) + x,
  ],
  smoothstep: [
    'smoothstep(a,b,x) · u=clamp((x−a)/(b−a),0,1)，输出 u²(3−2u)',
    'smoothstep(0.0,k,x)',
    '必须保持 a < b。',
    (x, k) => {
      const u = Math.min(1, x / k);
      return u * u * (3 - 2 * u);
    },
  ],
  normalize: [
    'normalize(v) = v / |v| · 观察单位向量的横分量',
    'normalize(vec2f(x,k)).x',
    '零向量没有确定方向。',
    (x, k) => x / Math.hypot(x, k),
  ],
  length: [
    'length(v) = √Σv² · 观察到原点的距离',
    'length(vec2f(x,k))*0.7',
    '图中乘以 0.7，避免超出显示范围。',
    (x, k) => Math.hypot(x, k) * 0.7,
  ],
  step: ['step(edge,x) · x ≥ edge 时为 1', 'step(k,x)', '等于阈值时也返回 1。', (x, k) => Number(x >= k)],
  fract: [
    'fract(x) = x − floor(x) · k 控制重复次数',
    'fract(x*5.0*k)',
    '负数的小数部分也为正或零。',
    (x, k) => x * 5 * k - Math.floor(x * 5 * k),
  ],
  sin: [
    'sin(θ) · k 控制周期数，输出映射到 0–1',
    'sin(x*12.56637*k)*0.5+0.5',
    '三角函数接收弧度。',
    (x, k) => Math.sin(x * 12.56637 * k) * 0.5 + 0.5,
  ],
  dot: [
    'dot(a,b) = Σaᵢbᵢ · 投影权重',
    'dot(vec2f(x,1.0-x),vec2f(k,1.0-k))',
    '只有单位向量的点积直接等于夹角余弦。',
    (x, k) => x * k + (1 - x) * (1 - k),
  ],
  clamp: [
    'clamp(x,a,b) = min(max(x,a),b) · 限幅',
    'clamp(x,0.0,k)',
    '上下限写反会造成错误。',
    (x, k) => Math.min(k, x),
  ],
  pow: ['pow(x,k) = xᵏ · 调整亮度响应', 'pow(x,k)', '非整数指数请避免负底数。', (x, k) => x ** k],
  fwidth: [
    'fwidth(v) = |dpdx(v)| + |dpdy(v)| · 曲线为正弦场的像素差分近似',
    'fwidth(sin(x*k*20.0))*iResolution.x/20.0',
    '仅在片元阶段的一致控制流中求导。',
    (x, k) => Math.abs(k * Math.cos(x * k * 20)),
  ],
};
export function functionProject(name: string, k: number, custom?: string) {
  const p = createProject('Lab · ' + name);
  p.parameters = [{ slot: 0, kind: 'float', name: 'K', value: k, initial: 0.5, min: 0.01, max: 1, step: 0.01 }];
  passOf(p, 'image').code =
    'fn mainImage(fragCoord:vec2f)->vec4f {\n let x=fragCoord.x/iResolution.x;\n let k=iParams[0].x;\n let y=' +
    (custom ?? functions[name]![1]) +
    ';\n return vec4f(vec3f(0.14,0.86,0.8)*y,1.0);\n}';
  return p;
}
export function functionLab(query = '') {
  const v = productDialog('函数实验室'),
    search = input('搜索函数或原理', Object.hasOwn(functions, query) ? query : '', 'search');
  v.root.id = 'function-lab';
  const list = el('div', '', 'product-row'),
    info = el('p'),
    code = el('pre'),
    slider = input('参数 k', '0.5', 'range'),
    curve = el('canvas'),
    hint = el('p'),
    links = el('nav', '', 'product-row'),
    status = el('small');
  slider.field.min = '.01';
  slider.field.max = '1';
  slider.field.step = '.01';
  slider.field.value = '.5';
  let active = search.field.value || 'smoothstep';
  const custom = input('自定义表达式 · x ∈ [0,1]，k 为滑块', ''),
    diff = input('显示数值导数', '', 'checkbox'),
    legend = el('small'),
    problem = el('small', '', 'recovery-error');
  custom.field.placeholder = 'sin(x * 6.28) * k + 0.5';
  custom.field.maxLength = 220;
  const overlays: { label: string; at: Example[3]; k: number }[] = [];
  let parsed: ReturnType<typeof expression> | undefined;
  const project = () => functionProject(active, +slider.field.value, parsed?.wgsl);
  const player = new TutorialPlayer(project, (msg) => (status.textContent = msg));
  player.canvas.style.cssText = 'position:static;width:100%;height:90px;display:block';
  curve.width = 480;
  curve.height = 140;
  curve.className = 'studio-chart';
  v.body.append(
    search.row,
    list,
    info,
    custom.row,
    problem,
    code,
    slider.row,
    curve,
    legend,
    diff.row,
    action('叠加当前曲线', () => {
      if (problem.textContent) return;
      if (overlays.length === 3) overlays.shift();
      overlays.push({ label: parsed?.wgsl ?? active, at: parsed?.at ?? functions[active]![3], k: +slider.field.value });
      draw();
    }),
    action('清空叠加', () => {
      overlays.length = 0;
      draw();
    }),
    player.canvas,
    status,
    hint,
    links,
  );
  const draw = () => {
    const [formula, expr, mistake, f] = functions[active]!;
    try {
      parsed = custom.field.value.trim() ? expression(custom.field.value) : undefined;
      problem.textContent = '';
    } catch (e) {
      problem.textContent = String(e);
      return;
    }
    const k = +slider.field.value;
    info.textContent = parsed ? '支持四则运算、sin、cos、pow、abs、fract、mix、smoothstep 等标量函数' : formula;
    code.textContent = 'let y = ' + (parsed?.wgsl ?? expr) + ';  // k = ' + slider.field.value;
    const g = curve.getContext('2d')!;
    g.clearRect(0, 0, 480, 140);
    const lines = [{ label: parsed?.wgsl ?? active, at: parsed?.at ?? f, k }, ...overlays];
    const colors = ['#6ee7d3', '#ffc56b', '#c990ff', '#65a2fc'];
    const plot = lines.map((t) => Array.from({ length: 480 }, (_, i) => t.at(i / 479, t.k)));
    const finite = plot.flat().filter(Number.isFinite),
      low = Math.min(0, ...finite),
      high = Math.max(1, ...finite);
    legend.replaceChildren();
    lines.forEach((t, j) => {
      const line = el('span', t.label + ' (k=' + t.k + ')  ');
      line.style.color = colors[j]!;
      legend.append(line);
      const trace = (data: number[], lo: number, hi: number) => {
        g.strokeStyle = colors[j]!;
        g.lineWidth = 1.8;
        g.beginPath();
        let start = true;
        data.forEach((v, i) => {
          if (!Number.isFinite(v)) {
            start = true;
            return;
          }
          const y = 134 - (126 * (v - lo)) / (hi - lo);
          if (start) g.moveTo(i, y);
          else g.lineTo(i, y);
          start = false;
        });
        g.stroke();
      };
      trace(plot[j]!, low, high);
      if (diff.field.checked) {
        const d = Array.from({ length: 480 }, (_, i) => slope(t.at, i / 479, t.k)),
          lim = Math.max(0.001, ...d.filter(Number.isFinite).map(Math.abs));
        g.setLineDash([4, 3]);
        trace(d, -lim, lim);
        g.setLineDash([]);
        line.append('导数 ±' + lim.toPrecision(3) + ' ');
      }
    });
    if (diff.field.checked) legend.append('虚线为数值导数，零在中线，跳变处的尖峰不代表可导。');
    hint.textContent = parsed ? '实线范围 ' + low.toPrecision(3) + ' … ' + high.toPrecision(3) : mistake;
    const id = concepts[active]!,
      practice = practiceForChapter(id);
    const link = (text: string, hash: string) =>
      action(text, () => {
        v.root.close();
        location.hash = hash;
      });
    links.replaceChildren(
      link('相关教程', 'tutorial/' + id),
      link('前往练习', practice ? 'practice/' + practice : 'practice'),
    );
    player.render(project(), parsed?.wgsl ?? active);
  };
  const filter = () => {
    const matches = Object.keys(functions).filter((n) =>
      (n + ' ' + functions[n]![0]).toLowerCase().includes(search.field.value.trim().toLowerCase()),
    );
    list.replaceChildren(
      ...matches.map((n) =>
        action(n, () => {
          custom.field.value = '';
          active = n;
          draw();
        }),
      ),
    );
    if (!matches.length) list.textContent = '没有匹配项';
    else if (!matches.includes(active)) {
      active = matches[0]!;
      draw();
    }
  };
  let pending: ReturnType<typeof setTimeout> | undefined;
  custom.field.oninput = () => {
    clearTimeout(pending);
    pending = setTimeout(draw, 250);
  };
  diff.field.onchange = draw;
  v.root.addEventListener('close', () => clearTimeout(pending), { once: true });
  search.field.oninput = filter;
  slider.field.oninput = draw;
  v.root.addEventListener('close', () => player.dispose(), { once: true });
  filter();
  draw();
}
