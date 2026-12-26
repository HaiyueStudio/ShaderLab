import {
  COMMON_SOURCE_FIELDS,
  SOURCE_FIELDS,
  createProject,
  passOf,
  type ShaderProject,
  type CodeId,
  type ShaderLanguage,
} from './model.js';
import { refreshProjectSources } from './sourceProject.js';
import { wrapShader } from './shaders.js';
import type { HlslTranslator } from './hlslTypes.js';
import type { WgslTranslator } from './sourceCommon.js';

export function refactorCheck(hlsl: HlslTranslator, wgsl: WgslTranslator) {
  return async (project: Readonly<ShaderProject> | undefined, id: CodeId, language: ShaderLanguage, source: string) => {
    const copy: ShaderProject = project ? structuredClone(project) : createProject();
    copy.editorLanguages = { ...copy.editorLanguages, [id]: language };
    if (id === 'common') copy[COMMON_SOURCE_FIELDS[language]] = source;
    else {
      const target = passOf(copy, id);
      target[SOURCE_FIELDS[language]] = source;
      target.enabled = true;
    }
    const errors = await refreshProjectSources(copy, hlsl, wgsl);
    if (errors.length) throw Error(errors.map((e) => e.message).join('\n'));
    for (const pass of [...copy.passes, copy.sound]) {
      if (!pass.enabled || (id !== 'common' && id !== pass.id)) continue;
      const module = wrapShader(pass, copy.common, copy.parameters, 0, true);
      const checked = await wgsl(module.code, { validateModule: true });
      if (checked.code === null)
        throw Error(
          checked.diagnostics
            .map((d) => {
              const at = module.sourceLocation(d.line);
              return at.pass + ' ' + at.line + ' · ' + d.message;
            })
            .join('\n') || '着色器校验失败',
        );
    }
  };
}
