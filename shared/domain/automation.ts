import {
  withControl,
  type ControlKind,
  nextParameter,
  parameterData,
  validateParameters,
  type ShaderParameter,
} from './parameters.js';
import { codeTabs, type CodeId, type ShaderProject } from './model.js';
import { includesCommon, sourceOf } from './sourceLanguage.js';

export function animationSignature(parameters: readonly ShaderParameter[] = []) {
  return parameters
    .filter((p) => p.keys?.length || p.control || p.driver)
    .sort((a, b) => a.slot - b.slot)
    .map(({ slot, kind, keys, control,repeat,driver }) => ({ slot, kind, keys, control,...repeat&&{repeat},...driver&&{driver} }));
}

export function renderingParameters(project: Readonly<ShaderProject>) {
  const active = [...project.passes, project.sound].filter((p) => p.enabled);
  const common = active.some((p) => !includesCommon(sourceOf(project, p.id)));
  // Retain authored tab order so existing declarations keep their slot order.
  const sources = codeTabs(project)
    .filter((id) => (id === 'common' ? common : active.some((p) => p.id === id)))
    .map((pass) => ({ pass, code: sourceOf(project, pass) }));
  return annotatedParameters(sources, project.parameters ?? []);
}

/** Add missing declarations only. A later compile must not overwrite tuned values or move slots. */
export function annotatedParameters(
  sources: (string | { pass: CodeId; code: string })[],
  current: readonly ShaderParameter[],
) {
  const result = [...current];
  for (const source of sources) {
    const code = typeof source === 'string' ? source : source.code;
    for (const match of code.matchAll(
      /^[ \t]*\/\/[ \t]*@(slider|color|toggle|vec2|vec3|vec4|angle|direction|gradient|enum)[ \t]+(\S+)[ \t]+([^\r\n]+)/gm,
    )) {
      try {
        const [, tag, name, args] = match;
        if (result.some((p) => p.name === name)) continue;
        if (!['slider', 'color', 'toggle'].includes(tag!)) {
          result.push(
            ...withControl(result, tag as ControlKind, name!, args!.trim().split(/\s+/)).slice(result.length),
          );
          continue;
        }
        const kind = tag === 'slider' ? 'float' : tag === 'toggle' ? 'bool' : 'color';
        const param = nextParameter(result, kind),
          [a, b, c, d] = args!.trim().split(/\s+/);
        if (kind === 'bool' && !['false', 'true'].includes(a!)) throw Error('@toggle ' + name + ' true | false');
        const value = kind === 'float' ? Number(c) : kind === 'bool' ? a === 'true' : a!;
        result.push({
          ...param,
          name: name!,
          initial: value,
          value,
          ...(kind === 'float'
            ? { min: Number(a), max: Number(b), step: d ? Number(d) : (Number(b) - Number(a)) / 500 }
            : {}),
        });
        validateParameters(result, []);
      } catch (cause) {
        if (typeof source === 'string') throw cause;
        const line = code.slice(0, match.index).split('\n').length;
        const message = cause instanceof Error ? cause.message : String(cause);
        throw Object.assign(new Error(source.pass + ':' + line + ' ' + message), {
          diagnostics: [{ pass: source.pass, severity: 'error', line, column: 1, message }],
        });
      }
    }
  }
  return result;
}

// Compile each track into the frame wrapper. The GPU evaluates the same curve
// for offline rendering and for standalone HYA playback, including feedback.
export function floatLiteral(value: number) {
  if (!Number.isFinite(Math.fround(value))) throw Error('Invalid shader float');
  const str = String(value);
  return str + (/[.e]/i.test(str) ? 'f' : '.0f');
}
export function parameterAnimation(parameters: readonly ShaderParameter[] = []) {
  const statements: string[] = [];
  for (const p of parameters) {
    const keys = p.keys;
    if (!keys?.length) continue;
    const dest = 'iParams[' + p.slot + ']';
    const assignment = (index: number) => {
      const data = parameterData([{ ...p, value: keys[index]!.value }]);
      return 'vec4f(' + Array.from(data.subarray(p.slot * 4, p.slot * 4 + 4), floatLiteral).join(',') + ')';
    };
    let clock='iTime'
    if(p.repeat&&keys.length>1){
      const a=floatLiteral(keys[0]!.time),duration=floatLiteral(keys.at(-1)!.time-keys[0]!.time)
      const phase='max(0.0f,(iTime - '+a+')/'+duration+')'
      const u=p.repeat==='mirror'?'(1.0f-abs(2.0f*fract('+phase+'*0.5f)-1.0f))':'fract('+phase+')'
      clock='hyClock'+p.slot
      statements.push('let '+clock+' = '+a+' + '+duration+'*'+u+';')
    }
    statements.push(dest + ' = ' + assignment(0) + ';');
    for (let i = 1; i < keys.length; i++) {
      const a = keys[i - 1]!.time,
        b = keys[i]!.time;
      if (p.kind === 'bool' || p.control?.type === 'enum' || keys[i - 1]!.ease === 'hold')
        statements.push('if ('+clock+' >= ' + floatLiteral(b) + ') { ' + dest + ' = ' + assignment(i) + '; }');
      else {
        const fraction = 'clamp(('+clock+' - ' + floatLiteral(a) + ') / ' + floatLiteral(b - a) + ', 0.0, 1.0)';
        const curve = keys[i - 1]!.ease;
        if(curve==='bezier'){
          const [x,y,u,v]=(keys[i-1]!.curve??[.25,.1,.75,.9]).map(floatLiteral);
          const cubic=(a:string,b:string)=>'(3.0f*(1.0f-hyT)*(1.0f-hyT)*hyT*'+a+'+3.0f*(1.0f-hyT)*hyT*hyT*'+b+'+hyT*hyT*hyT)';
          statements.push('{ let hyX='+fraction+'; var hyLo=0.0f; var hyHi=1.0f; var hyT=hyX; if(hyX>0.0f && hyX<1.0f){for(var hyI=0;hyI<12;hyI++){hyT=(hyLo+hyHi)*0.5f;if('+cubic(x!,u!)+'<hyX){hyLo=hyT;}else{hyHi=hyT;}}} '+dest+' = mix('+dest+', '+assignment(i)+', '+cubic(y!,v!)+'); }');
          continue;
        }
        const f =
          curve === 'smooth'
            ? 'smoothstep(0.0f,1.0f,' + fraction + ')'
            : curve === 'in'
              ? '(' + fraction + '*' + fraction + ')'
              : curve === 'out'
                ? '(' + fraction + '*(2.0f-' + fraction + '))'
                : fraction;
        statements.push(dest + ' = mix(' + dest + ', ' + assignment(i) + ', ' + f + ');');
      }
    }
  }
  for(const {driver:d,slot} of parameters)if(d)
    statements.push('iParams['+slot+'].x = iParams['+d.slot+'].x * '+floatLiteral(d.gain)+' + '+floatLiteral(d.bias)+';')
  for (const { control, slot } of parameters) {
    if (!control || control.slots.length < 2 || control.type === 'gradient') continue;
    const refs = control.slots.map((n) => 'iParams[' + n + '].x');
    while (refs.length < 4) refs.push('0.0f');
    const dest = 'iParams[' + slot + ']';
    statements.push(dest + ' = vec4f(' + refs.join(',') + ');');
    if (control.type === 'direction') statements.push(dest + ' = ' + dest + ' / max(length(' + dest + '),0.00001f);');
  }
  return statements.join(' ');
}
