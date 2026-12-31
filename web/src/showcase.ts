import { plasmaVolume } from './plasma.js';
import type { PreviewMesh } from './model.js';
import type { SpatialMode } from './spatialShader.js';

// Each demonstration is self contained in the published project.
const optics = `
fn studioRay(d:vec3f)->vec3f{
 let sky=mix(vec3f(.012,.016,.036),vec3f(.44,.67,.96),smoothstep(-.48,.85,d.y));
 let strip=smoothstep(.91,.98,cos(d.x*8.+d.z*3.))*smoothstep(.2,.6,d.y);
 let sun=pow(max(dot(d,normalize(vec3f(-.7,.35,.42))),0.),45.);
 return sky+vec3f(.82,.96,1.)*strip+vec3f(1.,.48,.18)*sun*4.;
}
`;
const noise = `
fn field(p:vec3f)->f32{
 var a=p;var f=0.;var k=.56;
 for(var j=0;j<5;j++){
  f+=k*dot(sin(a),cos(a.yzx))*.55;
  a=a.yzx*1.91+vec3f(1.4,-.6,.3)+sin(a.zxy);k*=.53;
 }
 return f;
}
`;
const vertex = (body: string) => `fn mainVertex(position:vec3f,normal:vec3f,uv:vec2f)->vec3f{
 let t=iTime*iParams[0].x;
 ${body}
}`;
const skin = (body: string, functions = '') => `// @shaderlab surface
${functions}
fn mainImage(fragCoord:vec2f)->vec4f{
 let p=iPosition;
 let n=iWorldNormal;
 let t=iTime*iParams[0].x;
 let v=iViewDirection;
 let rim=pow(1.-clamp(dot(-v,n),0.,1.),3.);
 let touch=distance(iHitPosition,p);
 var c=vec3f(.02,.035,.075);
 ${body}
 return vec4f(c*iParams[1].x,1.);
}`;
const fog = (body: string) => `// @shaderlab volume
${noise}
fn mainImage(fragCoord:vec2f)->vec4f{
 let t=iTime*iParams[0].x;
 let stepSize=(iVolumeRange.y-iVolumeRange.x)/f32(iSteps);
 var transmittance=1.;
 var glow=vec3f(0.);
 for(var j=0;j<iSteps;j++){
  let p=iCameraPosition+iViewDirection*(iVolumeRange.x+(f32(j)+.5)*stepSize);
  ${body}
  let a=1.-exp(-density*stepSize);
  glow+=transmittance*a*tint;
  transmittance*=1.-a;
  if(transmittance<.01){break;}
 }
 let rim=pow(1.-abs(dot(iNormal,iViewDirection)),3.);
 return vec4f((glow+vec3f(.18,.45,.92)*rim)*iParams[1].x,1.);
}`;
export const trailBuffer = `// Buffer A 保存 UV 空间笔迹，红通道为热度，绿通道为笔迹年龄。
fn mainImage(p:vec2f)->vec4f{
 let uv=p/iResolution.xy;
 let old=channel0(uv).rg;
 let d=abs(uv-iMouse.xy/iResolution.xy);
 let brush=exp(-2400.*dot(d,d))*select(0.,1.,iMouse.z>0.);
 let fade=exp(-max(iTimeDelta,.001)*.78);
 return vec4f(max(old.x*fade,brush),select(old.y+.015,0.,brush>.15),0.,1.);
}`;
export const showcase: [string, string, PreviewMesh, SpatialMode, string, string][] = [
  [
    'plasma-pro',
    '等离子闪电球 Pro',
    'sphere',
    'volume',
    '旋转玻璃球观察弧光，点击球面触发局部放电和外层电流。',
    plasmaVolume.replace('fn mainImage(', 'fn coreImage(') +
      optics +
      `
fn mainImage(p:vec2f)->vec4f{
 let inner=coreImage(p);
 let edge=pow(1.-abs(dot(iViewDirection,iNormal)),3.);
 let d=distance(iHitPosition,iPosition);
 let ring=iHover*exp(-3.*d)*pow(.5+.5*cos(42.*d-iTime*10.),8.);
 let glass=studioRay(reflect(iViewDirection,iNormal));
 return vec4f(inner.rgb*(1.-edge*.3)+glass*(.1+.65*edge)+vec3f(.2,.92,1.8)*ring,1.);
}`,
  ],
  [
    'singularity',
    '黑洞引力透镜',
    'sphere',
    'volume',
    '在吸积盘附近弯曲视线并观察光子环。',
    `// @shaderlab volume
fn mainImage(pixel:vec2f)->vec4f{
 var ray=iViewDirection;
 var q=iCameraPosition+ray*iVolumeRange.x;
 let t=iTime*iParams[0].x;
 var color=vec3f(0.);
 var rmin=1.;
 for(var k=0;k<iSteps;k++){
  let r=length(q);rmin=min(rmin,r);if(r<.16||r>1.02){break;}
  let h=.045;
  ray=normalize(ray-.085*h*q/pow(max(.15,r),3.));
  q+=ray*h;
  let a=atan2(q.z,q.x)-t/max(.1,r);
  let disk=exp(-65.*abs(q.y+.11*q.z))*smoothstep(.18,.36,r)*(1.-smoothstep(.62,1.,r));
  color+=disk*vec3f(1.5,.45,.12)*(.7+.3*sin(48.*r+3.*sin(a*6.)))*(.72+.56*q.x);
 }
 let stars=pow(fract(sin(dot(floor(ray*340.),vec3f(27.11,57.2,13.94)))*14231.),90.);
 color+=vec3f(1.,.65,.3)*exp(-140.*abs(rmin-.205))+select(vec3f(stars*.62),vec3f(0.),rmin<.16);
 return vec4f(color*iParams[1].x,1.);
}`,
  ],
  [
    'prism',
    '水晶能量核心',
    'box',
    'surface',
    '三色折射与多次内部反射。拖动改变棱面光路。',
    skin(
      `
 let f=normalize(n+.09*sin(7.*p.yzx+t));
 c=studioRay(reflect(v,f))*(.15+rim);
 for(var j=0;j<3;j++){
  var ray=refract(v,f,.62+.042*f32(j));
  var q=p;
  for(var i=0;i<4;i++){
   q+=ray*.43;
   c[j]+=studioRay(ray)[j]*.17+exp(-6.*length(q))*(1.+f32(j));
   ray=reflect(ray,normalize(q+.2*sin(q.yzx*4.+t)));
  }
 }
 c+=vec3f(.5,.7,1.)*pow(abs(sin((p.x+p.y+p.z)*5.+t)),35.)*.45;`,
      optics,
    ),
  ],
  [
    'chrome',
    '液态铬金属',
    'sphere',
    'surface',
    'mainVertex 在顶点阶段扰动球面，片元按形变后的法线反射。',
    skin(
      `
 let s=normalize(iLocalPosition);
 let grad=vec3f(-.55*sin(s.y*6.+t)*sin(s.x*5.-t),.66*cos(s.y*6.+t)*cos(s.x*5.-t),.585*cos(s.z*9.+t*2.));
 let smoothN=normalize(s-grad+dot(s,grad)*s);
 let ray=reflect(v,normalize(mix(smoothN,n,.04)+.15*cos(p.zxy*5.+t)));
 c=studioRay(ray)*vec3f(.88,.94,1.)+rim*.22;`,
      optics +
        vertex(`
 let d=.11*sin(position.y*6.+t)*cos(position.x*5.-t)+.065*sin(position.z*9.+t*2.);
 return position+normal*(d+.12*iHover*exp(-7.*distance(position,iHitPosition)));`),
    ),
  ],
  [
    'holoscan',
    '全息扫描',
    'torus',
    'surface',
    '检查模型的世界坐标和可见面，沿高度扫描。',
    skin(`
 let y=(p.y-iBoundsMin.y)/max(.001,iBoundsMax.y-iBoundsMin.y);
 let band=exp(-80.*abs(y-fract(t*.27)));
 let line=.4+.6*pow(.5+.5*cos(p.y*148.),4.);
 c=vec3f(.06,.82,1.)*(line*(.17+rim)+band*2.)+vec3f(.35,.2,.95)*iHover*exp(-6.*touch);
 c+=.15*vec3f(fract(f32(iMaterialID)*.31),iUV1);`),
  ],
  [
    'disintegrate',
    '数字消散',
    'box',
    'surface',
    '用三维噪声裁剪模型并为边缘着色，移动指针局部侵蚀。',
    skin(
      `
 let d=field(p*3.)+.44*sin(t)-iHover*exp(-4.*touch);
 if(d< -.12){discard;}
 c=iVertexColor.rgb*vec3f(.09,.28,.42)*(.5+.5*n.y)+vec3f(2.,.42,.06)*exp(-25.*(d+.12))+rim*vec3f(.2,.48,.65);`,
      noise,
    ),
  ],
  [
    'pulse',
    '交互式能量护盾',
    'sphere',
    'surface',
    '点击产生扩散波，快速移动会强化边缘。',
    skin(`
 let d=select(distance(p,vec3f(0.,0.,1.)),touch,iHover>.5);
 let phase=fract(d*.7-t*.65+.46);
 let wave=pow(1.-phase,8.)*(.4+min(length(iHitVelocity)*.12,1.)+select(0.,1.,iMouse.z>0.));
 let uv=iUV*vec2f(34.,17.);
 let cell=abs(fract(uv+vec2f(.5*floor(uv.y),0.))-.5);
 let seams=smoothstep(.43,.49,max(cell.x,cell.y));
 c=vec3f(.04,.56,1.)*(rim+.22*seams+wave)+vec3f(.64,.22,1.)*wave*seams;`),
  ],
  [
    'magma',
    '熔岩雕塑',
    'torus',
    'volume',
    '背面深度限制体积射线。可将圆环换为封闭的 OBJ 网格。',
    fog(`
 let crack=abs(field(p*4.+vec3f(.1*t,-.23*t,.07*t)));
 let heat=exp(-23.*crack);
 let density=2.+heat*14.;
 let tint=vec3f(.035,.012,.021)+vec3f(3.,.42,.036)*heat+heat*heat*vec3f(.8,.7,.22);`),
  ],
  [
    'resonance',
    '音频生命体',
    'sphere',
    'surface',
    '接入音频频谱后观察表面共振。静音时保留缓慢呼吸。',
    skin(
      `
 let freq=audioFFT(fract(iUV.x));
 c=(.5+.5*cos(vec3f(1.,3.,5.)+length(p)*12.-t))* (.35+.55*rim+freq);
 c+=vec3f(.07,.58,.76)*pow(.5+.5*sin(p.y*54.+t*3.),5.);`,
      vertex(`
 let bands=sin(10.*position.y+t*3.)*cos(position.x*6.+t);
 return position+normal*(.14*bands+.055*cos(t*3.)+.32*iParams[2].x*audioFFT(fract(uv.x)));`),
    ),
  ],
  [
    'nebula',
    '星云容器',
    'box',
    'volume',
    '沿网格进入和退出距离积分发光尘埃。',
    fog(`
 let dust=field(p*2.8+vec3f(t*.15,0.,.2*t));
 let density=pow(max(0.,dust+.21),2.)*3.;
 let tint=mix(vec3f(.25,.04,.85),vec3f(.01,1.25,1.9),smoothstep(-.6,.5,p.y+field(p*3.)))+vec3f(1.8,.81,.23)*pow(max(dust,0.),4.);`),
  ],
  [
    'runes',
    '魔法符文方块',
    'box',
    'surface',
    '法线区分六个面，每一面使用独立的符文参数。',
    skin(`
 let id=dot(n,vec3f(1.,2.,3.));
 let q=iUV-.5;
 let angle=atan2(q.y,q.x)+t*.24*sign(id);
 let r=length(q);
 let rune=abs(r-.27-.058*cos(angle*(4.+abs(id))*2.));
 let lines=min(rune,min(abs(r-.39),abs(r-.14)));
 let gate=smoothstep(.1,.16,abs(sin(angle*12.+id)));
 c=vec3f(.08,.024,.12)+(.65+.35*cos(vec3f(1.,3.,5.)+id))*(1.4*gate*exp(-105.*lines)+.15*exp(-8.*r)+rim);`),
  ],
  [
    'lightpaint',
    '触摸绘光',
    'sphere',
    'surface',
    '长按拖动在 UV 空间留下光迹。Buffer A 保存笔触，旋转后仍附着于表面。',
    skin(`
 let ink=channel0(iUV).rg;
 let line=abs(iUV.y-.5-.12*sin(12.566*iUV.x+t)-.06*cos(25.133*iUV.x-t*.7));
 c+=vec3f(.14,.55,1.)*exp(-line*50.);
 let pattern=.5+.5*cos(18.*p.y+3.*sin(p.x*6.+t));
 c+=vec3f(.016,.064,.12)+vec3f(.08,.38,.73)*(rim+.18*pattern);
 c+=(.55+.45*cos(vec3f(1.,3.,5.)+ink.y*3.))*ink.x*2.+vec3f(.5,.88,1.)*iHover*exp(-36.*touch);`),
  ],
];
