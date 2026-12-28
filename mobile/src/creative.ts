import { createProject, passOf } from './project';
export const designs = ['极光丝带', '脉冲光环', '流动棋盘'] as const;
export const palettes = [
  ['#1D1642', '#52F6D0'],
  ['#360E25', '#FFAC69'],
  ['#041C32', '#6DAAFF'],
  ['#141126', '#F897EB'],
] as const;
export function design(index: number) {
  const project = createProject(designs[index]!);
  const shader = passOf(project, 'image');
  const expressions = [
    'exp(-4.0*abs(p.y+0.36*sin(4.0*p.x+t)+0.12*cos(7.0*p.x-t*1.4)))',
    'pow(0.5+0.5*cos(14.0*length(p)-t*3.0),6.0)',
    'smoothstep(-0.45,0.45,sin(9.*p.x+t+sin(5.*p.y))*cos(9.*p.y-t))',
  ];
  shader.code = `fn mainImage(fragCoord:vec2f)->vec4f {
 let uv=fragCoord/iResolution.xy;
 let t=iTime*iParams[0].x;
 let center=select(vec2f(.5),iMouse.xy/iResolution.xy,iMouse.z>0.);
 let p=(uv-center)*vec2f(iResolution.x/iResolution.y,1.)*iParams[1].x;
 let light=${expressions[index]};
 let base=mix(iParams[2].rgb,iParams[3].rgb,light);
 let photo=channel0(uv).rgb;
 return vec4f(mix(base,base*(.3+photo),iParams[4].x),1.);
}`;
  project.parameters = [
    { slot: 0, kind: 'float', name: '速度', min: 0, max: 4, step: 0.05, value: 1, initial: 1 },
    { slot: 1, kind: 'float', name: '密度', min: 0.25, max: 4, step: 0.05, value: 1, initial: 1 },
    { slot: 2, kind: 'color', name: '底色', value: palettes[index]![0], initial: palettes[index]![0] },
    { slot: 3, kind: 'color', name: '高光', value: palettes[index]![1], initial: palettes[index]![1] },
    { slot: 4, kind: 'float', name: '贴图混合', min: 0, max: 1, step: 0.01, value: 0, initial: 0 },
  ];
  project.parameterPresets = palettes.map(([base, light], i) => ({
    name: ['薄荷', '日落', '深海', '霓虹'][i]!,
    values: { '0': 1, '1': 1, '2': base, '3': light, '4': 0 },
  }));
  return project;
}
export function daily<T extends { id: string }>(
  list: readonly T[],
  scores: Record<string, { attempts?: number; passed: boolean }>,
  date: Date,
) {
  const missed = list.filter((c) => !scores[c.id]?.passed && scores[c.id]?.attempts);
  const todo = list.filter((c) => !scores[c.id]?.passed);
  const pool = missed.length ? missed : todo.length ? todo : list;
  return pool[Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000) % pool.length];
}
