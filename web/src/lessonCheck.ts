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
  const logic = canonical(passOf(target, ex.pass).code) === canonical(passOf(current, ex.pass).code);
  const r = new ShaderRuntime(document.createElement('canvas'), 'manual');
  const frames = async (doc: ShaderProject) => {
    if (cancel()) throw Error('已取消');
    if (doc.passes.some((v) => v.enabled && v.channels.some((c) => c.kind === 'camera')))
      throw Error('自测不使用摄像头');
    doc.sound.enabled = false;
    doc.preview.mode = 'canvas';
    r.commit(await r.prepare(doc));
    const result: Uint8Array[] = [];
    for (const n of [0, 17, 43]) {
      if (!(await r.seek(n / 30, 30, cancel))) throw Error('已取消');
      const pixels = await r.readImage(ex.pass);
      result.push(new Uint8Array(pixels.pixels));
    }
    return result;
  };
  try {
    await r.initialize();
    r.setVisible(false);
    r.setExportSize({ width: 160, height: 90 });
    r.input.sim = true;
    r.input.mouse = [0.65, 0.4, 0.3, 0.5];
    r.input.spin = [0.2, 0.5, 0.1];
    const actual = await frames(current);
    progress('① 编译通过 · ② ' + (logic ? '目标逻辑一致' : '检测到不同实现') + ' · ③ 正在检查三帧…');
    const expected = await frames(target),
      base = await frames(original);
    const error = errorRatio(actual, expected),
      distance = errorRatio(base, expected);
    const visible = distance > 0.001,
      match = error <= Math.min(2, distance * 0.2);
    return {
      ok: match && (visible || logic),
      message:
        '① 编译通过 · ② ' +
        (logic ? '目标逻辑一致' : '不同实现') +
        ' · ③ ' +
        (!visible ? '默认输入下目标与起点无明显差异，画面无法判定' : match ? '三帧与目标匹配' : '画面偏离目标') +
        ' · MAE ' +
        error.toFixed(3) +
        '/255',
    };
  } finally {
    await r.dispose();
  }
}
