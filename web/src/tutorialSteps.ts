import { code, bufferSources } from '../../shared/dist/domain/tutorials/tutorialSources.js';
import { advancedById } from '../../shared/dist/domain/tutorials/advanced.js';
import { passOf, type ShaderProject } from './model.js';

// Expose intermediate values from the actual lesson shader, retaining its helpers and bindings.
type Pair = [string, string];
const uv = 'vec3f(fragCoord/iResolution.xy,0.0)',
  value = 'vec3f(value)';
const field: Pair = ['vec3f(0.5+d*0.6)', 'vec3f(fill)'];
const masks: Pair = ['vec3f(coverage(a),coverage(b),0.0)', 'vec3f(fill)'];
const volume: Pair = ['vec3f(max(segment.y-segment.x,0.0)/2.0)', 'vec3f(volume.a)'];
const exterior = 'vec3f(abs(d))';
const variables = 'vec3f(0.5+d*0.6)';
const corners = (count: number, radius: number) => {
  const angle = '1.5707963+round((atan2(p.y,p.x)-1.5707963)*' + count + '.0/6.2831853)*6.2831853/' + count + '.0';
  return 'vec3f(coverage(length(p-' + radius + '*vec2f(cos(' + angle + '),sin(' + angle + ')))-0.04))';
};
const steps: Record<string, Pair> = {
  pixels: [uv, 'vec3f(0.12,0.0,0.0)'],
  coordinates: ['vec3f(uv.x)', 'vec3f(uv,0.0)'],
  color: ['select(background,foreground,uv.x>0.5)', 'vec3f(uv.x)'],
  functions: ['vec3f(d+0.5)', 'vec3f(hard)'],
  circle: ['vec3f(0.5+d)', 'vec3f(fill)'],
  ellipse: ['vec3f(abs(q),0.0)', 'vec3f(fill)'],
  segments: ['vec3f(coverage(abs(dot(p-a,normalize(vec2f(a.y-b.y,b.x-a.x))))-0.015))', 'vec3f(line)'],
  curves: ['vec3f(angle/6.283185+0.5)', 'vec3f(flower)'],
  sdf: ['vec3f(0.5+d)', 'vec3f(boundary)'],
  'circle-distance': ['vec3f(abs(d))', 'vec3f(max(connector,marker))'],
  'plane-distance': ['vec3f(normal*0.5+0.5,0.0)', 'vec3f(0.5+d)'],
  primitives: ['vec3f(abs(p),0.0)', 'vec3f(max(d,0.0),-min(d,0.0),0.0)'],
  'rounded-box': ['vec3f(coverage(sdBox(p,vec2f(0.65,0.38))-0.15))', 'vec3f(fill)'],
  'capsule-distance': ['vec3f(d+0.18)', variables],
  'triangle-distance': [corners(3, 0.7), exterior],
  'polygon-distance': [corners(6, 0.65), exterior],
  'star-distance': ['vec3f(coverage(min(length(p-starVertex(0)),length(p-starVertex(1)))-0.04))', exterior],
  'ellipse-distance': ['vec3f(coverage(abs(length(p/vec2f(0.75,0.32))-1.0)-0.02))', exterior],
  'arc-distance': ['vec3f(abs(length(p)-0.52))', 'vec3f(d+0.07)'],
  transforms: ['vec3f(abs(p-vec2f(0.2,0.05)),0.0)', 'vec3f(abs(local),0.0)'],
  boolean: masks,
  intersection: masks,
  difference: ['vec3f(coverage(-b))', 'vec3f(fill)'],
  smooth: ['vec3f(coverage(min(a,b)))', 'vec3f(abs(min(a,b)-d)*12.0)'],
  patterns: ['vec3f(fract(p/period),0.0)', 'vec3f(abs(local)*3.0,0.0)'],
  noise: ['vec3f(fract(x))', value],
  'noise-1d-linear': ['vec3f(lattice1(i32(floor(x))))', value],
  'noise-1d-smooth': ['vec3f(fract(x))', value],
  'noise-2d': ['vec3f(cell)', 'vec3f(noise2(q))'],
  'noise-fbm': ['vec3f(noise2(p*3.0))', 'vec3f(noise2(p*6.0+vec2f(7.3,2.9))*0.5)'],
  'noise-heightmap': ['vec3f(h)', 'color'],
  'noise-3d': ['vec3f(lattice3(vec3i(floor(vec3f(p*3.0,z)))))', value],
  'noise-fbm3d': ['vec3f(noise3(q))', 'vec3f(fbm3(q))'],
  warp: ['vec3f(0.5+0.5*sin(p.x*20.0))', 'vec3f(field,0.0)'],
  rays: [uv, 'vec3f(p*0.5+0.5,0.0)'],
  sdf3d: field,
  march: ['vec3f(hitInfo.y/80.0)', 'vec3f(select(0.0,1.0,hitInfo.x>0.0))'],
  'sphere-distance': [
    'vec3f(0.5+length(p-vec2f(-0.62,-0.12))-0.53)',
    'vec3f(0.5+min(length(p-vec2f(-0.62,-0.12))-0.53,p.y+0.7))',
  ],
  'box-distance-3d': ['vec3f(abs(p),0.0)', 'vec3f(length(max(abs(p)-0.35,vec2f(0.0))))'],
  'torus-distance': ['vec3f(length(p))', 'vec3f(abs(length(p)-0.37))'],
  'cylinder-distance': [
    'vec3f(abs(p)-vec2f(0.17,0.43)+0.5,0.0)',
    'vec3f(length(max(abs(p)-vec2f(0.17,0.43),vec2f(0.0))))',
  ],
  'extrusion-distance': ['vec3f(0.5+sdPolygon(p,6,0.34))', 'vec3f(0.5+max(sdPolygon(p,6,0.34),abs(p.x)-0.13))'],
  'volume-sphere': volume,
  'volume-box': volume,
  'volume-march': volume,
  'voxel-height': [
    'vec3f(terrainHeight(floor(p*16.0)+0.5)/24.0)',
    'vec3f(select(0.0,1.0-hit.distance/110.0,hit.distance>=0.0))',
  ],
  'voxel-caves': [
    'vec3f(terrainHeight(floor(p*16.0)+0.5)/24.0)',
    'vec3f(select(0.0,1.0,occupied(vec3i(vec2i(floor(p*12.0+vec2f(0.0,12.0))),0))))',
  ],
  animation: ['vec3f(coverage(a))', 'vec3f(coverage(b))'],
  textures: ['vec3f(uv,0.0)', 'picture'],
  'mouse-position': ['vec3f(abs(p-center),0.0)', 'vec3f(mask)'],
  'mouse-drag': ['vec3f(start)', 'vec3f(line)'],
  'keyboard-held': ['vec3f(keyState(37u,0u),keyState(39u,0u),0.0)', 'vec3f(keyDirection()*0.5+0.5,0.0)'],
  'keyboard-toggle': ['vec3f(held)', 'vec3f(pressed)'],
  'keyboard-movement': ['vec3f(state.xy*0.5+0.5,0.0)', 'vec3f(mask)'],
  interaction: ['vec3f(mask)', 'vec3f(tile/16.0,0.0)'],
  feedback: ['fresh', 'old*decay+fresh*0.1'],
  scene: ['vec3f(abs(ro)/4.0)', 'rd*0.5+0.5'],
  performance: ['vec3f(effort)', 'vec3f(effort,1.0-effort,0.2)'],
};
// These values are local to the ray hit branch.
const surface: Record<string, Pair> = {
  normals: ['vec3f(abs(n.x))', 'vec3f(abs(n.y))'],
  lighting: ['vec3f(diffuse)', 'vec3f(specular)'],
  shadows: ['vec3f(diffuse)', 'vec3f(visibility)'],
  occlusion: ['abs(n)', 'vec3f(ambientOcclusion(hit+n*0.002,n))'],
  reflection: ['direction*0.5+0.5', 'environment(direction)'],
  atmosphere: ['vec3f(hitInfo.x/10.0)', 'vec3f(exp(-0.12*hitInfo.x))'],
  glow: ['vec3f(emission)', 'vec3f(0.12,1.8,1.2)*emission'],
};
// Select the calculation being taught, independently of the expression used to visualize it.
type Focus = string | [from: string, through: string];
const firstFocus: Record<string, Focus> = {
  functions: 'let d =',
  'keyboard-toggle': 'let held =',
  'keyboard-movement': ['var position =', 'if (iFrame>0)'],
  interaction: 'if (iMouse.z>0.0)',
};
const secondFocus: Record<string, Focus> = {
  functions: 'let hard =',
  circle: ['let aa =', 'return 1.0 - smoothstep'],
  ellipse: ['let f = dot', 'let fill ='],
  segments: 'let t = clamp',
  sdf: 'let boundary =',
  'rounded-box': 'return sdBox(',
  boolean: 'let d = min',
  intersection: 'let d = max',
  difference: 'let d = max',
  noise: 'let value = lattice1',
  'noise-1d-linear': 'let value = noise1',
  'noise-1d-smooth': 'let value = noise1',
  'noise-heightmap': ['var color = mix', 'smoothstep(0.4,0.43,h)'],
  'noise-3d': 'return mix(z0,z1,u.z)',
  sdf3d: ['let d = sceneDistance', 'let fill ='],
  'mouse-position': 'if (abs(iMouse.z)',
  'mouse-drag': 'let line = coverage',
  'keyboard-toggle': 'let pressed =',
  'keyboard-movement': ['position += keyDirection', 'position = clamp'],
  'param-slots': 'let mask =',
  'workflow-debug': 'let mask =',
  'workflow-hya': 'let mask =',
};
const finalFocus: Record<string, Focus> = {
  coordinates: 'let p =',
  color: 'let color = mix',
  functions: ['let aa =', 'let mask ='],
  circle: 'let ring =',
  ellipse: 'let outline =',
  segments: 'return length(p - (a + t * ab))',
  curves: ['let flower =', 'let line ='],
  sdf: 'let band =',
  'circle-distance': 'let closest =',
  'plane-distance': ['let normal =', 'let d ='],
  primitives: ['let q = abs', 'return outside'],
  'rounded-box': 'let d = sdRoundBox',
  'capsule-distance': 'let t = clamp',
  'triangle-distance': 'return select(nearest',
  'polygon-distance': 'let a = radius',
  'star-distance': ['let crossing =', 'inside = !inside'],
  'ellipse-distance': ['let a = axes', 'nearest = min'],
  'arc-distance': 'return length(p - closest)',
  transforms: 'let d = scale',
  boolean: ['let a = sdRoundBox', 'let d = min'],
  intersection: ['let a = sdRoundBox', 'let d = max'],
  difference: ['let a = sdRoundBox', 'let d = max'],
  smooth: ['let h = clamp', 'return mix(b, a'],
  patterns: ['let row =', 'let local ='],
  noise: ['let value = lattice1', 'let d = p.y'],
  'noise-1d-linear': 'return mix(lattice1',
  'noise-1d-smooth': 'return mix(lattice1',
  'noise-2d': 'let value = select',
  'noise-fbm': 'return sum/weight',
  'noise-heightmap': 'let contour =',
  'noise-3d': 'let value = noise3',
  'noise-fbm3d': 'let value = select',
  warp: ['let q = p+', 'let bands ='],
  rays: 'let rayDirection =',
  sdf3d: 'let d = sceneDistance',
  march: 'return vec2f(t,f32(queries))',
  'sphere-distance': ['var d = min', 'd = min(d,'],
  'box-distance-3d': 'return length(max(q,vec3f',
  'torus-distance': 'return length(vec2f(length',
  'cylinder-distance': ['let q = vec2f(length', 'return length(max(q,vec2f'],
  'extrusion-distance': ['let q = vec2f(d2', 'return length(max(q,vec2f'],
  normals: 'color = n*',
  'volume-sphere': 'var color = volume',
  'volume-box': ['let rd = toVolumeLocal', 'let segment ='],
  'volume-march': ['accumulated +=', 'transmittance *='],
  'voxel-height': 'let light = max(dot(hit.normal',
  'voxel-caves': 'return noise3(p*',
  lighting: 'color = base*',
  shadows: 'color = base*',
  occlusion: 'color *= ambientOcclusion',
  reflection: ['let fresnel =', 'color = mix(color,environment'],
  animation: 'let b = sdCircle',
  textures: ['let mask =', 'let picture ='],
  'mouse-position': ['let uv =', 'var color = mix'],
  'mouse-drag': 'let accent = select',
  'keyboard-held': 'center += keyDirection',
  'keyboard-toggle': 'let toggled =',
  'keyboard-movement': ['let state = channel1', 'let center = state'],
  interaction: 'let tile =',
  atmosphere: 'color = mix(color,vec3f(0.14',
  glow: 'color = color/',
  scene: 'let rd = normalize(forward',
  performance: 'let effort =',
};

