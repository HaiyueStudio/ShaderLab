import {spatialFinish,spatialHeader,spatialInit,spatialMode} from './spatialShader.js';
import {parameterAnimation} from '../../shared/dist/domain/automation.js';
import type {ShaderParameter} from '../../shared/dist/domain/parameters.js';
import type { RenderPass, CodeId } from './model.js';
import { resolveChannelBindings, passCommon } from './channelBindings.js';

// Product-owned runtime shader ABI. These are authoring wrappers, not generated Engine shaders.
export const VERTEX = `
@vertex fn hy_vertex(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  let x = f32((index << 1u) & 2u);
  let y = f32(index & 2u);
  return vec4f(x * 2.0 - 1.0, 1.0 - y * 2.0, 0.0, 1.0);
}`;
export const HEADER = `
struct HyUniforms {
  resolutionTime: vec4f,
  timing: vec4f,
  mouse: vec4f,
  date: vec4f,
  channelResolution: array<vec4f, 4>,
  channelTime: vec4f,
  params: array<vec4f, 8>,
};
@group(0) @binding(0) var<uniform> hy_uniforms: HyUniforms;
@group(2) @binding(0) var iSampler: sampler;
@group(2) @binding(1) var iChannel0: texture_2d<f32>;
@group(2) @binding(2) var iChannel1: texture_2d<f32>;
@group(2) @binding(3) var iChannel2: texture_2d<f32>;
@group(2) @binding(4) var iChannel3: texture_2d<f32>;
var<private> iResolution: vec3f;
var<private> iTime: f32;
var<private> iTimeDelta: f32;
var<private> iFrame: i32;
var<private> iFrameRate: f32;
var<private> iMouse: vec4f;
var<private> iGyro: vec3f;
var<private> iAccelerometer: vec3f;
var<private> iOrientation: vec3f; var<private> iGesture: vec3f; var<private> iPencil: vec2f;
var<private> iAudioBands: vec3f;
var<private> iGravity: vec3f; var<private> iTouches: array<vec2f,4>; var<private> iTouchCount:i32;
var<private> iPencilAzimuth:f32; var<private> iAudioLevel:f32; var<private> iBeat:f32; var<private> iBeatPhase:f32;
var<private> iDate: vec4f;
var<private> iSampleRate: f32;
var<private> iChannelResolution: array<vec3f, 4>;
var<private> iChannelTime: array<f32, 4>;
var<private> iParams: array<vec4f, 8>;
// Shadertoy UVs: bottom-left origin. Explicit LOD also permits nonuniform flow.
fn channel0(uv: vec2f) -> vec4f { return textureSampleLevel(iChannel0, iSampler, vec2f(uv.x, 1.0 - uv.y), 0.0); }
fn channel1(uv: vec2f) -> vec4f { return textureSampleLevel(iChannel1, iSampler, vec2f(uv.x, 1.0 - uv.y), 0.0); }
fn channel2(uv: vec2f) -> vec4f { return textureSampleLevel(iChannel2, iSampler, vec2f(uv.x, 1.0 - uv.y), 0.0); }
fn channel3(uv: vec2f) -> vec4f { return textureSampleLevel(iChannel3, iSampler, vec2f(uv.x, 1.0 - uv.y), 0.0); }
`;
export function wrapShader(pass: RenderPass, common = '', parameters?:readonly ShaderParameter[],startTime=0,studio:boolean|'native'=false) {
  // Slang already emitted the fragment entry and the product resource ABI.
  // Keep the generated module intact and add the shared fullscreen vertex.
  if (pass.code.startsWith('// @haiyue-hlsl-module\n')) return {
    code: pass.code + VERTEX, lineOffset: 0, lines: pass.code.split('\n').length,
    sourceLocation: (line: number) => ({ pass: pass.id as CodeId, line: Math.max(1, line) }),
  };
  common = passCommon(pass, common);
  const commonInit = /^\s*(?:\/\/[^\n]*\n)*\/\/ @haiyue-common-library(?:\n|$)/.test(common) ? 'hy_common_library_init' : '';
  let header = HEADER;
  const signals=studio===true && pass.id!=='sound';
  const gesture=studio==='native' && pass.id!=='sound';
  if(gesture)header+='\nstruct HyInputs {xyz:vec3f,w:f32,acc:vec4f,ori:vec4f,gravity:vec4f,touch01:vec4f,touch23:vec4f,bands:vec4f,beat:vec4f,spare:vec4f,audio:array<vec4f,256>}\n@group(2) @binding(9) var<uniform> hy_gesture:HyInputs;\n';
  if(signals)header+='\n@group(2) @binding(9) var iAudio: texture_2d<f32>;\n';
  for(const [name,y] of [['audioFFT',0],['audioWave',1]] as const)
    header+='\nfn '+name+'(x:f32)->f32 {return '+(gesture?'hy_gesture.audio['+(y*128)+'+i32(clamp(x,0.,1.)*511.)/4][i32(clamp(x,0.,1.)*511.)%4]':signals?'textureLoad(iAudio,vec2i(i32(clamp(x,0.,1.)*511.),'+y+'),0).x':'0.0')+';}\n';
  resolveChannelBindings(pass, common).dimensions.forEach((dimension, index) => {
    if (dimension !== 'cube') return;
    header = header.replace(`var iChannel${index}: texture_2d<f32>`, `var iChannel${index}: texture_cube<f32>`);
    header = header.replace(
      `fn channel${index}(uv: vec2f) -> vec4f { return textureSampleLevel(iChannel${index}, iSampler, vec2f(uv.x, 1.0 - uv.y), 0.0); }`,
      `fn channel${index}(direction: vec3f) -> vec4f { return textureSampleLevel(iChannel${index}, iSampler, direction, 0.0); }`);
  });
  const space=studio&&pass.id==='image'?spatialMode(pass.code):undefined;
  const hasVertex=space&&/\bfn\s+mainVertex\s*\(/.test(pass.code.replace(/\/\/[^\n]*/g,'').replace(/\/\*[\s\S]*?\*\//g,''));
  const vertex=hasVertex?spatialHeader.replace('let displaced=p;', 'let displaced=mainVertex(p,n,iUV);'):spatialHeader;
  const prefix=header+(space?vertex+spatialFinish:VERTEX)+'\n';
  const suffix = pass.id === 'sound' ? `
@fragment fn hy_fragment(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let base = bitcast<u32>(hy_uniforms.timing.x);
  let index = base + u32(position.y) * 1024u + u32(position.x);
  iSampleRate = 44100.0;
  iTime = hy_uniforms.timing.y + select(0.0, 4294967296.0 / iSampleRate, index < base) + f32(index) / iSampleRate;
  iTimeDelta = 1.0 / iSampleRate;
  iResolution = vec3f(1024.0, 64.0, 1.0);
  iFrameRate = iSampleRate;
  for (var i = 0u; i < 4u; i++) { iChannelResolution[i] = hy_uniforms.channelResolution[i].xyz; }
  for (var hy_param = 0u; hy_param < 8u; hy_param++) { iParams[hy_param] = hy_uniforms.params[hy_param]; } ${parameterAnimation(parameters)}
  ${commonInit ? commonInit + '(vec2f(0.0));' : ''}
  return vec4f(mainSound(i32(index), iTime), 0.0, 1.0);
}` : `
${space?`@fragment fn hy_linear(s:HySurface)->@location(0) vec4f {
  hy_linearPass=true;
  return hy_shade(s);
}
@fragment fn hy_fragment(s:HySurface)->@location(0) vec4f {return hy_shade(s);}
fn hy_shade(hy_surface:HySurface)->vec4f {`:'@fragment fn hy_fragment(@builtin(position) position: vec4f) -> @location(0) vec4f {'}
  ${space?'let position=hy_surface.clip;'+spatialInit:''}
  iResolution = hy_uniforms.resolutionTime.xyz;
  iTime = hy_uniforms.resolutionTime.w${startTime?' + '+startTime+'f':''};
  iTimeDelta = hy_uniforms.timing.x;
  iFrame = i32(hy_uniforms.timing.y);
  iFrameRate = hy_uniforms.timing.z;
  iSampleRate = hy_uniforms.timing.w;
  iMouse = hy_uniforms.mouse;
  ${space?`if(hy_space.effects.z>0.){
    if(iHover>0.){
      let pickedUV=select(fract(iHitUV),iHitUV,(iHitUV>=vec2f(0.))&(iHitUV<=vec2f(1.)));
      iMouse=vec4f(pickedUV*iResolution.xy,iMouse.zw);
    }else{iMouse=vec4f(iMouse.xy,-abs(iMouse.zw));}
  }`:''}
  ${gesture?'iGesture=hy_gesture.xyz; iGravity=hy_gesture.gravity.xyz;iTouchCount=i32(hy_gesture.gravity.w);iTouches=array<vec2f,4>(hy_gesture.touch01.xy,hy_gesture.touch01.zw,hy_gesture.touch23.xy,hy_gesture.touch23.zw);iAccelerometer=hy_gesture.acc.xyz;iOrientation=hy_gesture.ori.xyz;iPencilAzimuth=hy_gesture.ori.w;iAudioBands=hy_gesture.bands.xyz;iAudioLevel=hy_gesture.bands.w;iBeat=hy_gesture.beat.x;iBeatPhase=hy_gesture.beat.y; iPencil=select(vec2f(0.), vec2f(hy_gesture.xyz.z,hy_gesture.w-1.),hy_gesture.w>=1.);':''}${signals?'iAudioBands=textureLoad(iAudio,vec2i(0,2),0).xyz; iAccelerometer=textureLoad(iAudio,vec2i(1,2),0).xyz; iOrientation=textureLoad(iAudio,vec2i(2,2),0).xyz; iGesture=textureLoad(iAudio,vec2i(3,2),0).xyz;':''}
  iGyro = vec3f(hy_uniforms.channelResolution[0].w, hy_uniforms.channelResolution[1].w, hy_uniforms.channelResolution[2].w);
  iDate = hy_uniforms.date;
  for (var i = 0u; i < 4u; i++) {
    iChannelResolution[i] = hy_uniforms.channelResolution[i].xyz;
    iChannelTime[i] = hy_uniforms.channelTime[i];
  }
  for (var hy_param = 0u; hy_param < 8u; hy_param++) { iParams[hy_param] = hy_uniforms.params[hy_param]; } ${parameterAnimation(parameters)}
  ${commonInit ? commonInit + '(vec2f(position.x, iResolution.y - position.y));' : ''}
  ${space==='volume'?`if(hy_space.effects.y>1.){
    var sum=vec4f(0.);
    for(var j=0;j<i32(hy_space.effects.y);j++){
      // Keep derivative calls uniform across a quad. Inactive lanes repeat
      // the last valid interval, never an empty interval that can discard.
      iVolumeLayer=min(j,max(0,iVolumeLayerCount-1));iVolumeRange=iVolumeRanges[iVolumeLayer];
      let part=mainImage(vec2f(position.x,iResolution.y-position.y));
      if(j<iVolumeLayerCount){
        let weight=(1.-sum.a)*clamp(part.a,0.,1.);
        sum+=vec4f(part.rgb*weight,weight);
      }
    }
    return hy_finish(vec4f(sum.rgb/max(sum.a,1e-6),sum.a),true);
  }`:''}
  return ${space?'hy_finish(':''}mainImage(${space==='surface'?'iUV*iResolution.xy':'vec2f(position.x, iResolution.y - position.y)'})${space?', '+String(space==='volume')+')':''};
}`;
  const commonPrefix = common ? common + '\n' : '';
  const commonOffset = prefix.split('\n').length - 1;
  const commonLines = common ? common.split('\n').length : 0;
  const lineOffset = commonOffset + commonLines, lines = pass.code.split('\n').length;
  return { code: prefix + commonPrefix + pass.code + '\n' + suffix, lineOffset, lines,
    sourceLocation(line: number): { pass: CodeId; line: number } {
      if (common && line > commonOffset && line <= lineOffset) return { pass: 'common', line: line - commonOffset };
      return { pass: pass.id, line: Math.max(1, Math.min(lines, line - lineOffset)) };
    } };

}
export const PRESENT = VERTEX + `
@group(0) @binding(0) var hy_image: texture_2d<f32>;
@group(0) @binding(1) var hy_sampler: sampler;
struct HySize { value: vec4f };
@group(0) @binding(2) var<uniform> hy_size: HySize;
@fragment fn hy_present(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let color = textureSampleLevel(hy_image, hy_sampler, position.xy / hy_size.value.xy, 0.0);
  if (hy_size.value.z > 0.5) {
    let tile = vec2u(position.xy / 12.0);
    let gray = select(0.2, 0.35, ((tile.x + tile.y) & 1u) == 1u);
    return vec4f(mix(vec3f(gray),color.rgb,color.a),1.);
  }
  return color;
}`;
