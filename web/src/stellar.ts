// Each example embeds its own WGSL so exported projects have no external dependencies.
const turbulence = `
// Trilinear value noise in object space. Four adjacent lattice corners per hash.
fn stellarHash(v:vec4f)->vec4f{
 let q=fract(v*.1031);
 let h=q*(q+33.33);
 return fract((h+h)*h);
}
fn stellarNoise(p:vec3f)->f32{
 let cell=floor(p);
 let f=fract(p);
 let u=f*f*(3.-2.*f);
 let k=dot(cell,vec3f(1.,157.,113.))+vec4f(0.,1.,157.,158.);
 let v=mix(stellarHash(k),stellarHash(k+113.),u.z);
 let xy=mix(v.xz,v.yw,u.x);
 return mix(xy.x,xy.y,u.y);
}
fn spinStar(p:vec3f,a:f32)->vec3f{
 let c=cos(a);let s=sin(a);
 return vec3f(c*p.x+s*p.z,p.y,c*p.z-s*p.x);
}
`;

export const singularity = `// @shaderlab volume
${turbulence}
// Orbiting dust and hot gas. The angular velocity decreases with radius.
fn accretion(p:vec3f,axis:vec3f,t:f32,r:f32,inner:f32)->vec4f{
 let radial=normalize(p);
 let tangent=cross(axis,radial);
 let phase=.28*t*pow(.5/max(.18,r),1.5);
 let q=radial*cos(phase)+tangent*sin(phase);
 let f=stellarNoise(q*3.5+vec3f(0.,r*17.,0.));
 let g=stellarNoise(q*8.+vec3f(1.,r*72.+f*2.,2.));
 let filaments=stellarNoise(q*13.+vec3f(4.,r*185.+f*5.,0.));
 let detail=smoothstep(220.,760.,iResolution.y);
 let streak=.5+.5*sin(r*184.+f*6.+2.*g);
 let heat=clamp(1.-(r-inner)*1.45,0.,1.);
 let doppler=clamp(.52+.5*dot(tangent,normalize(iCameraPosition)),0.,1.);
 let intensity=(.21+1.18*g*g+mix(.32,filaments*.75,.5+.5*detail)+.18*streak)*(.59+1.1*doppler*doppler);
 let temperature=heat*.66+.29*doppler+.22*(g-.46);
 let copper=mix(vec3f(.44,.065,.02),vec3f(1.09,.45,.151),smoothstep(.05,.69,temperature));
 let hot=mix(copper,vec3f(1.39,1.14,.81),smoothstep(.65,1.03,temperature));
 let density=smoothstep(inner,inner+.065,r)*(1.-smoothstep(.6,.98,r+.065*(f-.5)));
 return vec4f(hot*intensity*(.55+.56*heat),density);
}
fn mainImage(pixel:vec2f)->vec4f{
 let eye=normalize(iCameraPosition);
 let rd=iViewDirection;
 let transverse=rd-eye*dot(rd,eye);
 let side=transverse/max(1e-6,length(transverse));
 let b=length(transverse)*length(iCameraPosition);
 let critical=iParams[2].x;
 let mass=critical*.19245;
 let axis=normalize(vec3f(.04,1.,-iParams[3].x));
 let t=iTime*iParams[0].x;
 // Integrate the Schwarzschild orbit equation for u = impact / radius.
 // Start at the sphere entry, so the same budget works at different zooms.
 var p=iCameraPosition+rd*iVolumeRange.x;
 let init=normalize(p);
 var u=b/max(.001,length(p));
 var slope=-dot(rd,init);
 var radiusDir=init;
 var ortho=side*dot(init,eye)-eye*dot(init,side);
 var radiance=vec3f(0.);
 var through=1.;
 let h=6.6/f32(max(30,iSteps));
 let co=cos(h);let si=sin(h);
 let gravity=3.*mass/max(b,.0001);
 var escaped=false;
 for(var j=0;j<max(30,iSteps);j++){
   if(b<.002||through<.01){break;}
   slope+=.5*h*u*(gravity*u-1.);
   u+=h*slope;
   slope+=.5*h*u*(gravity*u-1.);
   let old=radiusDir;
   radiusDir=old*co+ortho*si;
   ortho=ortho*co-old*si;
   if(u<=0.){escaped=true;break;}
   let r=b/u;
   if(r<2.04*mass){break;}
   let q=radiusDir*r;
   let a=dot(p,axis);let z=dot(q,axis);
   if(a*z<=0.){
     let pos=mix(p,q,abs(a)/max(abs(a-z),.000001));
     let d=length(pos);
     if(d>critical*1.08&&d<1.02){
       let disk=accretion(pos,axis,t,d,critical*1.08);
       radiance+=through*disk.rgb*disk.a;
       through*=1.-disk.a*.95;
     }
   }
   let haze=exp(-abs(z)*35.)*smoothstep(critical,critical+.085,r)*(1.-smoothstep(.52,.96,r));
   radiance+=vec3f(1.,.39,.15)*through*haze*min(.09,length(q-p))*1.37;
   p=q;
   if(r>1.01&&slope<0.){escaped=true;break;}
 }
 let delta=abs(b-critical);
 let aa=max(.0022,length(iCameraPosition)*.39/iResolution.y);
 let ring=1.12*exp(-delta/(aa*1.25))+.19*exp(-delta*47.);
 let lit=.7+.3*dot(cross(axis,side),eye);
 radiance+=through*lit*vec3f(1.45,.94,.56)*ring;
 if(escaped&&b>critical){
   let sky=normalize(radiusDir*(-slope)+ortho*u);
   let cloud=stellarNoise(sky*5.);
   let dust=stellarNoise(sky*23.);
   let grid=sky*76.;
   let seed=stellarHash(vec4f(dot(floor(grid),vec3f(1.,157.,113.)))).x;
   let star=pow(seed,28.)*exp(-8.*dot(fract(grid)-.5,fract(grid)-.5));
   let field=vec3f(.06,.047,.073)*cloud*cloud*(.35+dust)+vec3f(1.,.86,.69)*star;
   radiance+=through*field*(1.-smoothstep(.8,1.,b));
 }
 return vec4f(radiance*iParams[1].x,1.);
}`;

