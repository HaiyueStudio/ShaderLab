import {
  type Diagrams,
  type Point,
  type Plot,
  demo,
  sample,
  clamp,
  mix,
  distance,
  closest,
  f,
  polar,
  rgb,
  tau,
  blue,
  mint,
  quiet,
  white,
  gold,
  wash,
  ink,
} from './drawing.js';
const { sin, cos, abs, hypot, max, min, PI } = Math;

function polygon(n: number, r: number) {
  return sample(n, (t) => polar(PI / 2 + tau * t, r));
}
function nearest(q: Point, points: Point[]) {
  return points
    .slice(1)
    .map((end, i) => closest(q, points[i]!, end))
    .reduce((a, b) => (distance(q, a) < distance(q, b) ? a : b));
}
function segment(p: Plot, x: number, r: number) {
  const a: Point = [-0.7, -0.25],
    b: Point = [0.7, 0.25],
    q: Point = [x, 0.54],
    h = closest(q, a, b);
  if (r) {
    p.line(a, b, wash, r * 360);
    p.line(a, b, mint, 2);
  } else p.line([-1.68, -0.6], [1.68, 0.6]);
  p.line(a, b, mint, 4);
  p.dot(a, mint);
  p.dot(b, mint);
  p.line(q, h, gold, 3);
  p.dot(h, white);
  p.dot(q);
  return { d: distance(q, h) - r, t: (h[0] + 0.7) / 1.4 };
}
export const geometry: Diagrams = {
  pixels: demo(
    '红色分量 R',
    0,
    1,
    0.12,
    '把一个像素看作三个独立的亮度通道。固定 G = 0.55、B = 0.82 和 Alpha = 1，只把 R 从 0.12 调到 0.80。右侧每个格子都收到相同的返回值，因此会一起变色。想让它们产生差异，就要让计算读入像素位置。',
    (p, v) => {
      [v, 0.55, 0.82].forEach((h, i) => {
        const x = -1.54 + i * 0.46;
        p.rect(x, -0.5, 0.3, 1.2, ink);
        p.rect(x, -0.5, 0.3, 1.2 * h, ['#ff7886', mint, blue][i]!);
        p.text(x + 0.15, -0.7, 'RGB'[i]!);
      });
      for (let i = 0; i < 8; i++)
        for (let j = 0; j < 6; j++) p.rect(0.12 + i * 0.21, -0.63 + j * 0.21, 0.2, 0.2, rgb(v, 0.55, 0.82));
      return 'vec4f(' + f(v) + ', 0.55, 0.82, 1.0)　所有片元都输出同一种颜色。';
    },
  ),
  coordinates: demo(
    '宽高比 W / H',
    0.6,
    2,
    1.6,
    '画布为 800 × 500 时，UV 中的 0.2 横跨 160 像素，纵向却只有 100 像素。用画布高度统一两轴的单位后，横纵方向各移动 100 像素，p 都改变 0.4。试着找到两种画法重合的比例。',
    (p, v) => {
      p.rect(-0.76 * v, -0.76, 1.52 * v, 1.52, ink);
      p.path(
        sample(96, (t) => [0.38 * v * cos(t * tau), 0.38 * sin(t * tau)]),
        gold,
      );
      p.circle([0, 0], 0.38);
      p.dot([0, 0]);
      return '橙色 UV 圆的水平半径为垂直半径的 ' + f(v) + ' 倍。绿色校正圆的横纵半径始终相等。';
    },
  ),
  color: demo(
    '前景权重 t',
    0,
    1,
    0.5,
    '把上一端颜色乘以 1 − t，再把下一端颜色乘以 t。红通道从 0.025 变到 0.3，取 t = 0.5 时，结果为 0.1625。三个通道共享同一个权重，所以只要改变 t 的来源，就能保留配色并改变渐变方向。',
    (p, t) => {
      const color = (u: number) => rgb(mix(0.025, 0.3, u), mix(0.055, 0.9, u), mix(0.14, 0.7, u));
      p.strip(color, 0.25, 0.7);
      p.line([t * 3.2 - 1.6, -0.16], [t * 3.2 - 1.6, 0.66], white, 4);
      p.rect(-1.6, -0.67, 3.2, 0.36, color(t));
      return (
        '下方色块取自白线位置。RGB = (' +
        [mix(0.025, 0.3, t), mix(0.055, 0.9, t), mix(0.14, 0.7, t)].map((x) => f(x, 3)).join(', ') +
        ')。'
      );
    },
  ),
  circle: demo(
    '圆半径 r',
    0.15,
    0.8,
    0.5,
    '固定采样点 P = (0.3, 0.4)，它到圆心的距离是 0.5。半径增大到 0.5 时，边界正好扫过 P。再增大半径，P 就落进圆内。描边只看 |d|，所以圆周内外都能留下一条细带。',
    (p, r) => {
      p.circle([0, 0], r, mint, wash, 0.07 * 180);
      p.line([0, 0], [0.3, 0.4], white);
      p.dot([0.3, 0.4]);
      p.text(0.46, 0.56, 'P');
      return (
        'd = 0.50 − ' +
        f(r) +
        ' = ' +
        f(0.5 - r) +
        '，采样点位于' +
        (abs(0.5 - r) <= 0.035 ? '描边带内' : r > 0.5 ? '圆盘内部' : '圆盘外部') +
        '。'
      );
    },
  ),
  ellipse: demo(
    '水平半轴 a',
    0.35,
    1.55,
    0.75,
    '椭圆的横纵半轴为 0.75 和 0.35 时，点 (0.45, 0.28) 除以两条半轴，得到 (0.6, 0.8)。平方和刚好为 1。右侧单位圆可以判断内外，但把长度换回原图时，两个方向的比例不同。',
    (p, a) => {
      const q: Point = [0.45, 0.28];
      p.path(
        sample(80, (t) => [-0.94 + 0.55 * a * cos(t * tau), 0.55 * 0.35 * sin(t * tau)]),
        mint,
        3,
        wash,
      );
      p.dot([-0.94 + 0.55 * q[0], 0.55 * q[1]]);
      p.circle([0.95, 0], 0.55, blue, ink);
      p.dot([0.95 + (0.55 * q[0]) / a, 0.44]);
      p.arrow([-0.06, 0], [0.24, 0], white);
      const v = (0.45 / a) ** 2 + 0.8 ** 2 - 1;
      return (
        '左图是椭圆，右图是单位圆。f = ' +
        f(v, 3) +
        '，两图的点都在' +
        (abs(v) < 1e-6 ? '边界上' : v < 0 ? '内部' : '外部') +
        '。'
      );
    },
  ),
  segments: demo(
    '查询点横坐标',
    -1.5,
    1.5,
    1,
    '把 P 投影到灰色直线，参数 t 表示从 A 走向 B 的比例。若投影超过 B，例如 t = 1.2，线段上的最近点只能取 B。把滑块拉到两端，观察白点何时停止移动。',
    (p, x) => {
      const { t, d } = segment(p, x, 0);
      return (
        '截断后的 t = ' +
        f(t) +
        '，最近点在' +
        (t === 0 ? '起点 A' : t === 1 ? '终点 B' : '线段中间') +
        '。橙线长度为 ' +
        f(d) +
        '。'
      );
    },
  ),
  curves: demo(
    '花瓣数 n',
    2,
    10,
    5,
    '把一圈 2π 分成 n 份，每一份里余弦从 1 降到 −1 再回到 1。半径随之从 0.58 收到 0.34 再展开。图中橙线标出相邻两个花瓣的中心方向，增加 n 只会缩短角度周期。',
    (p, n) => {
      p.path(
        sample(360, (t) => polar(t * tau, 1.45 * (0.46 + 0.12 * cos(t * tau * n)))),
        mint,
        3,
        wash,
      );
      for (const a of [0, tau / n]) p.arrow([0, 0], polar(a, 0.84), gold);
      return '相邻花瓣相隔 360° ÷ ' + n + ' = ' + f(360 / n, 1) + '°。整圈正好重复 ' + n + ' 次。';
    },
    1,
  ),
  sdf: demo(
    '沿水平线采样',
    -1.6,
    1.6,
    0.32,
    '把圆周当成零刻度，每隔 0.1 个距离单位画一条等值线。沿直径从左向右，读数先减小，在圆心到达 −0.5，随后增大。等值线显示距离的大小，符号告诉你该填哪一侧。',
    (p, x) => {
      p.circle([0, 0], 0.5, mint, wash);
      for (let i = 1; i <= 18; i++) p.circle([0, 0], i / 10, i === 5 ? mint : quiet, '', i === 5 ? 4 : 1);
      p.line([-1.7, 0], [1.7, 0], white);
      p.dot([x, 0]);
      return (
        'd = |' +
        f(x) +
        '| − 0.50 = ' +
        f(abs(x) - 0.5) +
        '。到最近圆周还差 ' +
        f(abs(abs(x) - 0.5) * 10, 1) +
        ' 个刻度。'
      );
    },
  ),
  'circle-distance': demo(
    '查询点 P 的横坐标',
    -1.5,
    1.5,
    0.8,
    '圆上所有点到圆心都一样远。把查询点方向归一化，再乘半径，便得到同一条射线上的圆周点。若 P 恰好在圆心，所有方向都同样近，代码需要单独处理零向量。',
    (p, x) => {
      const a = hypot(x, 0.3),
        q: Point = [x, 0.3],
        b: Point = [(0.5 * x) / a, 0.15 / a];
      p.circle([0, 0], 0.5, mint, wash);
      p.line([0, 0], q, blue);
      p.line(q, b, gold, 4);
      p.dot(b, white);
      p.dot(q);
      return '白色最近点为 (' + f(b[0]) + ', ' + f(b[1]) + ')，到橙色查询点的距离为 ' + f(abs(a - 0.5)) + '。';
    },
  ),
  'plane-distance': demo(
    '沿法线移动',
    -0.8,
    0.8,
    0.45,
    '单位法线只保留垂直方向的位移。沿边界平移，点积保持不变。这里让点沿法线移动，点积为 0.45 时，减去平面的偏移量 0.15，便得到有符号距离 0.30。',
    (p, t) => {
      const n = Math.atan2(1, 0.6),
        at = (u: number, v: number): Point => [u * cos(n) - v * sin(n), u * sin(n) + v * cos(n)];
      p.line(at(0.15, -1.48), at(0.15, 1.48), mint, 4);
      p.arrow(at(0.15, -0.62), at(0.7, -0.62));
      p.line(at(0.15, 0.36), at(t, 0.36), gold, 4);
      p.dot(at(0.15, 0.36), white);
      p.dot(at(t, 0.36));
      return '点积 ' + f(t) + ' − 平面偏移 0.15 = ' + f(t - 0.15) + '。白点是垂足，绿箭头指向正侧。';
    },
  ),
  primitives: demo(
    '采样点横坐标',
    -1.5,
    1.5,
    0.95,
    '先把四个象限折向第一象限，再减去半尺寸。只超出一个方向时，最近点落在边上。两个方向都超出时，必须用勾股定理合成两段超出量。内部则看哪一条边最近。',
    (p, x) => {
      const y = 0.1 + 0.42 * abs(x),
        q = abs(x) - 0.65,
        r = y - 0.38,
        d = hypot(max(q, 0), max(r, 0)) + min(max(q, r), 0);
      p.rect(-0.65, -0.38, 1.3, 0.76, wash);
      p.path([
        [-0.65, 0.38],
        [0.65, 0.38],
        [0.65, -0.38],
        [-0.65, -0.38],
        [-0.65, 0.38],
      ]);
      const h: Point = q < 0 && r < 0 && q > r ? [Math.sign(x) * 0.65, y] : [clamp(x, -0.65, 0.65), min(0.38, y)];
      p.line([x, y], h, gold, 4);
      p.dot(h, white);
      p.dot([x, y]);
      return (
        'q = (' + f(q) + ', ' + f(r) + ')，d = ' + f(d) + '。最近点位于' + (q > 0 && r > 0 ? '角上' : '边上') + '。'
      );
    },
  ),

  'rounded-box': demo(
    '圆角半径 r',
    0,
    0.38,
    0.15,
    '在宽 1.30、高 0.76 的矩形内，先把骨架向内缩 r，再用半径 r 的圆扫过骨架。这样最右端始终是 (0.65 − r) + r。把半径推到 0.38，骨架会退化为一条线段。',
    (p, r) => {
      const a = 0.65 - r,
        b = 0.38 - r;
      p.path(
        Array.from({ length: 4 }, (_, i) =>
          sample(24, (t) => {
            const angle = ((i + t) * PI) / 2;
            return [(i === 0 || i === 3 ? a : -a) + r * cos(angle), (i < 2 ? b : -b) + r * sin(angle)];
          }),
        ).flat(),
        mint,
        3,
        wash,
      );
      p.path(
        [
          [a, b],
          [-a, b],
          [-a, -b],
          [a, -b],
          [a, b],
        ],
        blue,
      );
      p.circle([a, b], r, gold);
      p.dot([a, b]);
      return '蓝色骨架的半尺寸为 (' + f(a) + ', ' + f(b) + ')，加回圆角后外框尺寸保持不变。';
    },
  ),
  'capsule-distance': demo(
    '沿胶囊移入端部',
    -1.5,
    1.5,
    0.88,
    '每个线段上的点都可以看成一个半径 0.18 的圆心。离查询点最近的圆心就是它在线段上的最近点。移动到端点外，圆心停止移动，等距离轮廓自然转成半圆。',
    (p, x) => {
      const { d, t } = segment(p, x, 0.18);
      return '最近圆心的 t = ' + f(t) + '，到中心线的距离 ' + f(d + 0.18) + ' 减去 0.18，得到 d = ' + f(d) + '。';
    },
  ),
  'triangle-distance': demo(
    '查询点横坐标',
    -1.4,
    1.4,
    0.24,
    '先在三条有限边上分别找最近点，选最短的一段。距离长度永远非负，所以还要沿同一绕向检查点在每条边的哪一侧。三次都在内侧时，把结果取负。',
    (p, x) => {
      const a = polygon(3, 0.7),
        q: Point = [x, 0.08],
        h = nearest(q, a);
      p.path(a, mint, 3, wash);
      let count = 0;
      a.slice(1).forEach((b, i) => {
        const v = a[i]!;
        if ((b[0] - v[0]) * (q[1] - v[1]) >= (b[1] - v[1]) * (x - v[0])) count++;
        p.line(q, closest(q, v, b), quiet);
      });
      p.line(q, h, gold, 4);
      p.dot(h, white);
      p.dot(q);
      return '通过 ' + count + ' / 3 次内侧测试，带符号距离为 ' + f(distance(q, h) * (count === 3 ? -1 : 1)) + '。';
    },
  ),
  'polygon-distance': demo(
    '边数 N',
    3,
    16,
    6,
    '固定外接圆半径 0.65，每次旋转 2π/N 得到下一个顶点。边的中点离圆心更近，它的半径是 0.65 × cos(π/N)。增加边数时，内切圆和外接圆逐渐重合。',
    (p, n) => {
      const a = polygon(n, 0.65),
        r = 0.65 * cos(PI / n);
      p.circle([0, 0], 0.65, quiet);
      p.path(a, mint);
      p.circle([0, 0], r, blue);
      p.arrow([0, 0], polar(PI / 2 + PI / n, r), gold);
      for (const v of a) p.dot(v, mint, 0.028);
      return '顶点角间隔 ' + f(360 / n, 1) + '°，内切半径 ' + f(r, 3) + '，与外接半径相差 ' + f(0.65 - r, 3) + '。';
    },
    1,
  ),
  'star-distance': demo(
    '水平射线起点',
    -1.2,
    1.2,
    -0.34,
    '凹星形的一条水平线可能穿过多个独立区域。让射线从橙点向右，每穿过一条边就翻转一次内外状态。边的两个端点要采用一致的半开区间规则，避免经过顶点时重复计数。',
    (p, x) => {
      const a = sample(10, (t) => polar(PI / 2 + tau * t, Math.round(10 * t) % 2 ? 0.32 : 0.86)),
        y = -0.38;
      p.path(a, mint, 3, wash);
      p.arrow([x, y], [1.6, y], gold);
      p.dot([x, y]);
      let count = 0;
      a.slice(1).forEach(([u, v], i) => {
        const [s, t] = a[i]!;
        if (v > y !== t > y) {
          const hit = s + ((u - s) * (y - t)) / (v - t);
          if (hit > x) {
            count++;
            p.dot([hit, y], white);
          }
        }
      });
      return '右侧共有 ' + count + ' 个交点，' + (count % 2 ? '奇数，点在星形内部。' : '偶数，点在星形外部或边界。');
    },
  ),
  'ellipse-distance': demo(
    '近似椭圆的线段数',
    4,
    64,
    12,
    '椭圆上的法线通常不经过圆心。蓝线沿圆心方向找交点，橙线则遍历折线的每一段，找最近点。增加线段数能减小弦和弧的偏差，也会增加每个片元的计算次数。',
    (p, n) => {
      const point = (t: number): Point => [0.75 * cos(t * tau), 0.32 * sin(t * tau)],
        q: Point = [0.7, 0.66],
        a = sample(n, point),
        h = nearest(q, a),
        b = point(Math.atan2(0.66 / 0.32, 0.7 / 0.75) / tau);
      p.path(sample(180, point), mint);
      p.path(a, quiet);
      p.line(q, b, blue, 3);
      p.line(q, h, gold, 4);
      p.dot(q);
      p.dot(h, white);
      return (
        '径向长度 ' +
        f(distance(q, b), 3) +
        '，到 ' +
        n +
        ' 条弦的最短距离 ' +
        f(distance(q, h), 3) +
        '。示例着色器使用 64 条弦。'
      );
    },
    1,
  ),
  'arc-distance': demo(
    '查询角度 θ（弧度）',
    -3.14,
    3.14,
    2.68,
    '整圆上的最近点沿径向取得。圆弧只保留 −2.2 到 2.2 弧度，因此超过范围时要改用较近的端点。再减去笔画半宽 0.07，端部也会自然变圆。',
    (p, t) => {
      const q = polar(t, 0.86),
        a = clamp(t, -2.2, 2.2),
        h = polar(a, 0.52);
      p.path(
        sample(100, (u) => polar(4.4 * u - 2.2, 0.52)),
        wash,
        0.14 * 180,
      );
      p.path(sample(100, (u) => polar(4.4 * u - 2.2, 0.52)));
      p.line(q, h, gold, 3);
      p.dot(q);
      p.dot(h, white);
      return (
        '最近点角度 ' +
        f(a) +
        '，落在' +
        (abs(t) >= 2.2 ? '端点' : '弧上') +
        '，笔画距离 ' +
        f(distance(q, h) - 0.07) +
        '。'
      );
    },
  ),
  transforms: demo(
    '统一缩放倍率 s',
    0.4,
    1.8,
    1.5,
    '设原圆半径 0.4，世界坐标中的采样点在 x = 0.9。放大 1.5 倍时，先用 0.9 ÷ 1.5 回到局部空间，算出距离 0.2。乘回 1.5 才得到世界距离 0.3，否则描边宽度会随缩放改变。',
    (p, s) => {
      p.circle([0, 0], 0.4 * s, mint, wash);
      p.circle([0, 0], 0.4, blue);
      p.line([0.4 * s, 0], [0.9, 0], gold, 4);
      p.dot([0.9, 0]);
      return '蓝圈为原形。局部距离 ' + f(0.9 / s - 0.4, 3) + ' × ' + f(s) + ' = 世界距离 ' + f(0.9 - 0.4 * s, 3) + '。';
    },
  ),
};
