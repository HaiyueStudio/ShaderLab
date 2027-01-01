import { solarStorm } from './stellar.js';
import {showcase,trailBuffer} from './showcase.js';
import { plasmaPaths, plasmaVolume } from './plasma.js';
import { createProject, passOf, type PreviewMesh } from './model.js';
import type { Example } from './examples.js';
import type { SpatialMode } from './spatialShader.js';
function surface(body: string) {
  return `// @shaderlab surface
// 直接使用当前几何体的坐标，切换网格时不需要修改源码。
fn mainImage(fragCoord:vec2f)->vec4f{
 let t=iTime*iParams[0].x;
 let p=iPosition;
 let rim=pow(1.-clamp(dot(iNormal,-iViewDirection),0.,1.),2.2);
 var light=vec3f(0.);
 ${body}
 let cursor=iHover*exp(-15.*distance(iHitPosition,p));
 return vec4f(light*iParams[1].x+(.24+.4*light)*cursor,1.);
}`;
}
function volume(body: string) {
  return `// @shaderlab volume
// 在相机射线与球体或立方体的入口和出口之间累积发光密度。
fn mainImage(fragCoord:vec2f)->vec4f{
 let t=iTime*iParams[0].x;
 let ds=(iVolumeRange.y-iVolumeRange.x)/f32(iSteps);
 var light=vec3f(0.);
 for(var i=0;i<iSteps;i++){
  let q=iCameraPosition+iViewDirection*(iVolumeRange.x+(f32(i)+.5)*ds);
  ${body}
 }
 light*=1.+.72*iHover*exp(-12.*distance(iHitPosition,iPosition));
 return vec4f(light*iParams[1].x,1.);
}`;
}
const templates: [string, string, PreviewMesh, SpatialMode, string, string][] = [
  [
    'plasma',
    '等离子闪电球',
    'sphere',
    'volume',
    '移动光标牵引电弧，按下增强放电。试着调节电弧粗细和色相。',
    plasmaVolume,
  ],
  [
    'crystal',
    '星云水晶球',
    'sphere',
    'volume',
    '沿视线累积密度，模拟水晶里的旋转星云。',
    `let a=q.y*3.+t*.42;
 let v=vec3f(q.x*cos(a)+q.z*sin(a),q.y,q.z*cos(a)-q.x*sin(a));
 let nebula=sin(7.*v+cos(v.yzx*8.-t)+.6*sin(v.zxy*16.));
 let band=exp(-9.*abs(v.y+.18*nebula.x));
 let dust=pow(max(0.,dot(nebula,vec3f(.36))),6.);
 let star=step(.994,fract(3781.2*sin(dot(floor(q*27.),vec3f(2.,17.,39.)))));
 light+=ds*(mix(vec3f(.03,.34,1.),vec3f(.95,.1,.6),.5+.5*nebula.z)*(band*1.4+dust*4.)+star*2.);`,
  ],
  [
    'globe',
    '数字地球',
    'sphere',
    'surface',
    '经纬网格、程序化陆地和经线扫描。',
    `let grid=abs(fract(iUV*vec2f(48.,24.))-.5);
 let line=1.-smoothstep(.008,.038,min(grid.x,grid.y));
 let land=sin(7.*p+sin(p.zxy*13.)+.5*sin(p.yzx*17.));
 let continent=smoothstep(.03,.14,dot(land,vec3f(.33)));
 let pulse=exp(-52.*fract(iUV.x-.12*t));
 let dotMask=1.-smoothstep(.12,.26,length(fract(iUV*vec2f(180.,90.))-.5));
 light=vec3f(.02,.1,.24)+vec3f(.06,.78,1.)*(line*.32+continent*(.26+dotMask*.84)+pulse+rim);`,
  ],
  [
    'shield',
    '蜂巢能量护盾',
    'sphere',
    'surface',
    '蜂巢结构与菲涅耳边缘光。移动指针改变冲击波中心。',
    `let v=iUV*vec2f(38.,19.);
 let size=vec2f(1.,1.732);
 let a=v-size*floor(v/size)-size*.5;
 let b=v-size*floor(v/size+.5);
 let h=abs(select(a,b,dot(a,a)>dot(b,b)));
 let border=smoothstep(.42,.5,max(h.x,dot(h,vec2f(.5,.866))));
 let wave=exp(-20.*abs(distance(iHitPosition,p)-fract(.65*t)*1.75))*iHover;
 light=vec3f(.03,.68,1.)*(.09+border*(.38+rim)+rim+1.3*wave)+vec3f(.9,.58,.21)*wave*border;`,
  ],
  [
    'storm',
    '太阳风暴',
    'sphere',
    'volume',
    '观察光球翻滚的米粒组织、太阳黑子和弧形日珥。可调整噪声对比度与黑子强度。',
    solarStorm,
  ],
  [
    'ice',
    '冰晶立方体',
    'box',
    'volume',
    '在立方体内部追踪冰裂纹与光片。',
    `let crystal=abs(fract(q*2.+sin(q.zxy*5.+t*.12)*.22)-.5);
 let crack=min(abs(crystal.x-crystal.y),abs(crystal.y-crystal.z));
 let vein=exp(-140.*crack);
 light+=ds*vec3f(.24,.71,1.)*(.16+vein*(.55+.45*cos(7.*q.x+t))*3.);`,
  ],
  [
    'infinity',
    '无限空间盒',
    'box',
    'volume',
    '重复空间里的发光隧道。',
    `let d=length(q.xy);
 let z=fract(4.*q.z+.33*t)-.5;
 let ring=exp(-37.*length(vec2f(d-.48-.12*sin(q.z*4.+t),z)));
 let lines=exp(-115.*abs(d-.69))*pow(.5+.5*cos(10.*atan2(q.y,q.x+.00001)+t),14.);
 light+=ds*(vec3f(.27,.19,1.)*ring*26.+vec3f(1.,.16,.33)*lines*3.);`,
  ],
  [
    'scan',
    '全息扫描',
    'box',
    'surface',
    '使用模型坐标绘制扫描面，也适合自定义模型。',
    `let sweep=abs(p.y+.96-1.92*fract(t*.3));
 let stripe=pow(.5+.5*cos(140.*p.y-7.*t),4.);
 let fine=abs(fract(p*7.)-.5);
 let grid=1.-smoothstep(.01,.045,min(fine.x,min(fine.y,fine.z)));
 light=vec3f(.05,.84,1.)*(.1+.23*stripe+grid*.3+rim+1.4*exp(-32.*sweep));`,
  ],
  [
    'ember',
    '灰烬溶解',
    'torus',
    'surface',
    '在三维噪声场内切割曲面，用高亮描绘燃烧边缘。',
    `let f=sin(p*6.+sin(p.zxy*8.)+.35*sin(p.yzx*30.+t));
 let amount=dot(f,vec3f(.34))+.25-.48*sin(t*.83);
 if(amount<0.){discard;}
 light=vec3f(.08,.06,.14)+vec3f(1.,.33,.02)*exp(-9.*amount)*2.+vec3f(.47,.15,.9)*rim;`,
  ],
  [
    'mercury',
    '液态金属',
    'sphere',
    'surface',
    '法线扰动与程序化环境反射，适用于任意模型。',
    `let n=normalize(iNormal+.16*sin(8.*p+cos(p.yzx*5.+t)+t));
 let r=reflect(iViewDirection,n);
 let l=.5+.5*sin(7.*r.y+2.*cos(4.*r.x+t*.4));
 light=mix(vec3f(.046,.028,.1),vec3f(.81,.92,1.),smoothstep(.42,.58,l))*(.52+.44*r.z)+vec3f(.1,.51,.87)*rim+vec3f(1.,.5,.25)*pow(l,10.);`,
  ],
  [
    'portal',
    '时空传送门',
    'torus',
    'surface',
    '沿圆环切线流动的漩涡和脉冲波。',
    `let turn=atan2(p.y,p.x+.00001);
 let bands=.5+.5*cos(iUV.y*31.416+turn*3.-t*3.+sin(14.*turn+t));
 let spark=pow(.5+.5*sin(31.*turn-6.*t+iUV.x*18.85),12.);
 light=mix(vec3f(.14,.02,.41),vec3f(.18,.92,1.),pow(bands,3.))+.61*rim+spark*vec3f(1.,.38,.15);`,
  ],
  [
    'circuit',
    '赛博能量流',
    'box',
    'surface',
    '以模型坐标驱动发光电路与追逐光点。',
    `let coords=abs(fract(p*6.)-.5);
 let trace=1.-smoothstep(.025,.064,min(coords.x,min(coords.y,coords.z)));
 let signal=exp(-7.*fract(dot(p,vec3f(.83,.32,.5))-.56*t));
 light=vec3f(.02,.08,.15)+vec3f(.07,1.,.64)*trace*(.19+1.4*signal)+vec3f(.36,.09,1.)*rim;`,
  ],
];
export function spatialExamples(): Example[] {
  return [...templates,...showcase].map(([id, name, mesh, mode, description, body], index) => {
    const project = createProject(name);
    project.id = 'example-space-' + id;
    project.description = description;
    project.preview = { mode: 'scene', mesh, scale: mode === 'volume' ? 0.75 : 1 };
    passOf(project, 'image').code = body.startsWith('//') ? body : mode === 'volume' ? volume(body) : surface(body);
    project.parameters = [
      { slot: 0, kind: 'float', name: '速度', value: 1, initial: 1, min: 0, max: 3, step: 0.05 },
      { slot: 1, kind: 'float', name: '亮度', value: 1, initial: 1, min: 0.1, max: 2.5, step: 0.05 },
    ];
    if(id==='storm'||id==='singularity'){
      const sun=id==='storm';
      const control=(slot:number,name:string,value:number,min:number,max:number)=>({slot,kind:'float' as const,name,value,initial:value,min,max,step:.01});
      project.parameters.push(
        sun?control(2,'噪声对比度',1.16,.1,2):control(2,'光子环半径',.249,.15,.36),
        sun?control(3,'黑子强度',1,0,1.25):control(3,'吸积盘倾斜',.21,-.32,.55),
      );
    }
    if(id==='resonance')project.parameters.push({slot:2,kind:'float',name:'振幅',value:.3,initial:.3,min:0,max:1,step:.01});
    if(id==='lightpaint'){
      const paths=passOf(project,'buffer-a');paths.enabled=true;paths.code=trailBuffer;
      paths.channels[0]={kind:'buffer',pass:'buffer-a'};passOf(project,'image').channels[0]={kind:'buffer',pass:'buffer-a'};
      project.tabs=['image','buffer-a'];
    }
    if (id === 'plasma'||id==='plasma-pro') {
      const paths = passOf(project, 'buffer-a');
      paths.enabled = true;
      paths.target = { width: 64, height: 14, format: 'rgba16float' };
      paths.code = plasmaPaths;
      project.tabs = ['image', 'buffer-a'];
      passOf(project, 'image').channels[0] = { kind: 'buffer', pass: 'buffer-a' };
      project.parameters.push(
        { slot: 2, kind: 'float', name: '电弧粗细', value: 1, initial: 1, min: 0.35, max: 2.5, step: 0.05 },
        { slot: 3, kind: 'float', name: '电弧色相', value: 0, initial: 0, min: 0, max: 6.28, step: 0.01 },
      );
    }
    return {
      id: 'space-' + id,
      label: String(index + 1).padStart(2, '0'),
      category: (mode === 'volume' ? 'VOLUME' : 'SURFACE') + ' · ' + mesh.toUpperCase(),
      accent: 'neon',
      project,
    };
  });
}

