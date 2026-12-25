import {
  type Diagrams,
  type Point,
  type Plot,
  demo,
  sample,
  clamp,
  fract,
  mix,
  distance,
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
const { sin, cos, abs, hypot, max, min, exp, PI, floor } = Math;

export function costs(p: Plot, scale: number, layers: number, maxLayers = layers) {
  const w = 1280 * scale,
    h = 720 * scale;
  p.rect(-1.5, -0.84, 3, 1.6875, ink);
  p.rect(-1.5, -0.84, 3 * scale, 1.6875 * scale, wash);
  p.text(0, 0.28, w + ' × ' + h);
  p.text(0, -0.22, '× ' + layers, gold);
  p.rect(-1.5, -0.72, 3, 0.07, quiet);
  p.rect(-1.5, -0.72, (3 * scale * scale * layers) / maxLayers, 0.07, gold);
  return (
    w +
    ' × ' +
    h +
    ' × ' +
    layers +
    ' = ' +
    (w * h * layers).toLocaleString('en-US') +
    ' 次循环。这里只估算工作量，不预测毫秒数。'
  );
}
export const inputs: Diagrams = {
  animation: demo(
    '时间 t（秒）',
    0,
    8,
    1,
    '正弦函数每走 2π 重复一次。横向角速度为 1.5，周期约 4.19 秒。纵向角速度为 1，周期约 6.28 秒。只看横向坐标回到原位，不能断定整段动画已经循环。',
    (p, t) => {
      const at = (u: number): Point => [0.25 + 0.3 * sin(1.5 * u), 0.1 * cos(u)];
      p.path(
        sample(300, (k) => at(k * 4 * PI)),
        quiet,
      );
      p.path(
        sample(100, (k) => at(k * t)),
        mint,
      );
      p.circle(at(t), 0.4, blue);
      p.dot(at(t));
      return (
        '圆心 (' +
        at(t)
          .map((x) => f(x, 3))
          .join(', ') +
        ')。绿色是已走过的轨迹，完整轨迹需要 4π 秒。'
      );
    },
  ),
  textures: demo(
    '纹理坐标 u',
    0,
    1,
    0.32,
    '用四个颜色各异的示例纹素说明线性采样。它们的中心依次在 0.125、0.375、0.625、0.875。采样点位于两个中心正中时，各取一半。这里将边界夹紧，移动到最边缘时保持端点颜色。',
    (p, t) => {
      const colors = [
        [0.12, 0.43, 0.82],
        [0.2, 0.92, 0.74],
        [1, 0.7, 0.36],
        [0.58, 0.38, 0.92],
      ];
      function at(u: number) {
        const x = clamp(4 * u - 0.5, 0, 3),
          a = colors[floor(x)]!,
          b = colors[min(3, floor(x) + 1)]!;
        const c = a.map((v, i) => mix(v, b[i]!, fract(x)));
        return rgb(c[0]!, c[1]!, c[2]!);
      }
      for (let i = 0; i < 4; i++) {
        p.rect(-1.6 + 0.8 * i, 0.14, 0.79, 0.54, at((i + 0.5) / 4));
        p.dot([-1.2 + 0.8 * i, 0.41], white, 0.025);
      }
      p.strip(at, -0.4, 0.54);
      p.line([t * 3.2 - 1.6, -0.75], [t * 3.2 - 1.6, 0.75], white, 3);
      return '上排为原始纹素，下排为插值结果。白线处取到 ' + at(t) + '。';
    },
  ),
  'mouse-position': demo(
    '鼠标横坐标（像素）',
    0,
    800,
    600,
    '以 800 × 500 画布为例，固定鼠标高度 300 像素。横坐标 600 先乘 2 再减去 800，最后除以高度 500，得到 0.8。鼠标和片元用同一套换算，十字才会跟在光圈中心。',
    (p, x) => {
      const u = (2 * x - 800) / 500;
      p.rect(-1.44, -0.9, 2.88, 1.8, ink);
      p.line([-1.44, 0], [1.44, 0]);
      p.line([0, -0.9], [0, 0.9]);
      p.circle([0.9 * u, 0.18], 0.315, mint, wash);
      p.line([0.9 * u - 0.12, 0.18], [0.9 * u + 0.12, 0.18], gold);
      p.line([0.9 * u, 0.06], [0.9 * u, 0.3], gold);
      return 'iMouse.xy = (' + x + ', 300)，UV = (' + f(x / 800) + ', 0.60)，中心坐标 = (' + f(u) + ', 0.20)。';
    },
    1,
  ),
  'mouse-drag': demo(
    '拖动进度（%）',
    0,
    100,
    65,
    '按下时把起点存入 iMouse.zw，移动时更新 xy。松开后用 z 的符号区分状态，用 abs(zw) 找回起点。把滑块移到 100% 模拟释放，线段会保留，颜色提示也会改变。',
    (p, v) => {
      const a: Point = [-0.9, -0.4],
        b: Point = [-0.9 + v * 0.02, -0.4 + v * 0.009];
      p.line(a, b, v === 100 ? quiet : gold, 8);
      p.circle(b, 0.28);
      p.dot(a, white);
      p.dot(b);
      return (
        (v === 100 ? '已释放' : v ? '拖动中' : '按下') +
        '，位移 (' +
        f(0.02 * v) +
        ', ' +
        f(0.009 * v) +
        ')，长度 ' +
        f(distance(a, b)) +
        '。'
      );
    },
    1,
  ),
  'keyboard-held': demo(
    '模拟输入帧',
    1,
    5,
    3,
    '依次模拟松开、按上、按上和右、只按右、左右同时按下。对角向量 (1, 1) 的长度约 1.414。除以 max(长度, 1)，让斜走与直走一样快。试试最后一帧，左右输入会正好抵消。',
    (p, frame) => {
      const keys = ['松开', '上', '上 + 右', '右', '左 + 右'];
      const x = Number(frame === 3 || frame === 4),
        y = Number(frame === 2 || frame === 3),
        l = hypot(x, y),
        scale = 0.73 / max(l, 1);
      p.circle([0, 0], 0.73, quiet);
      p.line([-0.93, 0], [0.93, 0]);
      p.line([0, -0.9], [0, 0.9]);
      if (l) {
        p.arrow([0, 0], [x * 0.73, y * 0.73], gold);
        p.arrow([0, 0], [scale * x, scale * y]);
      }
      p.dot([0, 0], white, 0.03);
      return (
        keys[frame - 1] +
        '，输入 (' +
        x +
        ', ' +
        y +
        ')，长度 ' +
        f(l) +
        '。绿色方向 (' +
        f(x / max(l, 1)) +
        ', ' +
        f(y / max(l, 1)) +
        ')。'
      );
    },
    1,
  ),
  'keyboard-toggle': demo(
    '模拟帧',
    1,
    10,
    4,
    '空格在第 2 帧和第 7 帧分别按下。按住期间 held 一直为 1，pressed 只亮第一帧，toggled 则在每次按下时翻转。对比第 4 帧和第 6 帧，就能理解开关为何可以在松手后继续生效。',
    (p, v) => {
      const state = (i: number) => [(i >= 2 && i <= 4) || i === 7 || i === 8, i === 2 || i === 7, i >= 2 && i < 7];
      ['held', 'pressed', 'toggled'].forEach((s, j) => {
        p.text(-1.37, 0.48 - j * 0.44, s);
        for (let i = 1; i <= 10; i++) p.rect(-1 + i * 0.25, 0.34 - j * 0.44, 0.224, 0.28, state(i)[j] ? mint : ink);
      });
      p.line([-0.89 + v * 0.25, -0.7], [-0.89 + v * 0.25, 0.9], gold, 4);
      return '第 ' + v + ' 帧，held / pressed / toggled = ' + state(v).map(Number).join(' / ') + '。';
    },
    1,
  ),
  'keyboard-movement': demo(
    '每秒帧数',
    10,
    120,
    60,
    '按住右键一秒，速度设为每秒 0.6。每帧将上一帧的位置加上 0.6 × Δt。绿色表示按秒积分，橙色固定每帧前进 0.01。只有在 60 帧时两条轨迹重合。',
    (p, v) => {
      for (const [i, dx] of [0.6 / v, 0.01].entries()) {
        const y = 0.32 - i * 0.64;
        p.line([-1.5, y], [1.5, y]);
        for (let j = 0; j <= v; j++) p.dot([-1.5 + 2.5 * j * dx, y], i ? gold : mint, 0.026);
        p.dot([-1.5 + 2.5 * v * dx, y], white);
      }
      return '每帧 Δt = ' + f(1 / v, 4) + ' 秒。一秒后绿色位移 0.60，橙色位移 ' + f(0.01 * v) + '。';
    },
    1,
  ),
  interaction: demo(
    '字母键码',
    65,
    90,
    65,
    '把字形图集分成 16 列、16 行，按零起始编号。A 的键码 65 除以 16 得 4 余 1，因此落在第 4 行第 1 列。图中放大显示字母所在的两行，试试从 O 移到 P 时列号如何回绕。',
    (p, k) => {
      for (let i = 64; i < 96; i++) {
        const x = -1.69 + (i % 16) * 0.225,
          y = floor(i / 16) === 4 ? 0.24 : -0.24;
        p.rect(x - 0.103, y - 0.18, 0.207, 0.36, i === k ? wash : ink);
        p.text(x, y, String.fromCharCode(i), i === k ? mint : quiet);
      }
      return (
        String.fromCharCode(k) +
        ' 落在 (' +
        (k % 16) +
        ', ' +
        floor(k / 16) +
        ')，格心 UV = (' +
        f(((k % 16) + 0.5) / 16, 3) +
        ', ' +
        f((floor(k / 16) + 0.5) / 16, 3) +
        ')。'
      );
    },
    1,
  ),
  feedback: demo(
    '距上次输入的时间（秒）',
    0,
    3,
    0.5,
    '只给第一帧一个亮点，随后保持零输入。每帧把旧值乘以 exp(−1.4 × Δt)，连续乘两次半秒的衰减系数，恰好等于一次整秒的衰减。实际示例还会用 max 保留新的亮点。',
    (p, t) => {
      p.graph((x) => exp(-4.2 * x), t / 3);
      return '初始亮度为 1，经过 ' + f(t) + ' 秒后保留 ' + f(100 * exp(-1.4 * t), 1) + '%。半衰期约 0.50 秒。';
    },
  ),
  atmosphere: demo(
    '观察距离',
    0,
    30,
    6,
    '同一层雾中，光每走过相同的距离都会损失相同比例。密度为 0.12 时，经过约 5.78 个单位，物体颜色和雾色各占一半。上条从近到远，下条显示当前距离的混色。',
    (p, v) => {
      const color = (d: number) => {
        const t = exp(-0.12 * d);
        return rgb(mix(0.14, 0.96, t), mix(0.22, 0.63, t), mix(0.3, 0.21, t));
      };
      p.strip((t) => color(t * 30), 0.3, 0.75);
      p.rect(-1.6, -0.68, 3.2, 0.4, color(v));
      p.dot([-1.6 + (v * 3.2) / 30, 0.3], white);
      return 'T = ' + f(exp(-0.12 * v), 3) + '，雾色权重为 ' + f(100 * (1 - exp(-0.12 * v)), 1) + '%。';
    },
  ),
  glow: demo(
    '线性亮度',
    0,
    8,
    2,
    '亮度为 2 和 8 的像素直接截断后都会变成 1。用 L ÷ (1 + L) 压缩，前者为 0.667，后者为 0.889，亮部仍能看出层次。蓝线展示截断，绿线展示压缩。',
    (p, v) => {
      p.graph((t) => min(1, t * 8), v / 8, blue);
      p.graph((t) => (8 * t) / (1 + 8 * t), v / 8);
      return '直接截断 ' + f(min(1, v), 3) + '，压缩映射 ' + f(v / (1 + v), 3) + '。';
    },
  ),
  scene: demo(
    '相机绕行角度（度）',
    -60,
    60,
    22,
    '俯视场景时，相机沿圆弧运动，每一帧都要从相机位置重新指向目标。橙点为相机，绿线为前向轴，蓝线为两条边缘射线。只移动相机却不更新方向，会让主体滑出画面。',
    (p, v) => {
      const a = (v * PI) / 180,
        c: Point = [1.32 * sin(a), 0.52 - 1.32 * cos(a)];
      p.circle([0, 0.52], 0.21, mint, wash);
      p.rect(-0.63, 0.35, 0.24, 0.32, blue);
      for (const t of [-0.55, 0.55]) p.line(c, [c[0] - 1.6 * sin(a + t), c[1] + 1.6 * cos(a + t)], blue);
      p.arrow(c, [0, 0.52]);
      p.dot(c);
      return '归一化前向轴为 (' + f(-sin(a)) + ', ' + f(cos(a)) + ')，始终指向中央目标。';
    },
    1,
  ),
  performance: demo(
    '主射线步进上限',
    20,
    100,
    80,
    '把 1280 × 720 当作固定画布。若每条主射线都走到上限，80 步约需要 7373 万次距离查询。提早命中会少走，阴影和环境遮蔽又会额外发射查询。计数适合比较上限，真正的耗时要在目标设备测量。',
    (p, n) => costs(p, 1, n, 100),
    1,
  ),
};
