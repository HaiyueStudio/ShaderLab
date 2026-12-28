import { createProject, passOf } from './project';
const extra = [
  ['海岸水纹', 'pow(.5+.5*cos(32.*length(p+vec2f(.07*sin(11.*p.y+t),.07*cos(8.*p.x+t)))-3.*t),4.)'],
  ['暮色云层', 'smoothstep(-.25,.35,sin(5.*p.y+sin(7.*p.x+t))+0.32*cos(16.*p.x-8.*p.y-t)-p.y)'],
  [
    '焰心',
    '1.-smoothstep(.1,.46,length(vec2f(p.x+.046*sin(20.*p.y-6.*t),p.y*.58+.12))+.16*p.y+.06*sin(37.*p.x+sin(14.*p.y-8.*t)))',
  ],
  ['雷达扫描', 'clamp(exp(-10.*fract(angle*.15915-t*.2))+.5*pow(.5+.5*cos(70.*r),12.),0.,1.)'],
  [
    '蜂巢护盾',
    'pow(1.-smoothstep(.01,.16,abs(max(abs(cell.x),dot(abs(cell),vec2f(.5,.866)))-.4)),2.)*(.65+.35*cos(20.*r-2.*t))',
  ],
  ['数据雨', 'step(.68,rnd)*fract(p.y*2.+t*.6+sin(floor(p.x*16.)))'],
  ['电光束', 'exp(-55.*abs(p.y-.1*sin(10.*p.x+t)*cos(23.*p.x-t)))'],
  ['霓虹边框', 'exp(-54.*abs(max(abs(p.x),abs(p.y))-.36))*(.72+.28*sin(5.*angle+t))'],
  ['飘雪', '(1.-smoothstep(.04,.16,length(cell)))*(.3+.7*rnd)'],
  ['星芒', 'clamp(.003/(abs(cell.x*cell.y)+.003)*(.5+.5*cos(t*3.+rnd*18.)),0.,1.)'],
  ['烟花绽放', 'exp(-26.*abs(r-.45*fract(t*.45+.45)))*pow(.5+.5*cos(34.*angle+r*21.),4.)'],
  ['双色网点', '1.-smoothstep(.08+.2*luma,.14+.2*luma,length(cell))'],
  ['底片颗粒', 'clamp(luma+.33*(rnd-.5)+.2*sin(p.x*13.+t),0.,1.)'],
  ['像素转场', 'smoothstep(-.12,.12,floor(p.x*12.)/12.+.24*rnd+.5*sin(t))'],
  ['溶解转场', 'smoothstep(.37,.61,rnd+.47*sin(t))'],
  ['扇形擦除', 'smoothstep(-.1,.1,sin(angle-t)+.6*r)'],
  ['指尖涟漪', '(.5+.5*cos(65.*r-7.*t))*exp(-3.*r)'],
  ['引力漩涡', 'pow(.5+.5*cos(6.*angle+13.*log(r+.03)-3.*t),3.)'],
  ['节拍隧道', 'pow(.5+.5*cos(8.*log(r+.02)+t*3.+iAudioBands.x*5.),4.)'],
  ['姿态光栅', '.5+.5*sin((p.x+sin(iOrientation.x+t*.2)*p.y)*40.+iGyro.y)'],
  ['双指晶体', 'pow(abs(cos(angle*4.+iGesture.y+t))*abs(cos(r*15.*max(1.,iGesture.x))),2.)'],
] as const;
export const designs = ['极光丝带', '脉冲光环', '流动棋盘', ...extra.map(([name]) => name)] as const;
export const palettes = [
  ['#1D1642', '#52F6D0'],
  ['#360E25', '#FFAC69'],
  ['#041C32', '#6DAAFF'],
  ['#141126', '#F897EB'],
] as const;
export function design(index: number) {
  if (!Number.isInteger(index) || index < 0 || index >= designs.length) throw Error('未知模板');
  const project = createProject(designs[index]!);
  const shader = passOf(project, 'image');
  const expressions = [
    'exp(-4.0*abs(p.y+0.36*sin(4.0*p.x+t)+0.12*cos(7.0*p.x-t*1.4)))',
    'pow(0.5+0.5*cos(14.0*length(p)-t*3.0),6.0)',
    'smoothstep(-0.45,0.45,sin(9.*p.x+t+sin(5.*p.y))*cos(9.*p.y-t))',
    ...extra.map(([, code]) => code),
  ];
  shader.code = `fn mainImage(fragCoord:vec2f)->vec4f {
 let uv=fragCoord/iResolution.xy;
 let t=iTime*iParams[0].x;
 let center=select(vec2f(.5),iMouse.xy/iResolution.xy,iMouse.z>0.);
 let p=(uv-center)*vec2f(iResolution.x/iResolution.y,1.)*iParams[1].x;
 let r=length(p);
 let angle=atan2(p.y,p.x+0.00001);
 let grid=p*16.+vec2f(0.,t*1.6);
 let cell=fract(grid)-.5;
 let rnd=fract(sin(dot(floor(grid),vec2f(12.9898,78.233)))*43758.54);
 let luma=dot(channel0(uv).rgb,vec3f(.299,.587,.114));
 let light=${expressions[index]};
 let base=mix(iParams[2].rgb,iParams[3].rgb,light);
 let photo=channel0(uv).rgb;
 return vec4f(mix(base,base*(.3+photo),iParams[4].x),1.);
}`;
  project.parameters = [
    { slot: 0, kind: 'float', name: '速度', min: 0, max: 4, step: 0.05, value: 1, initial: 1 },
    { slot: 1, kind: 'float', name: '密度', min: 0.25, max: 4, step: 0.05, value: 1, initial: 1 },
    {
      slot: 2,
      kind: 'color',
      name: '底色',
      value: palettes[index % palettes.length]![0],
      initial: palettes[index % palettes.length]![0],
    },
    {
      slot: 3,
      kind: 'color',
      name: '高光',
      value: palettes[index % palettes.length]![1],
      initial: palettes[index % palettes.length]![1],
    },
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
