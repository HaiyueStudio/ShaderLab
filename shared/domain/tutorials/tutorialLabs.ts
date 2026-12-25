import { passOf, type ShaderPass, type ShaderProject, type Channel } from '../model.js';
import { annotatedParameters } from '../automation.js';
import { TUTORIAL_CHAPTERS } from './tutorialContent.js';
import { code, INPUT_CODES, VOXEL_CODES, bufferSources } from './tutorialSources.js';
import { advancedById } from './advanced.js';
const branches: Record<string, string> = {
  animation: 'smooth',
  atmosphere: 'reflection',
  sdf: 'circle',
  smooth: 'boolean',
  transforms: 'rounded-box',
  'keyboard-held': 'mouse-position',
  interaction: 'keyboard-held',
  'volume-sphere': 'march',
  lighting: 'normals',
  warp: 'noise-fbm',
  'voxel-height': 'noise-heightmap',
};

export type LessonPass = Pick<ShaderPass, 'id' | 'code' | 'channels'>;
function lessonPasses(id: string, source: string) {
  const image: LessonPass = { id: 'image', code: source, channels: [] };
  const passes = [image];
  const city: Channel = { kind: 'builtin', texture: 'future-city' };
  if (id === 'textures' || id === 'interaction' || id in INPUT_CODES) image.channels.push(city);
  if (id === 'interaction') image.channels.push({ kind: 'keyboard' }, { kind: 'builtin', texture: 'msdf' });
  if (id === 'keyboard-held' || id === 'keyboard-toggle') image.channels.push({ kind: 'keyboard' });
  if (bufferSources[id]) {
    const buffer: LessonPass = { id: 'buffer-a', code: bufferSources[id]!, channels: [] };
    passes.unshift(buffer);
    if (id === 'feedback' || id === 'keyboard-movement') {
      buffer.channels.push({ kind: 'buffer', pass: 'buffer-a' });
      if (id === 'feedback') buffer.channels.push(city, { kind: 'keyboard' }, { kind: 'builtin', texture: 'msdf' });
      else buffer.channels.push({ kind: 'keyboard' });
    }
    image.channels.push({ kind: 'buffer', pass: 'buffer-a' });
  }
  return passes;
}
export const TUTORIAL_LABS = TUTORIAL_CHAPTERS.map((chapter, index) => {
  const source = code[chapter.id];
  if (!source) throw Error('缺少教程示例 ' + chapter.id);
  const baseId = advancedById.get(chapter.id)?.baseId ?? branches[chapter.id] ?? TUTORIAL_CHAPTERS[index - 1]?.id;
  return { id: chapter.id, title: chapter.title, code: source, baseId, passes: lessonPasses(chapter.id, source) };
});
export function makeTutorialProject(id: string, create: (name: string) => ShaderProject) {
  const lab = TUTORIAL_LABS.find((l) => l.id === id);
  if (!lab) throw Error('教程练习不存在。');
  const project = create('教程 · ' + lab.title);
  if (id in VOXEL_CODES) project.preview.scale = 0.5;
  project.description = '逐章练习：' + lab.title + '。修改参数验证推导，点击保存才加入我的作品。';
  for (const pass of lab.passes) {
    const target = passOf(project, pass.id);
    target.enabled = true;
    target.code = pass.code;
    pass.channels.forEach((c, i) => {
      target.channels[i] = { ...c };
    });
  }
  const advanced = advancedById.get(id);
  if (advanced) {
    const parameters = annotatedParameters([lab.code], []);
    if (parameters.length) project.parameters = parameters;
    if (advanced.keys) parameters[0]!.keys = advanced.keys.map((key) => ({ ...key }));
  }
  return project;
}