export function spatialLessons() {
  return [
    [
      '01 · 表面坐标与法线',
      '拖动旋转球体，再切换到立方体。红绿通道标记 UV，白色轮廓来自法线与视线的夹角。观察球面接缝，再将 uvColor 换成 iPosition * .5 + .5，对比两种坐标。',
      `// @shaderlab surface
fn mainImage(p:vec2f) -> vec4f {
  let uvColor = vec3f(iUV, .32);
  let rim = 1. - abs(dot(iNormal, iViewDirection));
  return vec4f(uvColor + rim * rim, 1.);
}`,
    ],
    [
      '02 · 射线与悬停',
      '移动鼠标或触摸球体。摄像机射线与最近的三角形相交，得到 iHitPosition。每个片元用三维距离绘制光圈，跨过 UV 接缝也不会断开。把半径 .22 改成 .45，观察光圈变化。',
      `// @shaderlab surface
fn mainImage(p:vec2f) -> vec4f {
  let d = distance(iPosition, iHitPosition);
  let ring = 1. - smoothstep(.0, .035, abs(d - .22));
  let base = vec3f(.04, .15, .27) * (.65 + iNormal.y * .35);
  return vec4f(base + iHover * ring * vec3f(.27, .85, 1.), 1.);
}`,
    ],
    [
      '03 · 体积积分与辉光',
      '沿视线从入射点走到出射点，每一步累加密度与步长的乘积。将 8. 改成 24.，观察发光核心如何收缩。切换到立方体后，iVolumeRange 会改用盒子的交点。',
      `// @shaderlab volume
fn mainImage(p:vec2f) -> vec4f {
  let ds = (iVolumeRange.y - iVolumeRange.x) / f32(iSteps);
  var light = 0.;
  for (var i=0; i<iSteps; i++) {
    let t = iVolumeRange.x + (f32(i)+.5) * ds;
    let pos = iCameraPosition + t * iViewDirection;
    let density = exp(-8. * dot(pos, pos));
    light += density * ds;
  }
  return vec4f(vec3f(.28, 1.4, 2.8) * light, 1.);
}`,
    ],
  ].map(([name, description, code], i) => {
    const project = createProject(name!);
    project.description = description!;
    project.preview = { mode: 'scene', mesh: 'sphere', scale: 0.75 };
    passOf(project, 'image').code = code!.replace('\n', '\n// ' + description + '\n');
    return project;
  });
}
