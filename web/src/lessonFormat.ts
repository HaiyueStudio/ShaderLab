export const uv = 'fn mainImage(p:vec2f)->vec4f{let uv=p/iResolution.xy;return vec4f(uv,0.,1.);}';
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
export const defaultSteps: LessonStep[] = [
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
