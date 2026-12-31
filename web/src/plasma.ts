// One row per discharge. Computing knots in Buffer A amortizes noise and
// animation over all pixels of the volume. Row zero is reserved for touch.
export const plasmaPaths = `// 0–32 为主电弧，33–46 和 47–60 是两股次级放电。
// xyz 存三维位置，w 存局部半径。保留半浮点格式以免负坐标被裁掉。
fn random3(x:f32)->vec3f {
 let p=fract(vec3f(x)*vec3f(.1031,.11369,.13787));
 let q=p+dot(p,p.yxz+19.19);
 return fract((q.xxy+q.yzz)*q.zyx)*2.-1.;
}
fn drift(seed:f32,clock:f32)->vec3f {
 let k=seed+floor(clock);
 return mix(random3(k),random3(k+1.),smoothstep(0.,1.,fract(clock)));
}
fn knot(tip:vec3f,s:f32,key:f32,t:f32)->vec3f {
 let x=s*32.;
 let a=drift(key+7.*floor(x/8.),2.7*t);
 let b=drift(key+7.*floor(x/8.)+7.,2.7*t);
 let sweep=mix(a,b,smoothstep(0.,1.,fract(x/8.)));
 let ripple=drift(key+31.*floor(x*.5)+100.,6.*t);
 let spark=drift(key+57.*x+63.,13.*t);
 let offset=(.114*sweep+.040*ripple+.024*spark)*sin(3.14159265*s);
 return tip*s + offset-tip*dot(offset,tip);
}
fn mainImage(coord:vec2f)->vec4f {
 let k=i32(coord.x);
 let j=floor(iResolution.y-coord.y);
 let t=iTime*iParams[0].x;
 let key=379.*j+83.;
 let a=j*2.39996+.28*t+.17*sin(t*1.42+j*9.);
 let z=.76*sin(j*1.83+.47*t)+.12*cos(j*3.+t);
 let xy=vec2f(cos(a),sin(a))*sqrt(1.-z*z);
 let tip=normalize(vec3f(.90,0.,-.435)*xy.x+vec3f(-.137,.949,-.284)*xy.y+vec3f(.413,.315,.854)*z);
 // 放电速率、强度和脉冲相位互相错开。
 let power=.72+.23*sin(j*19.+t*4.)+.17*sin(j*3.+t*11.);
 let flow=fract(t*(.97+.21*cos(j))+j*.312);
 var s=f32(k)/32.;
 var taper=1.;
 var pos=vec3f(0.);
 if(k<=32) {
   pos=knot(tip,s,key,t);
 } else {
   let second=k>=47;
   let root=select(11.,21.,second)/32.;
   let u=f32(k-select(32,46,second))/14.;
   let start=knot(tip,root,key,t);
   let fork=key+select(243.,513.,second);
   let side=drift(fork,t*1.64);
   let end=normalize(tip+.47*side)*select(.80,.99,second);
   let jitter=drift(fork+31.*f32(k),9.*t);
   pos=mix(start,end,u)+(.036*jitter+.056*side)*sin(3.14159*u);
   taper=.53*(1.-.92*u);
   s=mix(root,1.,u);
 }
 let flash=exp(-120.*(s-flow)*(s-flow));
 let local=.85+.21*drift(key+31.*f32(k),5.*t).x+.14*cos(s*25.+t*9.);
 let radius=.0062*power*local*(1.32-.78*s+flash)*taper;
 return vec4f(pos,radius);
}`;

