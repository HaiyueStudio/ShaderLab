import {
  type Diagrams,
  type Point,
  type Plot,
  demo,
  sample,
  clamp,
  fract,
  smooth,
  mix,
  f,
  rgb,
  blue,
  mint,
  quiet,
  white,
  gold,
  wash,
  ink,
} from './drawing.js';
const { sin, abs, hypot, max, min, floor } = Math;

function combine(p: Plot, x: number, mode: 'union' | 'intersection' | 'difference' | 'smooth', k = 0) {
  function op(a: number, b: number) {
    if (mode === 'union') return min(a, b);
    if (mode === 'intersection') return max(a, b);
    if (mode === 'difference') return max(a, -b);
    const h = clamp(0.5 + (0.5 * (b - a)) / k);
    return mix(b, a, h) - k * h * (1 - h);
  }
  function pair(x: number, y: number): Point {
    const u = abs(x + 0.2) - 0.37,
      v = abs(y) - 0.28;
    return [hypot(max(u, 0), max(v, 0)) + min(max(u, v), 0) - 0.08, hypot(x - 0.25, y) - 0.4];
  }
  const ctx = p.ctx;
  ctx.save();
  ctx.scale(16 / 9, 16 / 9);
  const box = new Path2D(),
    circle = new Path2D();
  box.roundRect(-0.65, -0.36, 0.9, 0.72, 0.08);
  circle.arc(0.25, 0, 0.4, 0, Math.PI * 2);
  ctx.fillStyle = wash;
  if (mode === 'smooth') {
    // These two fields are symmetric about y=0 and increase with |y|.
    // Solve for the zero contour without quantizing the curve to a coarse pixel grid.
    const upper = sample(300, (t) => {
      const u = 1.3 * t - 0.65;
      let lo = 0,
        hi = 0.56;
      for (let i = 0; i < 10; i++) {
        const y = (lo + hi) / 2;
        if (op(...pair(u, y)) < 0) lo = y;
        else hi = y;
      }
      return [u, lo];
    });
    p.path([...upper, ...upper.reverse().map(([u, y]): Point => [u, -y])], mint, 2, wash);
  } else if (mode === 'union') {
    ctx.fill(box);
    ctx.fill(circle);
  } else {
    ctx.save();
    ctx.clip(box);
    if (mode === 'difference') circle.rect(-1, -1, 2, 2);
    ctx.fill(circle, 'evenodd');
    ctx.restore();
  }
  ctx.lineWidth = 0.009;
  ctx.strokeStyle = blue;
  ctx.stroke(box);
  ctx.strokeStyle = gold;
  ctx.beginPath();
  ctx.arc(0.25, 0, 0.4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  p.line([-1.7, 0], [1.7, 0], quiet);
  p.dot([(x * 80) / 45, 0], white);
  const [a, b] = pair(x, 0),
    d = op(a, b);
  return (
    '白点处 A = ' +
    f(a) +
    '，B = ' +
    f(b) +
    '，组合值 ' +
    f(d, 3) +
    '。' +
    (abs(d) < 1e-6 ? '点在边界上。' : d < 0 ? '保留该点。' : '排除该点。')
  );
}
// Deterministic teaching samples, independent of the shader's hash implementation.
function lattice(i: number, j = 0, k = 0) {
  return fract(sin(i * 31.79 + j * 77.41 + k * 119.31 + 9.2) * 17351.85);
}
export function noise(x: number, y = 0, z = 0) {
  const a = floor(x),
    b = floor(y),
    c = floor(z),
    u = smooth(fract(x)),
    v = smooth(fract(y));
  const row = (j: number, k: number) => mix(lattice(a, j, k), lattice(a + 1, j, k), u);
  const layer = (k: number) => mix(row(b, k), row(b + 1, k), v);
  return mix(layer(c), layer(c + 1), smooth(fract(z)));
}
function fbm(x: number, y: number, z: number, n: number) {
  let total = 0,
    weight = 0;
  for (let i = 0; i < n; i++) {
    const s = 2 ** i;
    total += noise(x * s + 7 * i, y * s + 3 * i, z * s) / s;
    weight += 1 / s;
  }
  return total / weight;
}
function tiles(p: Plot, color: (x: number, y: number) => string) {
  for (let i = 0; i < 72; i++)
    for (let j = 0; j < 36; j++)
      p.rect(i / 20 - 1.8, j / 20 - 0.9, 0.052, 0.052, color((i + 0.5) / 72, (j + 0.5) / 36));
}
function sea(v: number) {
  return rgb(0.06 + 0.46 * v, 0.12 + 0.78 * v, 0.26 + 0.59 * v);
}
function terrain(p: Plot, n: number, z: number) {
  tiles(p, (x, y) => sea(fbm(x * 6, y * 3, z, n)));
  p.dot([0, 0], gold);
  return (
    '中心采样值 ' + f(fbm(3, 1.5, z, n), 3) + '，共 ' + n + ' 层，最细一层的频率是首层的 ' + 2 ** (n - 1) + ' 倍。'
  );
}
export const fields: Diagrams = {
  boolean: demo(
    '采样点 x',
    -0.9,
    0.9,
    0.04,
    '用负数表示内部。白点放在 x = 0.50 时，圆角矩形给出 0.25，圆给出 −0.15。只要任意一个值为负，min 就保留这个点。沿横轴拖动，看看哪一处开始由圆决定结果。',
    (p, x) => combine(p, x, 'union'),
  ),
  intersection: demo(
    '采样点 x',
    -0.9,
    0.9,
    0,
    '同样的两个图形，这次要同时在内部。原点处两个读数分别是 −0.25 和 −0.15，较大的值仍为负。把点移出任意一个图形，max 就变成正数。绿色区域只剩重叠部分。',
    (p, x) => combine(p, x, 'intersection'),
  ),
  difference: demo(
    '采样点 x',
    -0.9,
    0.9,
    -0.35,
    '挖去圆形 B 时，需要保留 A 内且 B 外的点。先对 B 的读数取反，再和 A 求交。试把白点拖到原点，虽然 A 为负，−B 却为正，所以这个点被挖掉了。',
    (p, x) => combine(p, x, 'difference'),
  ),
  smooth: demo(
    '混合宽度 k',
    0.02,
    0.6,
    0.28,
    '当两距离相等，权重 h 正好是 0.5，平滑并集会比硬并集再减去 k/4，轮廓向外鼓起。白点固定在两场等值处，观察 k 增加时的读数。差值超过 k 时，权重会被截断到端点。',
    (p, k) => combine(p, 0.05, 'smooth', k),
  ),
  patterns: demo(
    '水平坐标 x',
    -1.7,
    1.7,
    -0.15,
    '每隔 0.62 重复一次，先除以周期，再取 floor 得到格号。负数也要向下取整，例如 −0.15 落在第 −1 格。去掉整数部分后再减 0.5，就能把每格的中心当作自己的原点。',
    (p, x) => {
      for (let j = -2; j < 2; j++)
        for (let i = -3; i < 3; i++) {
          const c = (i + 0.5 - 0.5 * abs(j % 2)) * 0.62;
          p.rect(c - 0.29, j * 0.44 + 0.02, 0.58, 0.4, j === 0 && i === floor(x / 0.62) ? wash : ink);
          p.dot([c, j * 0.44 + 0.22], quiet, 0.02);
        }
      p.dot([x, 0.22]);
      return (
        '橙点位于第 ' + floor(x / 0.62) + ' 格，局部横坐标 ' + f((fract(x / 0.62) - 0.5) * 0.62) + '。相邻行错开半格。'
      );
    },
  ),
  noise: demo(
    '采样位置 x',
    0,
    7.99,
    2.35,
    '图中用固定的一组示例格点值演示采样。x = 2.35 和 2.99 都向下取整为 2，所以高度相同。跨过 3 才换值。来回拖动同一段，可以验证随机外观和可复现性可以同时成立。',
    (p, x) => {
      p.graph((t) => lattice(floor(t * 8)), x / 8);
      return '格号 ' + floor(x) + '，格点值 ' + f(lattice(floor(x)), 3) + '。阶梯边缘来自取整。';
    },
  ),
  'noise-1d-linear': demo(
    '格内位置 f',
    0,
    1,
    0.25,
    '假定两个格点值分别为 0.2 和 0.8。走到四分之一处，就从左端增加 0.6 × 0.25，得到 0.35。两段共享一个端点时不会跳变，但下一段的斜率仍可能突变。',
    (p, x) => {
      p.graph((t) => 0.2 + 0.6 * t, x);
      return (
        '左端贡献 ' + f(0.2 * (1 - x), 3) + '，右端贡献 ' + f(0.8 * x, 3) + '，相加为 ' + f(0.2 + 0.6 * x, 3) + '。'
      );
    },
  ),
  'noise-1d-smooth': demo(
    '格内位置 f',
    0,
    1,
    0.25,
    '仍用 0.2 和 0.8 两个端点。四分之一处的平滑权重只有 0.15625，结果约为 0.294。蓝线匀速，绿线在两端减速到零。拖到中点，比较两条线的高度和斜率。',
    (p, x) => {
      p.graph((t) => 0.2 + 0.6 * t, x, blue);
      p.graph((t) => 0.2 + 0.6 * smooth(t), x);
      return (
        '线性值 ' +
        f(0.2 + 0.6 * x, 3) +
        '，平滑值 ' +
        f(0.2 + 0.6 * smooth(x), 3) +
        '。平滑权重的斜率为 ' +
        f(6 * x * (1 - x)) +
        '。'
      );
    },
  ),
  'noise-2d': demo(
    '格内横坐标 u',
    0,
    1,
    0.4,
    '先分别混合下边和上边的角点，再混合两条边的结果。竖直位置固定在正中间，此时上下各占一半。拖动橙点，观察左右权重如何同时影响两条边。',
    (p, x) => {
      const a = (u: number) => mix(0.1, 0.9, smooth(u)),
        b = (u: number) => mix(0.8, 0.4, smooth(u));
      tiles(p, (u, v) => sea(mix(a(u), b(u), smooth(v))));
      p.line([x * 3.6 - 1.8, -0.9], [x * 3.6 - 1.8, 0.9], white);
      for (const s of [0, 1]) {
        p.text(3 * s - 1.5, -0.7, f(a(s), 1));
        p.text(3 * s - 1.5, 0.7, f(b(s), 1));
      }
      p.dot([x * 3.6 - 1.8, 0]);
      return '下边 ' + f(a(x)) + '，上边 ' + f(b(x)) + '，中间值 ' + f((a(x) + b(x)) / 2, 3) + '。';
    },
  ),
  'noise-fbm': demo(
    '噪声层数',
    1,
    5,
    3,
    '前两层的相对振幅为 1 和 0.5。若采样值分别为 0.2 和 0.8，归一化结果是 (0.2 + 0.4) ÷ 1.5 = 0.4。下面用固定格点逐层叠加，每加一层，频率翻倍，振幅减半。',
    (p, n) => terrain(p, n, 0),
    1,
  ),
  'noise-heightmap': demo(
    '海平面高度',
    0.1,
    0.9,
    0.4,
    '每个平面坐标只保存一个高度 h。把 h 低于阈值的像素涂蓝，其余涂成陆地。抬高海平面时，低地最先被淹没。这个表达方式无法在同一个坐标同时保存洞底和洞顶。',
    (p, v) => {
      let dry = 0;
      tiles(p, (x, y) => {
        const h = fbm(x * 5, y * 2.5, 0, 3);
        if (h < v) return '#185480';
        dry++;
        return h < v + 0.04 ? '#eac47d' : h > 0.72 ? '#b8cbc7' : '#308871';
      });
      return '当前陆地占 ' + f((100 * dry) / (72 * 36), 1) + '%，浅黄色是高出海平面不足 0.04 的海岸。';
    },
  ),
  'noise-3d': demo(
    '切片深度 z',
    0,
    1,
    0.35,
    '先在前后两个面上各做一次二维插值，再沿深度混合。z = 0 时只看到前面，z = 1 时只看到后面。观察中心点，它的变化来自同一个三维场的不同截面。',
    (p, z) => {
      tiles(p, (x, y) => sea(noise(6 * x, 3 * y, z)));
      p.dot([0, 0]);
      return (
        '前层 ' +
        f(noise(3, 1.5, 0)) +
        '，后层 ' +
        f(noise(3, 1.5, 1)) +
        '，后层权重 ' +
        f(smooth(z)) +
        '，当前 ' +
        f(noise(3, 1.5, z), 3) +
        '。'
      );
    },
  ),
  'noise-fbm3d': demo(
    '空间切片 z',
    0,
    2,
    0.5,
    '把同一深度坐标交给四层噪声，每层都同时缩放 x、y 和 z。深度只移动 0.1 时，第四层已经走过 0.8 个格子，所以细小结构变化得更快。',
    (p, z) => terrain(p, 4, z),
  ),
  warp: demo(
    '位移强度',
    0,
    1.2,
    0.5,
    '先画一组等间距条纹，再用另一张连续的场偏移采样位置。这里取 q.x = x + 强度 × (noise − 0.5)。减去 0.5 让条纹能向两侧弯曲。调到零时，看看原始条纹能否恢复。',
    (p, k) => {
      for (let i = -5; i <= 5; i++)
        p.path(
          sample(70, (t) => [i * 0.3 - k * (noise(i * 0.36, 2.5 * t) - 0.5), 1.8 * t - 0.9]),
          i === 0 ? gold : mint,
          3,
        );
      return '横向偏移最多 ' + f(k / 2) + '。橙色线标记原本位于中央的一条等值线。';
    },
  ),
};
