import { createProject, passOf } from './model.js';
export const courses = [
  [
    '流光按钮',
    'coordinates color rounded-box glow',
    '将原点移至按钮中心，保留宽高比。|用圆角矩形的有符号距离隔离边缘。|用时间平移高光，调窄亮带并检查四个圆角。',
    `
 let q=abs(p)-vec2f(0.29,0.07);
 let d=length(max(q,vec2f(0.0)))+min(max(q.x,q.y),0.0)-0.06;
 let beam=exp(-80.0*pow(abs(p.x+0.6-fract(t*0.4)*1.2),2.0));
 let tint=mix(vec3f(0.02,0.55,0.95),vec3f(1.0),beam);
 return vec4f(tint*(exp(-70.0*abs(d))+0.15*step(d,0.0)+beam*exp(-25.0*abs(d))),1.0);`,
  ],
  [
    '科技感扫描',
    'circle transforms animation',
    '先固定外圈半径。|用 atan2 把方向转换成角度，将角度折回一圈。|让时间推动角度，检查扫描线穿过负横轴时是否平滑。',
    `
 let r=length(p);
 let a=fract((atan2(p.y,p.x)-t)*0.159155);
 let grid=exp(-22.0*abs(fract(r*10.0)-0.5));
 let radar=(0.25*grid+pow(a,9.0))*step(r,0.45);
 return vec4f(vec3f(0.05,1.0,0.78)*radar,1.0);`,
  ],
  [
    '动态水波纹',
    'mouse-position animation textures',
    '用鼠标作为圆心，计算到每个像素的距离。|让正弦相位随距离增加，随时间减小。|沿径向偏移纹理坐标，在圆心附近限制分母。',
    `
 let ray=(fragCoord-iMouse.xy)/iResolution.y;
 let r=length(ray);
 let wave=sin(r*65.0-t*6.0)*0.022*exp(-4.0*r);
 return channel0(uv+ray/max(r,0.001)*wave);`,
  ],
  [
    '火焰与烟雾',
    'noise noise-fbm color',
    '用噪声纹理构造连续扰动。|叠加四层倍频噪声，保持总振幅有限。|将高度从密度中扣除，在边界混入灰色烟雾。',
    `
 var x=p*1.4-vec2f(0.0,t*0.32);
 var n=0.0;
 for(var i=0;i<4;i++){n+=channel0(x*0.12).r*exp2(-f32(i));x*=2.07;}
 let f=n*0.65-uv.y-abs(p.x)*1.6;
 let smoke=vec3f(0.22)*smoothstep(-0.25,0.25,f);
 return vec4f(smoke+vec3f(1.5,0.43,0.04)*smoothstep(0.0,0.42,f),1.0);`,
  ],
  [
    '玻璃折射',
    'sphere-distance normals textures',
    '从正交视角求球面高度。|把高度和二维位置拼成单位法线。|用折射方向偏移采样，比较不同折射率下的边缘。',
    `
 let q=p*3.0;
 let n=normalize(vec3f(q,sqrt(max(0.001,1.0-dot(q,q)))));
 let ray=refract(vec3f(0.0,0.0,-1.0),n,0.7);
 let lens=channel0(uv+ray.xy*0.15)+vec4f(vec3f(0.2*pow(1.0-n.z,2.0)),0.0);
 return mix(channel0(uv),lens,1.0-smoothstep(0.98,1.0,length(q)));`,
  ],
  [
    '粒子星空',
    'patterns noise animation',
    '把空间切成网格。|为每个格子生成可重复的星点位置。|叠加三层不同速度和亮度的星点，观察视差。',
    `
 var c=vec3f(0.01,0.02,0.055);
 for(var i=1;i<4;i++){
   let k=f32(i);
   let q=p*12.0*k+vec2f(t*k*k*0.21,0.0);
   let h=fract(sin(dot(floor(q),vec2f(78.1,17.3)))*1357.0);
   let d=length(fract(q)-vec2f(0.2+0.6*h,0.3+0.4*fract(h*18.0)));
   c+=vec3f(0.75,0.88,1.0)*exp(-d*29.0/k)/k;
 }
 return vec4f(c,1.0);`,
  ],
  [
    '流体染料平流',
    'workflow-passes feedback mouse-drag',
    'Buffer A 读取自身的上一帧。|按旋转速度场逆向追踪染料，加入衰减。|在鼠标处注入颜色，通过 Image 合成检查轨迹。',
    `
 let ink=channel0(uv).rgb;
 return vec4f(ink/(ink+vec3f(0.4)),1.0);`,
  ],
  [
    '三维行星',
    'march normals atmosphere',
    '沿射线按球体距离前进，限制最大步数。|由球心到命中点的方向得到法线。|加入方向光和掠射角大气层，测试背光边缘。',
    `
 let ray=normalize(vec3f(p,-1.0));
 var x=vec3f(0.0,0.0,3.0);
 for(var i=0;i<64;i++){
   let d=length(x)-1.0;
   if(d<0.001){break;}
   x+=ray*d;
   if(length(x)>8.0){return vec4f(0.01,0.01,0.04,1.0);}
 }
 let n=normalize(x);
 let rim=pow(max(0.0,1.0+dot(ray,n)),3.0);
 let light=normalize(vec3f(sin(t),0.6,cos(t)));
 return vec4f(vec3f(0.05,0.35,0.76)*(0.1+max(dot(n,light),0.0))+rim*vec3f(0.3,0.8,1.0),1.0);`,
  ],
  [
    'HYA 循环素材',
    'param-annotations workflow-profile workflow-loop workflow-hya',
    '将半径暴露为滑块，并查看 Pass 耗时。|令脉冲每两秒重复，检查首尾连续性。|导出时设置两秒循环并开启热图，确认透明边界。',
    `
 let r=iParams[0].x+0.04*sin(t*3.14159265);
 let a=exp(-45.0*abs(length(p)-r));
 return vec4f(0.13,0.88,1.0,a);`,
  ],
] as const;
const head =
  'fn mainImage(fragCoord:vec2f)->vec4f {\n let uv=fragCoord/iResolution.xy;\n let p=(fragCoord-0.5*iResolution.xy)/iResolution.y;\n let t=iTime;\n';
export function courseProject(i: number) {
  const [title, , , code] = courses[i]!,
    doc = createProject(title),
    image = passOf(doc, 'image');
  image.code = (i === 8 ? '// @slider Radius 0.05 0.4 0.24\n' : '') + head + code + '\n}';
  if ([2, 3, 4].includes(i)) image.channels[0] = { kind: 'builtin', texture: i === 3 ? 'noise-medium' : 'future-city' };
  if (i === 6) {
    const a = passOf(doc, 'buffer-a');
    a.enabled = true;
    a.channels[0] = { kind: 'buffer', pass: 'buffer-a' };
    image.channels[0] = { kind: 'buffer', pass: 'buffer-a' };
    a.code =
      head +
      ` let v=vec2f(-p.y,p.x)*0.75;
 let old=channel0(uv-v*iTimeDelta*iResolution.y/iResolution.xy);
 let brush=exp(-2000.0*dot(uv-iMouse.xy/iResolution.xy,uv-iMouse.xy/iResolution.xy));
 return vec4f(old.rgb*0.985+vec3f(0.16,0.6,1.0)*brush,1.0);
}`;
  }
  if (i === 8)
    doc.parameters = [
      { slot: 0, name: 'Radius', kind: 'float', min: 0.05, max: 0.4, value: 0.24, initial: 0.24, step: 0.01 },
    ];
  return doc;
}
