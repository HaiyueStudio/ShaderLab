// Opt in per Image pass. The directive travels in .hyshader without changing
// legacy documents or requiring a new project version.
export type SpatialMode = 'surface' | 'volume';
export function spatialMode(code: string): SpatialMode | undefined {
  return /^[ \t]*\/\/[ \t]*@shaderlab[ \t]+(surface|volume)\b/m.exec(code)?.[1] as SpatialMode | undefined;
}
// Budget depth24plus conservatively at four bytes. Volume also keeps a
// full HDR image and an HDR bloom texture at quarter resolution.
export type SpatialBudget = { rear?: boolean; msaa?: boolean; ssr?: boolean; layers?: number };
export function spatialTargetSpec(width: number, height: number, mode: SpatialMode, flags: SpatialBudget = {}) {
  const smallWidth = Math.ceil(width / 4),
    smallHeight = Math.ceil(height / 4);
  return {
    smallWidth,
    smallHeight,
    bytes:
      width *
        height *
        (4 +
          (mode === 'volume' && flags.layers ? 8 * (flags.layers === 1 ? 2 : 4) : flags.rear ? 4 : 0) +
          (flags.ssr ? 12 : 0) +
          (flags.msaa ? (mode === 'volume' ? 44 : 28) : 0)) +
      (mode === 'volume' ? 8 * (width * height + smallWidth * smallHeight) : 0),
  };
}
export function spatialTargetBytes(
  passes: readonly { id: string; enabled: boolean; code: string }[],
  width: number,
  height: number,
  flags: SpatialBudget = {},
) {
  const code = passes.find((p) => p.enabled && p.id === 'image')?.code;
  const mode = code && !code.startsWith('// @haiyue-hlsl-module') ? spatialMode(code) : undefined;
  return mode
    ? spatialTargetSpec(width, height, mode, {
        ...flags,
        rear:
          flags.rear ||
          /\bi(SceneDepth|BackDepth)\b/.test(code ?? '') ||
          (mode === 'volume' && /\bfn\s+mainVertex\b/.test(code ?? '')),
      }).bytes
    : 0;
}
export function withSpatialMode(source: string, mode: SpatialMode | 'image') {
  const body = source.replace(/^[ \t]*\/\/[ \t]*@shaderlab[ \t]+(surface|volume)\b[^\n]*\n?/gm, '');
  return mode === 'image' ? body : '// @shaderlab ' + mode + '\n' + body;
}
export const spatialHeader = `
struct HySpace {
 camera:mat4x4f, projection:vec4f, hit:vec4f, normal:vec4f, pointer:vec4f,
 model:mat4x4f,lo:vec4f,hi:vec4f,previous:vec4f,light:vec4f,glow:vec4f,optics:vec4f,tint:vec4f,
 cursor:vec4f,effects:vec4f,picked:vec4f,pickedNormal:vec4f,
}
@group(1) @binding(0) var<uniform> hy_space:HySpace;
@group(1) @binding(1) var iSceneDepth:texture_depth_2d;
@group(1) @binding(2) var iEnvironment:texture_cube<f32>;
@group(1) @binding(3) var iEnvironmentSampler:sampler;
@group(1) @binding(4) var hy_layers:texture_depth_2d_array;
@group(1) @binding(5) var hy_screen:texture_2d<f32>;
@group(1) @binding(6) var hy_front:texture_depth_2d;
var<private> iVolumeLayerCount:i32;
var<private> iVolumeLayer:i32;
var<private> iVolumeRanges:array<vec2f,4>;
var<private> iModelMatrix:mat4x4f;
var<private> iViewMatrix:mat4x4f;
var<private> iProjectionMatrix:mat4x4f;
var<private> iBoundsMin:vec3f;
var<private> iBoundsMax:vec3f;
var<private> iLightDirection:vec3f;
var<private> iLightColor:vec3f;
var<private> iPreviousHitPosition:vec3f;
var<private> iHitVelocity:vec3f;
var<private> iHitDistance:f32;
var<private> iLocalPosition:vec3f;
var<private> iWorldNormal:vec3f;
var<private> iTangent:vec3f;
var<private> iBitangent:vec3f;
var<private> iVertexColor:vec4f;
var<private> iUV1:vec2f;
var<private> iMaterialID:u32;
var<private> iSubmeshID:u32;
var<private> iBackDepth:f32;
var<private> iScreenUV:vec2f;
fn hy_basis(){
 let c=hy_space.camera;
 let proj=hy_space.projection;
 iModelMatrix=hy_space.model;
 iViewMatrix=transpose(mat4x4f(vec4f(c[0].xyz,-dot(c[0].xyz,c[3].xyz)),vec4f(c[1].xyz,-dot(c[1].xyz,c[3].xyz)),vec4f(c[2].xyz,-dot(c[2].xyz,c[3].xyz)),vec4f(0.,0.,0.,1.)));
 iProjectionMatrix=mat4x4f(vec4f(proj.x,0.,0.,0.),vec4f(0.,proj.y,0.,0.),vec4f(0.,0.,-proj.w,-1.),vec4f(0.,0.,-proj.w*proj.z,0.));
 iBoundsMin=hy_space.lo.xyz;iBoundsMax=hy_space.hi.xyz;iCameraPosition=c[3].xyz;
 iLightDirection=normalize(hy_space.light.xyz);iLightColor=hy_space.tint.xyz*hy_space.light.w;
 iHitPosition=hy_space.hit.xyz;iHitNormal=hy_space.normal.xyz;iHitUV=hy_space.pointer.xy;iHover=hy_space.hit.w;
 iPreviousHitPosition=hy_space.previous.xyz;iHitVelocity=(iHitPosition-iPreviousHitPosition)*hy_space.previous.w;
 iHitDistance=distance(iCameraPosition,iHitPosition)*iHover;
}
struct HySurface {
 @builtin(position) clip:vec4f, @location(0) point:vec3f, @location(1) normal:vec3f, @location(2) uv:vec2f,
 @location(3) local:vec3f,@location(4) color:vec4f,@location(5) tangent:vec4f,@location(6) extra:vec4f,
}
@vertex fn hy_vertex(@builtin(vertex_index) vertexId:u32,@builtin(instance_index) instance:u32,@location(0) src:vec3f,@location(1) sourceNormal:vec3f,@location(2) uv:vec2f,
 @location(3) color:vec4f,@location(4) tangent:vec4f,@location(5) extra:vec4f,@location(6) local:vec3f)->HySurface{
 hy_basis();
 let p=(iModelMatrix*vec4f(src,1.)).xyz;
 let n=normalize((iModelMatrix*vec4f(sourceNormal,0.)).xyz);
 iTime=hy_uniforms.resolutionTime.w;iTimeDelta=hy_uniforms.timing.x;iFrame=i32(hy_uniforms.timing.y);
 iMouse=hy_uniforms.mouse;iResolution=hy_uniforms.resolutionTime.xyz;
 for(var k=0u;k<8u;k++){iParams[k]=hy_uniforms.params[k];}
 iUV=vec2f(uv.x,1.-uv.y);iNormal=n;iWorldNormal=n;iPosition=p;iWorldPosition=p;iLocalPosition=local;
 iUV1=vec2f(extra.x,1.-extra.y);iMaterialID=u32(extra.z);iSubmeshID=u32(extra.w);iVertexColor=color;
 iTangent=normalize((iModelMatrix*vec4f(tangent.xyz,0.)).xyz);iBitangent=cross(n,iTangent)*tangent.w;
 iViewDirection=normalize(p-iCameraPosition);
 let displaced=p;
 var clip=iProjectionMatrix*iViewMatrix*vec4f(displaced,1.);
 if(instance==1u){
   clip=vec4f((clip.xy-hy_space.cursor.xy*clip.w)*hy_space.cursor.zw,clip.zw);
 }else if(instance==2u){
   // Scatter post-mainVertex world positions into one texel per source vertex.
   let texel=vec2f(f32(vertexId%1024u),f32(vertexId/1024u))+.5;
   clip=vec4f(texel*vec2f(2./1024.,-2./hy_space.effects.w)+vec2f(-1.,1.),0.,1.);
 }
 return HySurface(clip,displaced,n,iUV,local,color,vec4f(iTangent,tangent.w),extra);
}
@fragment fn hy_emit(s:HySurface)->@location(0) vec4f{return vec4f(s.point,1.);}
struct HyPick { @location(0) p:vec4f,@location(1) n:vec4f }
@fragment fn hy_pick(s:HySurface)->HyPick{
 let geo=cross(dpdy(s.point),dpdx(s.point));
 var n=normalize(s.normal);
 if(hy_space.tint.w>0.&&length(geo)>1e-10){n=normalize(geo)*select(-1.,1.,dot(geo,n)>0.);}
 let signPart=select(-1.,1.,n.z>=0.)*(round(s.extra.w)+1.);
 return HyPick(vec4f(s.point,s.uv.x),vec4f(n.xy,signPart,s.uv.y));
}
@fragment fn hy_peel(s:HySurface){
 let prev=textureLoad(iSceneDepth,vec2i(s.clip.xy),0);
 if(s.clip.z<=prev+0.00000012){discard;}
}
var<private> iPosition:vec3f;
var<private> iWorldPosition:vec3f;
var<private> iNormal:vec3f;
var<private> iUV:vec2f;
var<private> iCameraPosition:vec3f;
var<private> iViewDirection:vec3f;
var<private> iHitPosition:vec3f;
var<private> iHitNormal:vec3f;
var<private> iHover:f32;
var<private> iHitUV:vec2f;
var<private> iSteps:i32;
var<private> iVolumeRange:vec2f;
fn sphereRange(ro:vec3f, rd:vec3f, radius:f32)->vec2f{
 let b=dot(ro,rd);
 let det=b*b-dot(ro,ro)+radius*radius;
 let d=sqrt(max(det,0.));
 return select(vec2f(0.),max(vec2f(0.),vec2f(-b-d,-b+d)),det>0.);
}
fn boxRange(ro:vec3f, rd:vec3f, halfSize:vec3f)->vec2f{
 let dir=select(rd,vec3f(1e-7),abs(rd)<vec3f(1e-7));
 let a=(-halfSize-ro)/dir;let b=(halfSize-ro)/dir;
 let lo=min(a,b);let hi=max(a,b);
 let start=max(0.,max(max(lo.x,lo.y),lo.z));let end=min(min(hi.x,hi.y),hi.z);
 return select(vec2f(0.),vec2f(start,end),end>start);
}
`;
export const spatialInit = `
 hy_basis();
 iPosition=hy_surface.point;
 iLocalPosition=hy_surface.local;iVertexColor=hy_surface.color;
 iUV1=vec2f(hy_surface.extra.x,1.-hy_surface.extra.y);
 iMaterialID=u32(round(hy_surface.extra.z));iSubmeshID=u32(round(hy_surface.extra.w));
 iWorldPosition=iPosition;
 iNormal=normalize(hy_surface.normal);
 iUV=hy_surface.uv;
 let hy_geo=cross(dpdy(iPosition),dpdx(iPosition));
 if(hy_space.tint.w>0.&&length(hy_geo)>1e-10){iNormal=normalize(hy_geo)*select(-1.,1.,dot(hy_geo,iNormal)>0.);}
 iWorldNormal=iNormal;iTangent=normalize(hy_surface.tangent.xyz);iBitangent=cross(iNormal,iTangent)*hy_surface.tangent.w;
 iScreenUV=position.xy/hy_uniforms.resolutionTime.xy;
 iBackDepth=textureLoad(iSceneDepth,vec2i(position.xy),0);
 iCameraPosition=hy_space.camera[3].xyz;
 iViewDirection=normalize(iPosition-iCameraPosition);
 iHitPosition=hy_space.hit.xyz;
 iHitNormal=hy_space.normal.xyz;
 iHover=hy_space.hit.w;
 iHitUV=hy_space.pointer.xy;
 if(hy_space.effects.z==1.){
  let q=hy_space.pickedNormal;
  iHover=select(0.,1.,q.z!=0.);
  iHitPosition=hy_space.picked.xyz;
  iHitUV=vec2f(hy_space.picked.w,q.w);
  iHitNormal=vec3f(q.xy,sign(q.z)*sqrt(max(0.,1.-dot(q.xy,q.xy))));
  iHitDistance=distance(iCameraPosition,iHitPosition)*iHover;
  iHitVelocity=(iHitPosition-iPreviousHitPosition)*hy_space.previous.w*iHover;
 }
 iSteps=i32(hy_space.pointer.z);
 iVolumeRange=select(sphereRange(iCameraPosition,iViewDirection,1.),boxRange(iCameraPosition,iViewDirection,vec3f(.8)),hy_space.pointer.w==1.);
 if(hy_space.pointer.w==2.){
  let nearT=distance(iPosition,iCameraPosition);
  let farZ=hy_space.projection.z/max(1e-6,1.-iBackDepth/hy_space.projection.w);
  let farT=farZ/max(1e-6,-dot(iViewDirection,hy_space.camera[2].xyz));
  iVolumeRange=vec2f(nearT,max(nearT,farT));
 }
 iVolumeRanges[0]=iVolumeRange;iVolumeLayerCount=1;
 if(hy_space.effects.y>1.){
  iVolumeLayerCount=0;
  let angle=max(1e-6,-dot(iViewDirection,hy_space.camera[2].xyz));
  for(var j=0;j<i32(hy_space.effects.y);j++){
   let entry=textureLoad(hy_layers,vec2i(position.xy),2*j,0);
   let exit=textureLoad(hy_layers,vec2i(position.xy),2*j+1,0);
   if(entry<exit&&exit<1.){
    let range=hy_space.projection.z/(vec2f(1.)-vec2f(entry,exit)/hy_space.projection.w)/angle;
    iVolumeRanges[iVolumeLayerCount]=range;
    iVolumeLayerCount++;
   }
  }
  iVolumeRange=iVolumeRanges[0];
 }

`;