export function sourceExcerpt(source: string, focus: Focus) {
  const [from, through] = typeof focus === 'string' ? [focus, focus] : focus;
  const first = source.indexOf(from);
  const last = source.indexOf(through, first);
  if (first < 0 || last < 0) throw Error('教程代码片段与示例不匹配 · ' + from + ' … ' + through);
  const end = source.indexOf('\n', last);
  return source.slice(source.lastIndexOf('\n', first) + 1, end < 0 ? undefined : end).trim();
}

export function lessonStep(original: ShaderProject, id: string, index: number) {
  const project = structuredClone(original);
  const result = stepSource(id, index);
  passOf(project, result.pass).code = result.source;
  return { project, line: result.line };
}
export function stepSource(id: string, index: number) {
  const pass = id === 'feedback' ? 'buffer-a' : 'image';
  let source = pass === 'buffer-a' ? bufferSources[id]! : code[id]!;
  const last = source.lastIndexOf('return vec4f(');
  let line = source.slice(last).split('\n')[0]!;
  if (index < 2) {
    const expression = (surface[id] ?? steps[id] ?? advancedById.get(id)?.views)![index];
    if (surface[id]) {
      const end = source.lastIndexOf('}', last);
      line = 'color = ' + expression + ';';
      source = source.slice(0, end) + '  ' + line + '\n  ' + source.slice(end);
    } else {
      const end = source.indexOf(';', last);
      line = 'return vec4f(' + expression + ',1.0);';
      source = source.slice(0, last) + line + source.slice(end + 1);
    }
  }
  const focus = [firstFocus, secondFocus, finalFocus][index]?.[id];
  const focusPass = id === 'keyboard-movement' && index < 2 ? 'buffer-a' : pass;
  if (focus) line = sourceExcerpt(focusPass === pass ? source : bufferSources[id]!, focus);
  return { pass, source, line, focusPass } as const;
}
