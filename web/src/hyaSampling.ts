import type { ShaderPass } from './model.js';
// HYA v1 binds a single sampler. Encode independent 2D address modes in WGSL.
export function hyaSampling(code: string, pass: ShaderPass, cube: readonly string[]) {
  pass.sampling?.forEach((cfg, i) => {
    if (!cfg || cube[i] === 'cube') return;
    const fn = 'hyRead' + i,
      tex = 'iChannel' + i;
    const address =
      cfg.wrap === 'repeat'
        ? '((p % n)+n)%n'
        : cfg.wrap === 'mirror-repeat'
          ? 'n-vec2i(1)-abs(((p % (2*n)+2*n)%(2*n))-n)-select(vec2i(0),vec2i(-1),((p % (2*n)+2*n)%(2*n))<n)'
          : 'clamp(p,vec2i(0),n-vec2i(1))';
    code = code.replace(
      new RegExp('\\btextureSample(Level)?\\s*\\(\\s*' + tex + '\\s*,\\s*iSampler\\s*,', 'g'),
      (_, level) => fn + (level ? 'Level' : '') + '(',
    );
    const sample =
      cfg.filter === 'nearest'
        ? 'return ' + fn + 'Tap(vec2i(floor(v)),n);'
        : 'let q=v-vec2f(0.5);let p=vec2i(floor(q));let f=fract(q);return mix(mix(' +
          fn +
          'Tap(p,n),' +
          fn +
          'Tap(p+vec2i(1,0),n),f.x),mix(' +
          fn +
          'Tap(p+vec2i(0,1),n),' +
          fn +
          'Tap(p+vec2i(1),n),f.x),f.y);';
    code +=
      '\nfn ' +
      fn +
      'Tap(p:vec2i,n:vec2i)->vec4f{return textureLoad(' +
      tex +
      ',' +
      address +
      ',0);}\nfn ' +
      fn +
      '(uv:vec2f)->vec4f{let n=vec2i(textureDimensions(' +
      tex +
      ',0));let v=uv*vec2f(n);' +
      sample +
      '}\nfn ' +
      fn +
      'Level(uv:vec2f,level:f32)->vec4f{return ' +
      fn +
      '(uv);}\n';
  });
  return code;
}