export const plasmaVolume = `// @shaderlab volume
// Buffer A 的每一行记录一条三维电弧。用视线到折线的最近距离绘制比步长还细的弧芯。
fn node(j:i32,k:i32)->vec4f {
 return textureLoad(iChannel0,vec2i(k,j),0);
}
fn closest(q:vec3f,e:vec3f,rd:vec3f)->vec2f {
 let v=e-rd*dot(e,rd);
 let u=clamp(-dot(q,v)/max(dot(v,v),1e-9),0.,1.);
 let d=q+u*e;
 let lateral=d-rd*dot(d,rd);
 return vec2f(dot(lateral,lateral),u);
}
// 电弧截面由接近白炽的细芯、彩色离子层和宽阔的逸散光叠加。
// 像素足迹只平滑细芯，缩小预览时仍能看清分叉。
fn filament(d:f32,w:f32,aa:f32,tint:vec3f)->vec3f {
 let width=sqrt(w*w+aa*aa);
 let v=d/width;
 let core=exp2(-2.4*v*v)*w/width;
 let sheath=exp2(-1.34*d/(w*2.6+.002))*w/(w+.0018);
 let glow=exp2(-d/(.026+3.*w))*w/(w+.004);
 return vec3f(1.45,1.56,1.72)*core+tint*(1.65*sheath+.37*glow);
}
fn palette(x:f32)->vec3f {
 let v=.5+.5*cos(vec3f(.0,4.19,2.09)+x);
 return .027+.973*v*v;
}
// 在球面建立正交基，牵引时连同分叉一起转向命中点。
fn basis(n:vec3f)->mat3x3f{
 let tangent=normalize(cross(select(vec3f(0.,1.,0.),vec3f(0.,0.,1.),abs(n.y)>.9999),n));
 return mat3x3f(tangent,cross(n,tangent),n);
}
fn arcColor(f:f32,t:f32)->vec3f {
 let hue=2.99+fract(.618*f+.24)*3.97+.26*sin(.77*t+f);
 return palette(hue+iParams[3].x);
}
fn arc(j:i32,p:vec3f,rd:vec3f,aa:f32,t:f32,boost:f32)->vec3f {
 let f=f32(j);
 let tint=arcColor(f,t);
 var sum=vec3f(0.);
 for(var section=0;section<3;section++){
   let root=select(0,select(11,21,section==2),section>0);
   let first=select(1,select(33,47,section==2),section>0);
   let count=select(32,14,section>0);
   let anchor=f32(root)/32.;
   var prev=node(j,root);
   if(section>0){prev.w*=.54;}
   // 每段独立剔除。分叉可能远离主弧，不能直接沿整条主弧裁剪。
   let end=node(j,first+count-1).xyz;
   let chord=closest(prev.xyz-p,end-prev.xyz,rd).x;
   let limit=select(.25,.09,section>0);
   if(chord>limit){continue;}
   var best=vec4f(10.);
   for(var i=0;i<count;i++){
     let point=node(j,first+i);
     let s=mix(anchor,1.,f32(i+1)/f32(count));
     let h=closest(prev.xyz-p,point.xyz-prev.xyz,rd);
     let hit=mix(prev,point,h.y);
     best=select(best,vec4f(h.x,hit.w,s,dot(hit.xyz,rd)),h.x<best.x);
     prev=point;
   }
   let depth=clamp(.82-.46*best.w,.32,1.3);
   let width=best.y*iParams[2].x*boost;
   let color=mix(vec3f(.51,.074,1.),tint,smoothstep(.02,.57,best.z));
   let ion=mix(color,vec3f(.05,.64,1.),select(.0,.30,section>0));
   let falloff=1.-smoothstep(.65*limit,limit,chord);
   sum+=depth*falloff*filament(sqrt(best.x),width,aa,ion);
 }
 return sum;
}
fn mainImage(fragCoord:vec2f)->vec4f{
 let t=iTime*iParams[0].x;
 let rd=iViewDirection;
 let p=iCameraPosition-rd*dot(iCameraPosition,rd);
 let r=length(p);
 let aa=max(.00025,.52*length(fwidth(p)));
 let n=normalize(iPosition);
 let facing=clamp(-dot(n,rd),0.,1.);
 let purple=vec3f(.36,.057,1.);
 let ice=vec3f(.05,.62,1.);
 let flare=vec3f(1.,.15,.045);
 var light=vec3f(.006,.011,.041);
 // 悬浮的带电薄雾沿着磁场运动。对射线与球体相交的区间积分。
 let ds=(iVolumeRange.y-iVolumeRange.x)/f32(iSteps);
 for(var i=0;i<iSteps;i++){
   let q=iCameraPosition+rd*(iVolumeRange.x+(f32(i)+.5)*ds);
   let d=length(q);
   let v=q*6.+sin(q.yzx*5.+t*.55)+.55*sin(q.zxy*9.-t*.42);
   let cloud=dot(sin(v+sin(v.zxy*1.6+t*.3)),vec3f(.333));
   let filaments=exp2(-42.*abs(cloud+.23))*smoothstep(.2,.85,d);
   let gas=.036+.26*cloud*cloud+.68*filaments;
   light+=ds*gas*mix(purple,ice,.5+.5*sin(q.y*4.+q.x*2.+t*.32))*(.95-.66*d);
 }
 // 玻璃内壁的落点和沿线脉冲。第 0 条放电随射线命中点移动。
 let pressed=select(0.,1.,iMouse.z>0.);
 for(var j=0;j<14;j++){
   let follow=j==0;
   if(follow&&iHover<.5){continue;}
   let end=node(j,32).xyz;
   let tip=select(end,iHitPosition,follow);
   let boost=select(1.,1.5+.65*pressed,follow);
   let strength=select(.67+.24*sin(f32(j)*9.+t*4.),1.06+.16*pressed,follow);
   var arcRay=rd;
   var origin=p;
   if(follow) {
     let inv=basis(normalize(end))*transpose(basis(normalize(tip)));
     arcRay=inv*rd;
     origin=inv*p;
   }
   light+=strength*arc(j,origin,arcRay,aa,t,boost);
   let delta=tip-p;
   let gap=length(delta-rd*dot(delta,rd));
   let contact=distance(tip,n);
   let tint=arcColor(f32(j),t);
   let footprint=contact/(.045*boost);
   let lobe=exp2(-1.5*footprint*footprint);
   light+=strength*(mix(tint,flare,.32)*lobe*1.6+tint*.34*exp2(-12.*gap));
   light+=strength*vec3f(1.,.72,.83)*exp2(-120.*gap/boost);
   let corona=exp2(-abs(footprint-1.4)*5.);
   let ray=abs(dot(n-tip,normalize(cross(tip,vec3f(.81,.48,.34)))));
   light+=tint*strength*(.34*corona+.78*exp2(-280.*ray-12.*contact));
 }
 // 中心电极的卷动等离子层、炽热边界和细小衍射光。
 let wave=sin(33.*p+sin(p.yzx*67.+t*1.9)+t*2.7);
 let ring=.112+.003*dot(wave,vec3f(1.))+.003*sin(5.*t);
 let core=exp2(-abs(r-ring)*112.);
 let inner=1.-smoothstep(ring-.008,ring+.004,r);
 let spark=exp2(-abs(p.y)*185.-r*6.);
 let dir=p/max(r,.001);
 let rays=sin(dir*62.+sin(dir.yzx*15.+r*17.-t*2.)*3.);
 let streak=pow(max(0.,dot(rays,vec3f(.333))),3.);
 let fire=sin(p*68.+sin(p.zxy*51.+t*2.)*3.+t);
 let field=.5+.16*dot(fire,vec3f(1.));
 let skin=mix(vec3f(.085,.008,.16),vec3f(.99,.082,.16),field*field);
 light=light*(.74+.26*smoothstep(.13,.38,r))*(1.-.99*inner)+inner*skin;
 light+=mix(flare,vec3f(1.,.12,.7),.5+.5*wave.y)*(.98*core+.4*field*inner);
 light+=vec3f(1.,.63,.37)*(.43*core+1.17*exp2(-r*r*760.))+.25*ice*spark;
 light+=vec3f(.65,.18,1.)*exp2(-abs(r-ring)*10.)*(.14+1.45*streak);
 // 离化粒子沿放电方向向玻璃散逸，亮点与低亮度尾迹一起运动。
 let particleDir=normalize(p-rd*.001);
 let cell=particleDir*31.;
 let seed=fract(sin(dot(floor(cell),vec3f(37.,119.,83.)))*873.71);
 let flight=fract(.34*t+seed);
 let dust=length(fract(cell)-.5);
 let spot=exp2(-10.*dust*dust-52.*abs(r-.12-.68*flight));
 light+=mix(ice,vec3f(1.,.55,.25),seed)*spot*(1.-flight);
 // 玻璃边缘的双层反射和弧形柔光箱倒影。
 let refl=reflect(rd,n);
 let rim=1.-facing;
 let fresnel=rim*rim*rim;
 let edge=mix(ice,purple,.5+.5*sin(5.*n.x+4.*n.y+t*.47));
 let band=exp2(-1550.*(facing-.195)*(facing-.195));
 light+=edge*(.24*rim*rim+.83*fresnel+.24*band);
 let edgeWidth=max(.009,fwidth(facing));
 let groove=(facing-.33+.11*n.y)/edgeWidth;
 let caustic=exp2(-groove*groove)*.009/edgeWidth;
 light+=ice*caustic*(.17+.13*sin(13.*n.x));
 let bounce=exp2(-160.*(facing-.24)*(facing-.24))*smoothstep(.57,1.,-n.y+n.x*.22);
 light+=vec3f(.25,.35,.9)*bounce;
 let arcLight=exp2(-260.*(facing-.42)*(facing-.42))*smoothstep(.64,.96,n.y-n.x*.43);
 light+=vec3f(.38,.47,.78)*arcLight;
 let window=dot(refl,normalize(vec3f(-.57,.81,-.14)));
 let stripe=dot(refl,normalize(vec3f(.88,.14,-.46)));
 light+=vec3f(.66,.88,1.)*(.33*exp2(58.*(window-1.))+.54*smoothstep(.989,.996,window));
 light+=ice*.44*exp2(76.*(stripe-1.));
 // 压缩过亮的弧芯，留出辉光叠加的余量。
 let bright=light*iParams[1].x;
 let over=max(bright-.56,vec3f(0.));
 return vec4f(min(bright,vec3f(.56))+over/(1.+over*1.48),1.);
}`;
