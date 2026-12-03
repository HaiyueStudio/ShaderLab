import {portableExportIssues, type PortableTarget} from '../../shared/dist/domain/engineExport.js';
import {parameterData} from '../../shared/dist/domain/parameters.js';
import {PASS_LABELS, passOf, validateProject, type ShaderProject} from './model.js';
import {resolveChannelBindings} from './channelBindings.js';
import {refreshProjectSources} from './sourceProject.js';
import {hlslAuthoringWgsl} from './hlslAuthoring.js';
import {requireTranslation, type WgslTranslator} from './sourceCommon.js';
import {declarations, maskComments} from './wgslModules.js';
import type {HlslTranslator} from './hlslTypes.js';
import {threeFiles, godotFiles, unityFiles} from './portableEngineTargets.js';
import {browserEngineFiles} from './portableBrowserEngines.js';

export type EngineFiles = Record<string, string | Uint8Array>;

export interface PortableManifest {
  format: 'haiyue-shader-effect';
  version: 1;
  target: PortableTarget;
  name: string;
  shader: string;
  channels: (string | null)[];
  parameters: NonNullable<ShaderProject['parameters']>;
  presets: NonNullable<ShaderProject['parameterPresets']>;
  parameterVectors: number[][];
  width: number;
  height: number;
}

function imageFile(dataUrl: string) {
  const capture = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!capture) throw Error('Invalid exported image');
  const base64 = capture[2]!.replace(/=+$/, '');
  if (base64.length % 4 === 1) throw Error('Invalid base64 image');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const bytes = new Uint8Array(Math.floor(base64.length * 6 / 8));
  let value = 0, bits = 0, index = 0;
  for (const character of base64) {
    value = (value << 6) | alphabet.indexOf(character);
    bits += 6;
    if (bits >= 8) bytes[index++] = value >>> (bits -= 8);
  }
  return {bytes, extension: capture[1] === 'jpeg' ? 'jpg' : capture[1]!};
}

/** Export the active Image and Common, without reading a stale retained language draft. */
export async function createPortableEnginePackage(
  project: ShaderProject, target: PortableTarget, hlsl: HlslTranslator,
  wgsl: WgslTranslator, builtin: (id: string) => Promise<string>
) {
  const original = validateProject(project);
  const issues = portableExportIssues(original, target);
  if (issues.length) throw Error(issues.map(issue =>
    issue.location + ': ' + (issue.input ?? (issue.reason === 'webp' ? 'Use PNG or JPEG for Unity' : 'Only Image can be exported'))
  ).join('\n'));

  const snapshot = validateProject(original);
  const diagnostics = await refreshProjectSources(snapshot, hlsl, wgsl);
  if (diagnostics.length) throw Error(diagnostics.map(d => `${PASS_LABELS[d.pass]} ${d.line}:${d.column} ${d.message}`).join('\n'));

  const pass = passOf(snapshot, 'image');
  const bindings = resolveChannelBindings(pass, snapshot.common);
  if (bindings.diagnostics.some(d => d.severity === 'error')) {
    throw Error(bindings.diagnostics.map(d => d.message).join('\n'));
  }
  const cube = bindings.dimensions.indexOf('cube');
  if (cube >= 0) throw Error('Image · iChannel' + cube + ': cubemap is unsupported for this export target');

  const linkedHlsl = pass.code.startsWith('// @haiyue-hlsl-module\n');
  const authored = linkedHlsl ? hlslAuthoringWgsl(pass.code) : pass.code;
  const source = requireTranslation(await wgsl(authored, {
    entryPoint: 'image', channels: pass.channels, common: linkedHlsl ? '' : snapshot.common,
    ...(target === 'unity' ? {target: 'hlsl'} : target === 'godot' ? {glslDialect: 'godot'} : {})
  }));
  if (target === 'godot') {
    const mutableGlobal = declarations(source, 'glsl').find(decl => {
      const code = maskComments(decl.text).trim();
      return !/^(const|struct)\b/.test(code) && !/^[\w\s]+\([^{};]*\)\s*\{/.test(code);
    });
    if (mutableGlobal) throw Error('Godot: mutable global `' + mutableGlobal.name + '` is unsupported. Keep shader state local or pass it to helper functions.');
  }

  const assets: EngineFiles = {};
  const channels: PortableManifest['channels'] = [];
  const paths = new Map<string, string>();
  for (const channel of pass.channels) {
    if (channel.kind !== 'image' && channel.kind !== 'builtin') {
      channels.push(null);
      continue;
    }
    const key = channel.kind === 'builtin' ? 'builtin:' + channel.texture : channel.assetId;
    let file = paths.get(key);
    if (!file) {
      const asset = channel.kind === 'image' ? snapshot.assets.find(a => a.id === channel.assetId) : undefined;
      const data = channel.kind === 'builtin' ? await builtin(channel.texture) : asset?.kind === 'cubemap' ? undefined : asset?.dataUrl;
      if (!data) throw Error('Missing texture for Image · iChannel' + channels.length);
      const {bytes, extension} = imageFile(data);
      file = 'textures/texture-' + paths.size + '.' + extension;
      paths.set(key, file);
      assets[file] = bytes;
    }
    channels.push(file);
  }

  const values = parameterData(original.parameters);
  const manifest: PortableManifest = {
    format: 'haiyue-shader-effect', version: 1, target, name: original.name,
    shader: target === 'unity' ? 'Effect.shader' : target === 'godot' ? 'effect.gdshader' : 'effect.frag.glsl',
    channels, parameters: original.parameters ?? [], presets: original.parameterPresets ?? [],
    parameterVectors: Array.from({length: 8}, (_, slot) => Array.from(values.slice(slot * 4, slot * 4 + 4))),
    width: 768, height: 432
  };
  const folder = 'shaderlab/sl-' + original.id;
  const targetFiles = target === 'three' ? threeFiles(source, manifest) : target === 'godot' ? godotFiles(source, manifest, folder) :
    target === 'unity' ? unityFiles(source, manifest, folder) : browserEngineFiles(source, manifest, target);
  const {'README.md': readme, ...sources} = targetFiles;
  const contents: EngineFiles = {...assets, ...sources, 'manifest.json': JSON.stringify(manifest, null, 2)};
  const prefix = target === 'godot' ? folder + '/' : target === 'unity' ? 'Assets/' + folder + '/' : '';
  const files: EngineFiles = Object.fromEntries(Object.entries(contents).map(([name, data]) => [prefix + name, data]));
  files['project.hyshader'] = JSON.stringify(original, null, 2);
  files['README.md'] = readme;
  return {manifest, files};
}
