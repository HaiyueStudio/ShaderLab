// Opt in per Image pass. The directive travels in .hyshader without changing
// legacy documents or requiring a new project version.
export type SpatialMode = 'surface' | 'volume';
export function spatialMode(code: string): SpatialMode | undefined {
  return /^[ \t]*\/\/[ \t]*@shaderlab[ \t]+(surface|volume)\b/m.exec(code)?.[1] as SpatialMode | undefined;
}
// Budget depth24plus conservatively at four bytes. Volume also keeps a
// full HDR image and an HDR bloom texture at quarter resolution.
export type SpatialBudget = { rear?: boolean; msaa?: boolean };
export function spatialTargetSpec(width: number, height: number, mode: SpatialMode, flags: SpatialBudget = {}) {
  const smallWidth = Math.ceil(width / 4),
    smallHeight = Math.ceil(height / 4);
  return {
    smallWidth,
    smallHeight,
    bytes:
      width * height * (4 + (flags.rear ? 4 : 0) + (flags.msaa ? (mode === 'volume' ? 44 : 28) : 0)) +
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
}
@group(1) @binding(0) var<uniform> hy_space:HySpace;
@group(1) @binding(1) var iSceneDepth:texture_depth_2d;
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
@vertex fn hy_vertex(@location(0) p:vec3f,@location(1) n:vec3f,@location(2) uv:vec2f,
 @location(3) color:vec4f,@location(4) tangent:vec4f,@location(5) extra:vec4f,@location(6) local:vec3f)->HySurface{
 hy_basis();
 iTime=hy_uniforms.resolutionTime.w;iTimeDelta=hy_uniforms.timing.x;iFrame=i32(hy_uniforms.timing.y);
 iMouse=hy_uniforms.mouse;iResolution=hy_uniforms.resolutionTime.xyz;
 for(var k=0u;k<8u;k++){iParams[k]=hy_uniforms.params[k];}
 iUV=vec2f(uv.x,1.-uv.y);iNormal=n;iWorldNormal=n;iPosition=p;iWorldPosition=p;iLocalPosition=local;
 iUV1=vec2f(extra.x,1.-extra.y);iMaterialID=u32(extra.z);iSubmeshID=u32(extra.w);iVertexColor=color;
 iTangent=normalize((iModelMatrix*vec4f(tangent.xyz,0.)).xyz);iBitangent=cross(n,iTangent)*tangent.w;
 iViewDirection=normalize(p-iCameraPosition);
 let displaced=p;
 let clip=iProjectionMatrix*iViewMatrix*vec4f(displaced,1.);
 return HySurface(clip,displaced,n,iUV,local,color,vec4f(iTangent,tangent.w),extra);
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
 iSteps=i32(hy_space.pointer.z);
 iVolumeRange=select(sphereRange(iCameraPosition,iViewDirection,1.),boxRange(iCameraPosition,iViewDirection,vec3f(.8)),hy_space.pointer.w==1.);
 if(hy_space.pointer.w==2.){
  let nearT=distance(iPosition,iCameraPosition);
  let farZ=hy_space.projection.z/max(1e-6,1.-iBackDepth/hy_space.projection.w);
  let farT=farZ/max(1e-6,-dot(iViewDirection,hy_space.camera[2].xyz));
  iVolumeRange=vec2f(nearT,max(nearT,farT));
 }

`;

export const spatialFinish = `
fn hy_curve(c:vec3f)->vec3f{
 let x=max(c*hy_space.glow.w,vec3f(0.));
 if(hy_space.hi.w==1.){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),vec3f(0.),vec3f(1.));}
 if(hy_space.hi.w==2.){return x/(1.+x);}
 return x;
}
fn hy_sky(d:vec3f)->vec3f{
 let horizon=mix(vec3f(.04,.065,.12),vec3f(.62,.82,1.),smoothstep(-.3,.8,d.y));
 return horizon+pow(max(0.,dot(d,-iLightDirection)),72.)*iLightColor;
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
