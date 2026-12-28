import {
  ANIMATION_SHADER_EFFECT_EXTENSION_ID, ANIMATION_MIME_TYPE, createAnimationShaderParseOptions,
  encodeAnimationBinary, encodeHyaDataUri,
  type AnimationDocument, type AnimationImageResource, type AnimationShaderEffectComponent,
} from '@haiyue/animation-spec';
import {CUBE_FACES, validateProject, type ShaderProject} from './model.js';
import {hyaExportOptions, hyaFilename, type HyaExportOptions} from '../../shared/dist/domain/hyaExport.js';
import {utf8Bytes, type EffectManifest} from '../../shared/dist/domain/engineExport.js';

/** Encode the already validated/linked GPU modules. Static media uses HYA's byte pools. */
export function createHyaAsset(project: ShaderProject, manifest: EffectManifest, input: Partial<HyaExportOptions> = {}, includeProject = true,metadata?:Record<string,string>) {
  const original = validateProject(project), options = hyaExportOptions(input);
  const resources: AnimationImageResource[] = [];
  const textureIds = new Map(manifest.assets.map((asset,index) => [asset.id,'texture-'+index]));
  const textures = manifest.assets.map((asset, index) => {
    if (asset.kind === 'video') throw Error('HYA 不支持实时视频输入。');
    const faces = asset.kind === 'cubemap' ? CUBE_FACES.map(face => asset.faces[face]) : [asset.dataUrl];
    const ids = faces.map((uri, face) => {
      const id = `texture-${index}-${face}`;
      resources.push({id, type: 'image', uri, mimeType: uri.slice(5, uri.indexOf(';'))});
      return id;
    });
    return {id: textureIds.get(asset.id)!, dimension: asset.kind === 'cubemap' ? 'cube' as const : '2d' as const, resources: ids};
  });
  const component: AnimationShaderEffectComponent = {
    type: ANIMATION_SHADER_EFFECT_EXTENSION_ID, abi: 'frame-uniforms-v1', size: [options.width, options.height],
    position: [options.width / 2, options.height / 2], parameters: manifest.parameters.map(({keys,group,control,driver,repeat,...p})=>p), presets: manifest.presets, textures,
    passes: manifest.passes.map(pass => ({...pass, channels: pass.channels.map(channel => {
      if (channel.kind === 'none' || channel.kind === 'buffer') return channel;
      if (channel.kind === 'image' || channel.kind === 'cubemap') return {kind: 'texture' as const, texture: textureIds.get(channel.assetId)!};
      throw Error('HYA 不支持此通道：' + channel.kind);
    })})),
  };
  const controls=manifest.parameters.filter(p=>p.control||p.group).map(({slot,name,group,control,min,max})=>({slot,name,group,control,min,max}));
  const mime='application/vnd.haiyue.shader-controls+json';
  const data:NonNullable<AnimationDocument['resources']>[number][]=[...resources];
  if(metadata){
    const type='application/vnd.haiyue.shader-metadata+json';
    data.push({id:'shaderlab-metadata',type:'binary',mimeType:type,uri:encodeHyaDataUri(utf8Bytes(JSON.stringify(metadata)),type)});
  }
  if(controls.length)data.push({id:'shaderlab-controls',type:'binary',mimeType:mime,uri:encodeHyaDataUri(utf8Bytes(JSON.stringify({version:1,controls})),mime)});
  const document: AnimationDocument = {
    format: 'haiyue-animation', version: '1.0', name: original.name,
    canvas: {width: options.width, height: options.height, coordinateSystem: 'screen-y-down'},
    duration: options.duration, frameRate: 60, endBehavior: options.unlimited ? 'continue' : options.loop ? 'loop' : 'hold',
    resources: !includeProject ? data : [...data, {id: 'shaderlab-project', type: 'binary', mimeType: 'application/vnd.haiyue.shader-project+json', uri: encodeHyaDataUri(utf8Bytes(JSON.stringify(original)), 'application/vnd.haiyue.shader-project+json')}],
    extensionsUsed: [ANIMATION_SHADER_EFFECT_EXTENSION_ID], extensionsRequired: [ANIMATION_SHADER_EFFECT_EXTENSION_ID],
    nodes: [{id: 'shader-effect', name: original.name, components: [component]}], tracks: [],
  };
  const buffer = encodeAnimationBinary(document, createAnimationShaderParseOptions());
  if (buffer.byteLength > 64 * 1024 * 1024) throw Error('HYA 文件超过 64 MB，请减少素材。');
  return {bytes: new Uint8Array(buffer), filename: hyaFilename(original.name), mimeType: ANIMATION_MIME_TYPE, document};
}
