// Opt in per Image pass. The directive travels in .hyshader without changing
// legacy documents or requiring a new project version.
export type SpatialMode = 'surface' | 'volume';
export function spatialMode(code: string): SpatialMode | undefined {
  return /^[ \t]*\/\/[ \t]*@shaderlab[ \t]+(surface|volume)\b/m.exec(code)?.[1] as SpatialMode | undefined;
}
// Budget depth24plus conservatively at four bytes. Volume also keeps a
// full HDR image and an HDR bloom texture at quarter resolution.
export function spatialTargetSpec(width: number, height: number, mode: SpatialMode) {
  const smallWidth = Math.ceil(width / 4),
    smallHeight = Math.ceil(height / 4);
  return {
    smallWidth,
    smallHeight,
    bytes: width * height * 4 + (mode === 'volume' ? 8 * (width * height + smallWidth * smallHeight) : 0),
  };
}
export function spatialTargetBytes(
  passes: readonly { id: string; enabled: boolean; code: string }[],
  width: number,
  height: number,
) {
  const code = passes.find((p) => p.enabled && p.id === 'image')?.code;
  const mode = code && !code.startsWith('// @haiyue-hlsl-module') ? spatialMode(code) : undefined;
  return mode ? spatialTargetSpec(width, height, mode).bytes : 0;
}
export function withSpatialMode(source: string, mode: SpatialMode | 'image') {
  const body = source.replace(/^[ \t]*\/\/[ \t]*@shaderlab[ \t]+(surface|volume)\b[^\n]*\n?/gm, '');
  return mode === 'image' ? body : '// @shaderlab ' + mode + '\n' + body;
}
export const spatialHeader = `
struct HySpace {
 camera:mat4x4f, projection:vec4f, hit:vec4f, normal:vec4f, pointer:vec4f,
}
@group(1) @binding(0) var<uniform> hy_space:HySpace;
struct HySurface {
 @builtin(position) clip:vec4f, @location(0) point:vec3f, @location(1) normal:vec3f, @location(2) uv:vec2f,
}
@vertex fn hy_vertex(@location(0) p:vec3f,@location(1) n:vec3f,@location(2) uv:vec2f)->HySurface{
 let c=hy_space.camera;
 let q=p-c[3].xyz;
 let proj=hy_space.projection;
 let z=-dot(q,c[2].xyz);
 let clip=vec4f(dot(q,c[0].xyz)*proj.x,dot(q,c[1].xyz)*proj.y,(z-proj.z)*proj.w,z);
 return HySurface(clip,p,n,vec2f(uv.x,1.-uv.y));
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
 iPosition=hy_surface.point;
 iWorldPosition=iPosition;
 iNormal=normalize(hy_surface.normal);
 iUV=hy_surface.uv;
 iCameraPosition=hy_space.camera[3].xyz;
 iViewDirection=normalize(iPosition-iCameraPosition);
 iHitPosition=hy_space.hit.xyz;
 iHitNormal=hy_space.normal.xyz;
 iHover=hy_space.hit.w;
 iHitUV=hy_space.pointer.xy;
 iSteps=i32(hy_space.pointer.z);
 iVolumeRange=select(sphereRange(iCameraPosition,iViewDirection,1.),boxRange(iCameraPosition,iViewDirection,vec3f(.8)),hy_space.pointer.w>0.);
`;
