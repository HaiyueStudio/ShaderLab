import { parameterAnimation, floatLiteral, renderingParameters } from '../../shared/dist/domain/automation.js';
import { parameterData } from '../../shared/dist/domain/parameters.js';
import { maskComments, renameIdentifiers } from './wgslModules.js';
import type { RenderPassId, ShaderProject } from './model.js';
/** Standalone Shadertoy has neither the Studio parameter buffer nor live device inputs.
 * Append helpers after authored code so source line numbers remain stable. */
export function standaloneInputs(project: Readonly<ShaderProject>, id: RenderPassId, code: string, common: string) {
  const authored = maskComments(common + '\n' + code);
  const warnings: string[] = [],
    helpers: string[] = [],
    names: Record<string, string> = Object.create(null);
  let prefix = 'slStudio';
  while (authored.includes(prefix)) prefix += 'X';
  const used = (name: string) => new RegExp('\\b' + name + '\\b').test(authored);
  const missing: string[] = [];
  for (const name of ['iGyro', 'iOrientation', 'iAccelerometer', 'iAudioBands']) {
    if (!used(name)) continue;
    names[name] = prefix + name;
    helpers.push('var<private> ' + prefix + name + ': vec3f;');
    missing.push(name);
  }
  for (const name of ['audioFFT', 'audioWave']) {
    if (!used(name) || new RegExp('\\bfn\\s+' + name + '\\b').test(authored)) continue;
    helpers.push('fn ' + name + '(x:f32) -> f32 { return 0.0; }');
    missing.push(name);
  }
  if (missing.length) warnings.push('Shadertoy 缺少 ShaderLab 实时输入，以下读数按零值导出。' + missing.join('、'));
  if (used('iParams')) {
    const params = renderingParameters(project);
    const data = parameterData(params);
    const slot = prefix + 'Slots';
    names.iParams = slot;
    const entry = id === 'sound' ? 'mainSound' : 'mainImage';
    names[entry] = prefix + 'Entry';
    helpers.push('var<private> ' + slot + ': array<vec4f,8>;');
    const init = params.map(
      ({ slot: index }) =>
        slot +
        '[' +
        index +
        '] = vec4f(' +
        Array.from(data.subarray(index * 4, index * 4 + 4), floatLiteral).join(',') +
        ');',
    );
    init.push(renameIdentifiers(parameterAnimation(params), { iParams: slot }));
    const signature = id === 'sound' ? 'mainSound(i:i32,t:f32) -> vec2f' : 'mainImage(p:vec2f) -> vec4f';
    helpers.push(
      'fn ' +
        signature +
        ' {\n' +
        init.join('\n') +
        '\nreturn ' +
        names[entry] +
        (id === 'sound' ? '(i,t);' : '(p);') +
        '\n}',
    );
    warnings.push('已将当前参数值和关键帧写入 GLSL，Shadertoy 中没有 ShaderLab 参数面板。');
  }
  if (!helpers.length) return { code, common, warnings };
  return {
    code: renameIdentifiers(code, names) + '\n' + helpers.join('\n'),
    common: renameIdentifiers(common, names),
    warnings,
  };
}
