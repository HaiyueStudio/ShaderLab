import {
  type Diagrams,
  type Point,
  type Plot,
  demo,
  sample,
  clamp,
  distance,
  f,
  polar,
  tau,
  blue,
  mint,
  quiet,
  white,
  gold,
  wash,
  ink,
} from './drawing.js';
const { sin, cos, abs, hypot, max, min, exp, sqrt, PI } = Math;

import { noise } from './fields.js';
function boxDistance(x: number, y: number) {
  return hypot(max(x, 0), max(y, 0)) + min(max(x, y), 0);
}
function opacity(d: number) {
  return 1 - exp(-1.2 * d);
}
function voxel(p: Plot, threshold: number, level: number) {
  let total = 0;
  for (let i = 0; i < 32; i++) {
    const h = level + 12 * noise(i * 0.14, 2.3);
    for (let j = 0; j < 16; j++)
      if (j + 0.5 < h && (j < 2 || noise(i * 0.19 + 5.2, j * 0.19 + 1.3, 10) > threshold)) {
        total++;
        p.rect(
          (i - 16) * 0.108,
          (j - 8) * 0.108,
          0.1,
          0.1,
          j < 2 && threshold >= 0 ? quiet : j + 1.5 >= h ? mint : '#2d7794',
        );
      }
  }
  return (
    '剖面中有 ' +
    total +
    ' 个实心格。' +
    (threshold < 0 ? '每列从底部连续填到地表。' : '灰色底层受到保护，蓝色层按阈值挖空。')
  );
}
export const scene: Diagrams = {
  rays: demo(
    '成像面横坐标 x',
    -1.5,
    1.5,
    0.8,
    '从针孔到成像面的距离取 1.8。屏幕中心对应正前方，偏到 x = 0.8 时，视线偏转 atan(0.8 ÷ 1.8)。归一化只改变向量长度，因此沿射线走 1 个单位时，所有像素对应的实际步长相同。',
    (p, x) => {
      p.line([-0.95, 0.36], [0.95, 0.36], blue, 4);
      p.line([0, -0.72], [0, 0.72]);
      p.arrow([0, -0.72], [0.84 * x, 0.792]);
      p.dot([0.6 * x, 0.36]);
      p.dot([0, -0.72], white);
      const l = hypot(x, 1.8);
      return '俯视图中，白点为相机，橙点为屏幕样本。单位方向 (x, z) = (' + f(x / l) + ', ' + f(-1.8 / l) + ')。';
    },
  ),
  sdf3d: demo(
    '切片深度 z',
    -0.85,
    0.85,
    0.25,
    '固定 z 后，半径为 0.65 的球在切面上留下一圈交线。令三维距离等于零，得到截面半径 √(0.65² − z²)。超过球顶后已经没有交线，但空间距离仍然可以求值。',
    (p, z) => {
      const r = sqrt(max(0, 0.65 ** 2 - z * z));
      p.circle([-0.93, 0], 0.65, blue, ink);
      p.line([-1.74, z], [-0.12, z], gold, 4);
      p.line([-0.93 - r, z], [-0.93 + r, z], mint, 6);
      if (abs(z) <= 0.65) p.circle([0.9, 0], r, mint, wash);
      p.dot([0.9, 0], gold);
      return (
        '左图看切面的位置，右图俯看切面。' +
        (abs(z) > 0.65 ? '切面已离开球体。' : '截面半径 ' + f(r, 3) + '。') +
        '截面中心的空间距离是 ' +
        f(abs(z) - 0.65, 3) +
        '。'
      );
    },
  ),
  march: demo(
    '沿射线步进次数',
    1,
    7,
    3,
    '从白点出发，每次计算到最近表面的距离，把它当作本次能前进的长度。蓝圈内部没有表面，射线可以安全地走到圈边。越靠近斜着掠过的表面，步子越小。这里用 0.001 作为命中阈值。',
    (p, n) => {
      const center: Point = [0.48, 0.04],
        y = -0.43;
      let x = -1.5,
        d = 0,
        count = 0;
      p.circle(center, 0.66, mint, wash);
      p.line([x, y], [1.6, y]);
      p.dot([x, y], white);
      for (let i = 0; i < n; i++) {
        d = distance([x, y], center) - 0.66;
        if (d < 0.001) break;
        p.circle([x, y], d, blue, '', 1.6);
        p.line([x, y], [x + d, y], gold, 4);
        x += d;
        count++;
        p.dot([x, y], gold, 0.025);
      }
      d = distance([x, y], center) - 0.66;
      return (
        '已经走了 ' +
        count +
        ' 步，累计前进 ' +
        f(x + 1.5, 3) +
        '。剩余距离 ' +
        f(d, 4) +
        (d < 0.001 ? '，判定命中。' : '，继续采样。')
      );
    },
    1,
  ),
  'sphere-distance': demo(
    '查询点高度 y',
    -0.85,
    0.9,
    -0.57,
    '在 z = 0 的截面里，大球最低点为 −0.12 − 0.53 = −0.65，地面在 −0.70。中间只剩 0.05 的空隙。让点沿两球中心附近移动，比较球面和地面的三个读数，最小值决定组合场。',
    (p, y) => {
      p.circle([-0.62, -0.12], 0.53, mint, wash);
      p.circle([-0.8, 0.58], 0.17, blue, ink);
      p.line([-1.8, -0.7], [1.8, -0.7], gold, 4);
      p.dot([-0.62, y], white);
      const d = [abs(y + 0.12) - 0.53, hypot(0.18, y - 0.58) - 0.17, y + 0.7];
      d.forEach((v, i) => {
        p.text(0.94, 0.42 - i * 0.4, ['S1', 'S2', 'Y'][i] + '  ' + f(v, 3), v === min(...d) ? mint : white);
      });
      return (
        '白点处，球一、球二、地面的最小值是 ' +
        f(min(...d), 3) +
        '，来自' +
        ['大球', '小球', '地面'][d.indexOf(min(...d))] +
        '。'
      );
    },
  ),
  'box-distance-3d': demo(
    '查询点深度 z',
    0,
    0.85,
    0.56,
    '盒子半边长取 0.35。固定 x = 0.55、y = 0.50，已经分别超出两张面 0.20 和 0.15。z 没超过盒顶时，到棱的距离为 0.25。越过盒顶后还要加上第三个方向的平方项。',
    (p, z) => {
      const q = [0.2, 0.15, max(0, z - 0.35)];
      q.forEach((v, i) => {
        const x = i * 0.9 - 1.12;
        p.rect(x, -0.56, 0.44, 1.18, ink);
        p.rect(x, -0.56, 0.44, 2.3 * v, [mint, blue, gold][i]!);
        p.text(x + 0.22, -0.76, 'xyz'[i]!);
        p.text(x + 0.22, 0.78, f(v));
      });
      return '三个方向超出的长度合成为 ' + f(hypot(...q), 3) + '，最近点落在' + (z < 0.35 ? '棱上' : '角上') + '。';
    },
  ),
  'torus-distance': demo(
    '距旋转轴的半径 ρ',
    0,
    0.7,
    0.37,
    '沿旋转轴剖开圆环，会得到两个小圆。大半径 0.37 决定小圆圆心的位置，小半径 0.10 决定管壁厚度。固定 y = 0，沿半径向外走，先经过空洞，再进入管壁，最后离开圆环。',
    (p, r) => {
      p.line([0, -0.84], [0, 0.84]);
      for (const side of [-1, 1]) {
        p.circle([side * 0.74, 0], 0.2, mint, wash);
        p.dot([side * 0.74, 0], white, 0.024);
      }
      p.line([0.74, 0], [2 * r, 0], gold, 4);
      p.dot([2 * r, 0]);
      return 'd = |' + f(r) + ' − 0.37| − 0.10 = ' + f(abs(r - 0.37) - 0.1) + '。零点分别在 0.27 和 0.47。';
    },
  ),
  'cylinder-distance': demo(
    '采样高度 y',
    -0.82,
    0.82,
    0.61,
    '沿轴剖开圆柱，问题变成到矩形的距离。在半径 0.17、半高 0.43 的圆柱外，固定径向位置为 0.30。低于顶盖时只需横移 0.13，高于顶盖时还要沿竖直方向靠近。',
    (p, y) => {
      p.rect(-0.17, -0.43, 0.34, 0.86, wash);
      p.path([
        [-0.17, 0.43],
        [0.17, 0.43],
        [0.17, -0.43],
        [-0.17, -0.43],
        [-0.17, 0.43],
      ]);
      const h: Point = [0.17, clamp(y, -0.43, 0.43)];
      p.line([0.3, y], h, gold, 3);
      p.dot(h, white);
      p.dot([0.3, y]);
      return (
        '径向超出 0.13，高度超出 ' +
        f(max(0, abs(y) - 0.43)) +
        '，合成距离为 ' +
        f(boxDistance(0.13, abs(y) - 0.43), 3) +
        '。'
      );
    },
  ),
  'extrusion-distance': demo(
    '拉伸半深度 h',
    0.02,
    0.46,
    0.13,
    '把同一个六边形分别放在 z = −h 与 z = h，两圈对应顶点连起来就形成侧壁。中心点到侧壁为内切半径，到端盖为 h。离哪个面更近，就用哪个距离决定内部的负值。',
    (p, h) => {
      const face = (s: number) =>
        sample(6, (t) => [0.63 * cos(t * tau + PI / 2) + s * h, 0.63 * sin(t * tau + PI / 2) + s * h * 0.57]);
      const a = face(-1),
        b = face(1);
      p.path(a, blue);
      a.forEach((q, i) => p.line(q, b[i]!, quiet));
      p.path(b, mint);
      p.dot([0, 0]);
      return (
        '总深度 ' +
        f(2 * h) +
        '，侧壁距中心 ' +
        f(0.34 * cos(PI / 6), 3) +
        '，中心的有符号距离 ' +
        f(-min(h, 0.34 * cos(PI / 6)), 3) +
        '。'
      );
    },
  ),
  normals: demo(
    '表面角度（度）',
    -150,
    150,
    45,
    '在表面点左右各偏移一小步，用两次距离之差估算 x 方向的变化，再对 y、z 重复。把差分向量归一化后就得到朝外的单位法线。这里用球的赤道截面验证，法线应该指向远离圆心的一侧。',
    (p, v) => {
      const [x, y] = polar((v * PI) / 180, 0.5),
        dx = hypot(x + 0.01, y) - hypot(x - 0.01, y),
        dy = hypot(x, y + 0.01) - hypot(x, y - 0.01),
        l = hypot(dx, dy);
      p.circle([0, 0], 0.5, blue, ink);
      p.line([0, 0], [x, y]);
      p.arrow([x, y], [x + (0.42 * dx) / l, y + (0.42 * dy) / l]);
      p.dot([x, y]);
      return (
        '差分 Δx = ' + f(dx, 4) + '，Δy = ' + f(dy, 4) + '。归一化后 n = (' + f(dx / l) + ', ' + f(dy / l) + ', 0)。'
      );
    },
    1,
  ),
  'volume-sphere': demo(
    '光线距球心的偏移',
    -0.85,
    0.85,
    0.4,
    '同一个透明球，中心比边缘更浓，因为光在介质里走得更远。平行射线穿过球心时，路径长为直径 1.5。消光系数取 1.2，剩下的背景比例为 exp(−1.8)，约 16.5%。',
    (p, y) => {
      const h = sqrt(max(0, 0.75 ** 2 - y * y));
      p.circle([0, 0], 0.75, blue, ink);
      p.arrow([-1.7, y], [1.7, y], quiet);
      if (h) p.line([-h, y], [h, y], mint, 8);
      return (
        '路径长 ' +
        f(2 * h, 3) +
        '，背景透过 ' +
        f(100 * (1 - opacity(2 * h)), 1) +
        '%，体积不透明度 ' +
        f(opacity(2 * h), 3) +
        '。'
      );
    },
  ),
  'volume-box': demo(
    '光线倾角（度）',
    -42,
    42,
    16,
    '先找射线位于每对平行面之间的时间区间。进入整个盒子要等最后一组面允许通过，离开时只要有一组面越界即可。这个二维剖面把第三轴固定在盒内，方便直接看两个区间的交集。',
    (p, v) => {
      const t = (v * PI) / 180,
        c = cos(t),
        s = sin(t),
        a = 0.94 / c,
        b = 2.16 / c;
      const lo = max(a, s === 0 ? -Infinity : -0.52 / abs(s)),
        hi = min(b, s === 0 ? Infinity : 0.52 / abs(s));
      const at = (k: number): Point => [-1.55 + c * k, s * k];
      p.rect(-0.61, -0.52, 1.22, 1.04, wash);
      p.line(at(0), at(3.4), blue);
      p.dot(at(0), white);
      if (hi >= lo) {
        p.line(at(lo), at(hi), gold, 5);
        p.dot(at(lo));
        p.dot(at(hi));
      }
      return (
        '最晚进入 ' +
        f(lo) +
        '，最早离开 ' +
        f(hi) +
        '。' +
        (hi < lo ? '区间无重叠，射线错过盒子。' : '盒内路径长 ' + f(hi - lo) + '。')
      );
    },
    1,
  ),
  'volume-march': demo(
    '采样段数 N',
    1,
    24,
    6,
    '把长度 1.5 的均匀介质分成 N 段。每段先按剩余透射率累积颜色，再更新透射率。把 N 加倍时，每段的光程减半，单段吸收也随之减小。这样总不透明度才不会因采样次数改变。',
    (p, n) => {
      const alpha = opacity(1.5 / n);
      let tr = 1;
      for (let i = 0; i < n; i++) {
        const x = -1.6 + (3.2 * i) / n;
        p.rect(x, -0.65, 3.2 / n - 0.015, 1.3 * tr, wash);
        p.rect(x, -0.65 + 1.3 * tr * (1 - alpha), 3.2 / n - 0.015, 1.3 * tr * alpha, gold);
        tr *= 1 - alpha;
      }
      return (
        '橙色为每段吸收量。单段吸收 ' +
        f(alpha * 100, 1) +
        '%，最终透过 ' +
        f(tr * 100, 1) +
        '%，总不透明度 ' +
        f(1 - tr, 3) +
        '。'
      );
    },
    1,
  ),
  'voxel-height': demo(
    '地形基准高度',
    0,
    5,
    3,
    '先看地形的一排柱子。高度为 4.2 的一列里，格心 3.5 在地表以下，4.5 已在外面。图中用缩小的噪声起伏展示取样规则。慢慢抬高基准，可以看到各列在不同时间增加一格。',
    (p, v) => voxel(p, -1, v),
    0.1,
  ),
  'voxel-caves': demo(
    '洞穴阈值',
    0,
    1,
    0.46,
    '在高度图生成的实体里，再读取格心处的三维噪声。阈值 0.46 会挖掉读数小于或等于 0.46 的格子。观察同一竖列中怎样同时出现地面、空洞和顶板。这个切片固定了第三个坐标。',
    (p, v) => voxel(p, v, 3),
  ),

  lighting: demo(
    '光线与法线夹角（度）',
    -100,
    100,
    45,
    '观察方向与法线重合时，光源偏离 60°，漫反射剩 cos(60°) = 0.5。半程向量只偏了 30°，但点积还要取 48 次方，所以高光很快就消失了。拖到正上方，看两项怎样同时达到峰值。',
    (p, v) => {
      const t = (v * PI) / 180,
        a: Point = [-0.85, -0.4],
        d = max(0, cos(t)),
        s = cos(t / 2) ** 48;
      p.line([-1.8, -0.4], [0.2, -0.4]);
      p.arrow(a, [-0.85, 0.75], blue);
      p.arrow(a, [-0.85 + sin(t), cos(t) - 0.4], gold);
      for (const [i, h] of [d, s].entries()) {
        const x = 0.59 + 0.65 * i;
        p.rect(x, -0.5, 0.31, 1.18, ink);
        p.rect(x, -0.5, 0.31, h * 1.18, i ? gold : mint);
        p.text(x + 0.15, -0.72, i ? 'spec' : 'diff');
      }
      return '蓝色为法线，橙色为光源方向。漫反射 ' + f(d, 3) + '，高光 ' + f(s, 3) + '。';
    },
    1,
  ),
  shadows: demo(
    '遮挡物高度',
    0,
    0.8,
    0.37,
    '从表面朝光源追踪。射线穿过物体时直接光被挡住，擦过物体时可用 12 × d / t 估算可见度。图中只看最近经过的一个样本，完整代码还会在沿途取最小值。',
    (p, v) => {
      const d = v - 0.3;
      p.arrow([-1.6, -0.2], [1.65, -0.2], gold);
      p.circle([0, v - 0.2], 0.3, blue, ink);
      p.line([0, -0.2], [0, v - 0.5], mint, 4);
      p.dot([0, -0.2]);
      return (
        't = 1.60，d = ' +
        f(d) +
        '，样本可见度 ' +
        f(clamp((12 * d) / 1.6)) +
        '。' +
        (d <= 0 ? '射线触碰遮挡物。' : '绿色线段为净空。')
      );
    },
  ),
  occlusion: demo(
    '上方遮挡物间距',
    0.12,
    1.42,
    0.88,
    '在平面上方 h 处采样，没有其他物体时读到的距离就是 h。若上方又有一块板，距离会提前变小。橙色段表示缺少的距离，越多采样点受到影响，缝隙里应保留的环境光越少。',
    (p, gap) => {
      p.line([-1.7, -0.75], [1.7, -0.75], mint, 5);
      p.rect(-1.7, gap - 0.75, 3.4, 0.09, blue);
      let sum = 0;
      for (let i = 1; i <= 5; i++) {
        const x = i * 0.55 - 1.65,
          h = 0.16 * i,
          d = min(h, max(0, gap - h));
        p.line([x, -0.75], [x, d - 0.75], mint, 4);
        p.line([x, d - 0.75], [x, h - 0.75], gold, 4);
        p.dot([x, h - 0.75], white);
        sum += (h - d) * 0.65 ** (i - 1);
      }
      return '五点示意，每次权重乘 0.65。加权距离缺口合计 ' + f(sum, 3) + '，数值越大，遮蔽越强。';
    },
  ),
  reflection: demo(
    '视线偏离法线的角度',
    0,
    89,
    65,
    '镜面两侧的入射角和反射角相等。以 F₀ = 0.04 为例，垂直观察时只给环境色 4% 权重，接近掠射时权重迅速上升。沿着橙色反射方向采样环境，就能看到这种变化。',
    (p, v) => {
      const a = (v * PI) / 180,
        b: Point = [0, -0.46],
        w = 0.04 + 0.96 * (1 - cos(a)) ** 5;
      p.line([-1.7, -0.46], [1.7, -0.46], white);
      p.arrow(b, [0, 0.84], blue);
      p.arrow([-1.25 * sin(a), 1.25 * cos(a) - 0.46], b);
      p.arrow(b, [1.25 * sin(a), 1.25 * cos(a) - 0.46], gold);
      p.rect(-1.5, -0.8, 3, 0.1, quiet);
      p.rect(-1.5, -0.8, w * 3, 0.1, gold);
      return '反射角 ' + v + '°，环境反射占 ' + f(w * 100, 1) + '%，原有表面颜色占 ' + f(100 - 100 * w, 1) + '%。';
    },
    1,
  ),
};
