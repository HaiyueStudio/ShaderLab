import { ShaderRuntime } from './runtime.js';
import { tutorialProject } from './tutorialLabs.js';
import { lessonExperiment } from './tutorialExperiments.js';
import { passOf, type ShaderProject } from './model.js';
import { analyze } from './authoring.js';
import { mask } from './assist.js';

export function canonical(doc: string) {
  const index = analyze(doc);
  return mask(doc)
    .replace(/\b[a-zA-Z_]\w*\b/g, (s, pos) => {
      const d = index.resolve(s, pos);
      return d && d.block !== index.root ? '$' + index.defs.indexOf(d) : s;
    })
    .replace(/\s+/g, '');
}
export function errorRatio(candidate: Uint8Array[], target: Uint8Array[]) {
  let total = 0,
    bytes = 0;
  for (const [i, a] of candidate.entries()) {
    const b = target[i]!;
    if (!b || a.length !== b.length) throw Error('图像大小不匹配');
    for (let j = 0; j < a.length; j++) total += Math.abs(a[j]! - b[j]!);
    bytes += a.length;
  }
  return total / bytes;
}
export async function assessLesson(
  id: string,
  current: ShaderProject,
  cancel: () => boolean,
  progress: (message: string) => void,
) {
  const ex = lessonExperiment(id),
    original = tutorialProject(id),
    target = ex.apply(original, ex.rule.target).project;
  return compareProjects(current, target, ex.pass, cancel, progress, original);
}
export const cases = [
  { width: 160, height: 90, n: 0, mouse: [0.65, 0.4, 0.3, 0.5], gyro: [0.2, 0.5, 0.1] },
  { width: 96, height: 144, n: 17, mouse: [0.1, 0.8, -0.7, -0.1], gyro: [-0.6, 0.2, 0.25] },
  { width: 128, height: 128, n: 43, mouse: [0.85, 0.65, 0.15, 0.4], gyro: [0.1, -0.15, 0.6] },
  { width: 192, height: 80, n: 67, mouse: [0.3, 0.25, -0.8, -0.6], gyro: [0, 0, 0] },
] as const;
export function heatmap(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) throw Error('画面尺寸不同');
  const out = new Uint8ClampedArray(a.length);
  for (let i = 0; i < a.length; i += 4) {
    let d = 0;
    for (let j = 0; j < 4; j++) d = Math.max(d, Math.abs(a[i + j]! - b[i + j]!));
    out[i] = 4 * d;
    out[i + 1] = Math.max(0, 2 * d - 50);
    out[i + 2] = Math.min(42, d);
    out[i + 3] = 255;
  }
  return out;
}
export function displayGrade(host: HTMLElement, result: Awaited<ReturnType<typeof compareProjects>>) {
  host.replaceChildren();
  const { worst, expected, actual } = result;
  const label = document.createElement('p');
  label.textContent =
    '偏差最大 · ' +
    worst.width +
    '×' +
    worst.height +
    ' · ' +
    (worst.n / 30).toFixed(2) +
    ' s · 鼠标 ' +
    worst.mouse.slice(0, 2).join(', ') +
    ' · 目标 / 当前 / 差异 ×4';
  host.append(label);
  for (const [i, data] of [expected, actual, heatmap(actual, expected)].entries()) {
    const canvas = document.createElement('canvas');
    canvas.width = worst.width;
    canvas.height = worst.height;
    canvas.style.cssText =
      'display:inline-block;width:31%;vertical-align:top;margin-right:1%;image-rendering:pixelated';
    canvas.ariaLabel = ['目标', '当前', '差异 ×4'][i]!;
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), worst.width, worst.height), 0, 0);
    host.append(canvas);
  }
  const hint = document.createElement('p');
  hint.textContent = result.ok ? '已通过全部场景。' : result.hint;
  host.append(hint);
}
export async function compareProjects(
  current: ShaderProject,
  target: ShaderProject,
  pass: import('./model.js').PassId,
  cancel: () => boolean,
  progress: (message: string) => void,
  original?: ShaderProject,
) {
  const logic = canonical(passOf(target, pass).code) === canonical(passOf(current, pass).code);
  const r = new ShaderRuntime(document.createElement('canvas'), 'manual');
  const frames = async (project: ShaderProject) => {
    const doc = structuredClone(project);
    if (cancel()) throw Error('已取消');
    if (doc.passes.some((v) => v.enabled && v.channels.some((c) => c.kind === 'camera' || c.kind === 'video')))
      throw Error('自测不使用摄像头或视频');
    doc.sound.enabled = false;
    doc.preview.mode = 'canvas';
    r.setExportSize(cases[0]);
    r.commit(await r.prepare(doc));
    const result: Uint8Array[] = [];
    for (const entry of cases) {
      r.setExportSize(entry);
      r.input.sim = true;
      r.input.mouse = [...entry.mouse];
      r.input.spin = [...entry.gyro];
      if (cancel() || !(await r.seek(entry.n / 30, 30, cancel))) throw Error('已取消');
      const pixels = await r.readImage(pass);
      result.push(new Uint8Array(pixels.pixels));
    }
    return result;
  };
  try {
    await r.initialize();
    r.setVisible(false);
    const actual = await frames(current);
    progress('编译通过 · 正在比较 4 组分辨率、时间和输入…');
    const expected = await frames(target),
      base = original ? await frames(original) : undefined;
    const error = errorRatio(actual, expected),
      distance = base ? errorRatio(base, expected) : Infinity;
    const errors = actual.map((x, i) => errorRatio([x], [expected[i]!]));
    const peak = errors.indexOf(Math.max(...errors)),
      worst = cases[peak]!;
    const visible = distance > 0.001;
    const ok = error <= Math.min(2, distance * 0.2) && errors[peak]! <= 3 && (visible || logic);
    const code = passOf(target, pass).code;
    const hint =
      errors[0]! < 0.1 && peak !== 0
        ? '首帧接近，但其他输入不匹配。检查宽高比、iTime、鼠标按下和反馈衰减。'
        : /fwidth|smoothstep/.test(code)
          ? '检查边缘像素，确认导数对应的距离变量、平滑区间与阈值顺序。'
          : /channel[0-3]/.test(code)
            ? '检查纹理通道和 UV 方向，反馈需要读取前一帧。'
            : /mix\(/.test(code)
              ? '检查 mix 的两个端点及权重分量，观察亮暗区域是否反向。'
              : '对照目标中的亮区，检查坐标原点、距离和颜色分量。';
    return {
      ok,
      worst,
      actual: actual[peak]!,
      expected: expected[peak]!,
      hint,
      errors,
      message:
        '① 编译通过 · ② ' +
        (logic ? '目标逻辑一致' : '不同实现') +
        ' · ③ ' +
        (!visible ? '起点和目标画面接近，已核对逻辑' : ok ? '四组画面与目标匹配' : '画面偏离目标') +
        ' · MAE ' +
        error.toFixed(3) +
        '/255',
    };
  } finally {
    await r.dispose();
  }
}