export const solarStorm = `// @shaderlab volume
${turbulence}
fn granules(p:vec3f)->f32{
 let n=stellarNoise(p);
 let fine=stellarNoise(p.zxy*2.17+vec3f(2.,.7,4.));
 let tiny=stellarNoise(p.yzx*4.39);
 return .52*n+.31*fine+.17*tiny;
}
// Dark umbra and the radial fibrils of its penumbra.
fn spot(p:vec3f,center:vec3f,size:f32,noise:f32)->f32{
 let v=p-normalize(center);
 let d=length(v)/size+.43*(noise-.5);
 let rays=stellarNoise(v*19./max(.01,length(v)));
 let core=1.-smoothstep(.38,.8,d);
 let fringe=(1.-smoothstep(.8,1.62,d))*(.28+.5*rays);
 return mix(fringe,.92+.075*(noise-.5),core);
}
fn photosphere(n:vec3f,mu:f32,t:f32)->vec3f{
 let p=spinStar(n,-.067*t*(1.-.21*n.y*n.y));
 let flow=vec3f(stellarNoise(p*6.+t*.09),stellarNoise(p.yzx*8.-t*.07),stellarNoise(p.zxy*7.+2.))-.5;
 let q=p+.083*flow;
 let belt=granules(q*8.+vec3f(0.,.12*t,0.));
 let cells=granules(q*42.+flow*2.4+t*.25);
 let fine=granules(q*113.-t*.37);
 let activity=smoothstep(.21,.8,belt);
 let hot=pow(1.-abs(2.*cells-1.),5.);
 let structure=(cells-.5)*1.15+(fine-.5)*.73+(activity-.5)*.66+hot*.22;
 let energy=clamp(.48+structure*iParams[2].x,0.,1.);
 var color=mix(vec3f(.39,.046,.004),vec3f(1.06,.38,.03),smoothstep(.02,.68,energy));
 color=mix(color,vec3f(1.48,.89,.29),pow(energy,4.));
 let w=q-.026*flow;
 var dark=spot(w,vec3f(.15,.48,.9),.093,fine);
 dark=max(dark,spot(w,vec3f(.035,.53,.9),.056,cells));
 dark=max(dark,spot(w,vec3f(.28,.46,.85),.033,cells));
 dark=max(dark,spot(w,vec3f(.76,.065,.72),.077,fine));
 dark=max(dark,spot(w,vec3f(.8,.17,.7),.041,cells));
 dark=max(dark,spot(w,vec3f(-.6,-.25,-.72),.104,cells));
 dark=max(dark,spot(w,vec3f(.21,-.17,.95),.047,cells));
 dark=max(dark,spot(w,vec3f(.16,-.19,.95),.021,fine));
 let mask=clamp(dark*iParams[3].x,0.,1.);
 color*=1.-vec3f(.97,1.,1.)*mask;
 return color*(.51+.49*pow(mu,.48))+vec3f(.39,.09,.009)*pow(1.-mu,6.);
}
// Magnetic arches seen against the limb and across the disk.
fn arch(q:vec3f,base:vec3f,along:vec3f,r:f32,warp:f32,t:f32)->f32{
 let n=normalize(base);
 let side=normalize(cross(n,along));
 let d=q-.79*n;
 let h=dot(n,d);
 let plane=dot(d,side);
 let x=dot(d,cross(n,side));
 let ring=length(vec2f(h,x-.36*h))-r+.025*warp+.009*sin(53.*x+1.8*t);
 let strand=abs(ring+.013*sin(39.*plane+3.*warp+t));
 let envelope=exp(-abs(plane)*29.)*smoothstep(-.02,.025,h);
 return envelope*(exp(-strand*178.)+exp(-abs(ring)*38.)*.35);
}
fn mainImage(pixel:vec2f)->vec4f{
 let t=iTime*iParams[0].x;
 let rd=iViewDirection;
 let ro=iCameraPosition;
 let b=length(cross(ro,rd));
 let center=-dot(ro,rd);
 let radius=.81;
 let nearT=center-sqrt(max(0.,radius*radius-b*b));
 let n=normalize(ro+rd*nearT);
 let aa=max(.001,.65*length(ro)/iResolution.y);
 let cover=1.-smoothstep(radius-aa,radius+aa,b);
 var col=vec3f(0.);
 if(cover>0.){col=photosphere(n,clamp(-dot(rd,n),0.,1.),t)*cover;}
 let start=iVolumeRange.x;
 let end=mix(iVolumeRange.y,nearT,cover);
 let steps=clamp(iSteps/3,8,18);
 let ds=max(0.,end-start)/f32(steps);
 var corona=0.;var loops=0.;
 for(var j=0;j<steps;j++){
   let q=spinStar(ro+rd*(start+(f32(j)+.5)*ds),-.067*t);
   let h=max(0.,length(q)-radius);
   let d=normalize(q);
   let turbulence=stellarNoise(d*19.+vec3f(0.,-t*.38,0.));
   let filaments=stellarNoise(d*63.+turbulence*3.9-h*4.+t*.38);
   let plume=pow(max(0.,.61*turbulence+.65*filaments-.18),3.);
   corona+=ds*plume*exp(-h*21.)*(1.-smoothstep(.115,.19,h));
   let warp=turbulence+filaments-1.;
   loops+=ds*(arch(q,vec3f(-.7,-.34,.39),vec3f(.4,.7,-.1),.102,warp,t)
             +arch(q,vec3f(.63,.59,-.5),vec3f(.3,-.8,.2),.163,warp,-t)
             +.54*arch(q,vec3f(.57,.66,-.49),vec3f(.3,-.8,.2),.13,warp,.7*t)
             +arch(q,vec3f(.76,.13,.68),vec3f(.1,1.,.1),.119,warp,t));
 }
 col+=vec3f(1.,.185,.016)*corona*6.7+vec3f(1.7,.55,.065)*loops*16.;
 col+=vec3f(1.28,.32,.022)*exp(-abs(b-radius)*115.)*(.28+corona*12.);
 col+=vec3f(1.,.31,.045)*iHover*exp(-9.*distance(n,normalize(iHitPosition+vec3f(.00001))))*cover;
 return vec4f(col*iParams[1].x,1.);
}`;