export const spatialFinish = `
var<private> hy_linearPass:bool;
fn hy_curve(c:vec3f)->vec3f{
 let x=max(c*hy_space.glow.w,vec3f(0.));
 if(hy_space.hi.w==1.){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),vec3f(0.),vec3f(1.));}
 if(hy_space.hi.w==2.){return x/(1.+x);}
 return x;
}
fn hy_sky(d:vec3f)->vec3f{
 if(hy_space.normal.w>=0.){return textureSampleLevel(iEnvironment,iEnvironmentSampler,d,0.).rgb*hy_space.normal.w;}
 let horizon=mix(vec3f(.04,.065,.12),vec3f(.62,.82,1.),smoothstep(-.3,.8,d.y));
 return horizon+pow(max(0.,dot(d,-iLightDirection)),72.)*iLightColor;
}
// Screen-space reflections, tracing in view space against the front depth.
fn hy_reflection(base:vec3f)->vec3f{
 let view=iViewMatrix*vec4f(iPosition,1.);
 let dir=(iViewMatrix*vec4f(reflect(iViewDirection,iNormal),0.)).xyz;
 let dims=vec2f(textureDimensions(hy_screen));
 let scale=max(.01,-view.z);
 var gap=-1.;
 for(var j=1;j<=32;j++){
   let t=f32(j)/32.;
   let q=view.xyz+dir*scale*(.005+1.5*t*t);
   if(q.z>=-hy_space.projection.z){break;}
   let uv=vec2f(.5)+vec2f(.5,-.5)*q.xy*hy_space.projection.xy/(-q.z);
   if(any(uv<vec2f(0.))||any(uv>=vec2f(1.))){break;}
   let xy=vec2i(uv*dims);
   let z=textureLoad(hy_front,xy,0);
   let distanceZ=hy_space.projection.z/max(1e-6,1.-z/hy_space.projection.w);
   let diff=-q.z-distanceZ;
   if(j>1&&gap<0.&&diff>=0.&&diff<scale*(.012+.1*t)&&z<1.){
     let edge=min(uv,1.-uv);
     let confidence=smoothstep(0.,.08,min(edge.x,edge.y))*(1.-t*t);
     return mix(base,textureLoad(hy_screen,xy,0).rgb,confidence*hy_space.effects.x);
   }
   gap=diff;
 }
 return base;
}
fn hy_finish(value:vec4f,volume:bool)->vec4f{
 let mode=i32(hy_space.lo.w);
 let norm=(iWorldPosition-iBoundsMin)/max(iBoundsMax-iBoundsMin,vec3f(.00001));
 let op=hy_space.optics;
 var c=value.rgb;
 if(op.x+op.y+op.z>0.){
 let rim=pow(1.-clamp(dot(-iViewDirection,iNormal),0.,1.),3.);
 c=mix(c,hy_sky(reflect(iViewDirection,iNormal)),op.x);
 c=mix(c,hy_sky(refract(iViewDirection,iNormal,.68)),op.y);
 c+=rim*op.z*iLightColor;
 }
 if(op.w>0.){

 let pix=vec2i(iScreenUV*hy_uniforms.resolutionTime.xy);
 let selfDepth=(iProjectionMatrix*iViewMatrix*vec4f(iPosition,1.));
 var shade=0.;
 for(var j=1;j<=6;j++){
 let other=textureLoad(iSceneDepth,pix-vec2i(iLightDirection.xy*f32(j)*3.),0);
 let diff=selfDepth.z/selfDepth.w-other;
 shade+=select(0.,1.,other>0.&&diff>.0002&&diff<.025);
 }
 c*=1.-op.w*shade/7.;
 }
 if(hy_linearPass){return vec4f(c,value.a);}
 if(mode==0&&hy_space.effects.x>0.&&textureDimensions(hy_screen).x>1u){c=hy_reflection(c);}
 if(mode==0){return vec4f(select(hy_curve(c),c,volume),value.a);}
 if(mode==1){return vec4f(fract(iUV),.2+.7*abs((floor(iUV.x*16.)+floor(iUV.y*16.))%2.),1.);}
 if(mode==2){c=iNormal*.5+.5;}
 if(mode==3){c=norm;}
 if(mode==4){c=vec3f(clamp(distance(iCameraPosition,iPosition)/8.,0.,1.));}
 if(mode==5){c=vec3f(.2,.95,1.);}
 if(mode==6){return iVertexColor;}
 if(mode==7){c=.55+.45*cos(vec3f(0.,2.,4.)+f32(iMaterialID)*2.39);}
 if(mode>=8){c*=.48;}
 return vec4f(c,1.);
}
`;
