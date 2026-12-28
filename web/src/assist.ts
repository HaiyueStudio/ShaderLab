import { snippetCompletion, type Completion } from '@codemirror/autocomplete';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  hoverTooltip,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { codeTabs, type CodeId, type ShaderProject, type ShaderLanguage } from './model.js';
import { sourceOf } from './sourceLanguage.js';

export const signatures: Record<string, string> = {
  mix: 'mix(a, b, t) · a × (1 − t) + b × t',
  smoothstep: 'smoothstep(edge0, edge1, x) → 0…1',
  step: 'step(edge, x) → 0 | 1',
  normalize: 'normalize(v) · v / length(v)',
  length: 'length(v) · √dot(v, v)',
  dot: 'dot(a, b) · Σ aᵢ bᵢ',
  cross: 'cross(a, b) → vec3',
  sin: 'sin(angle) · radians',
  cos: 'cos(angle) · radians',
  fract: 'fract(x) · x − floor(x)',
  clamp: 'clamp(x, min, max)',
  reflect: 'reflect(I, N) · I − 2 × dot(N,I) × N',
  textureSampleLevel: 'textureSampleLevel(texture, sampler, uv, lod)',
  iTime: 'iTime · seconds',
  iAudioBands: 'iAudioBands.xyz · bass, mid, treble [0,1]',
  audioFFT: 'audioFFT(x) · spectrum amplitude · x = 0…1',
  audioWave: 'audioWave(x) · waveform [-1,1] · x = 0…1',
  iAccelerometer: 'iAccelerometer.xyz · linear acceleration (m/s²)',
  iGesture: 'iGesture.xyz · pinch scale, angle (rad), pressure',
  iOrientation: 'iOrientation.xyz · beta, gamma, alpha (rad)',
  iGyro: 'iGyro.xyz · angular velocity (rad/s) · zero if unavailable',
  iMouse: 'iMouse.xy · cursor | zw · press origin',
  iResolution: 'iResolution.xy · width, height (px)',
};
// Preserve source offsets, including inside nested WGSL block comments.
export function mask(code: string) {
  const token = /\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\*/g;
  const delimiter = /\/\*|\*\//g;
  const parts: string[] = [];
  let start = 0;
  for (let hit; (hit = token.exec(code));) {
    if (hit[0] === '/*') {
      delimiter.lastIndex = token.lastIndex;
      let depth = 1;
      while (depth) {
        const edge = delimiter.exec(code);
        if (!edge) break;
        depth += edge[0] === '/*' ? 1 : -1;
      }
      token.lastIndex = depth ? code.length : delimiter.lastIndex;
    }
    parts.push(code.slice(start, hit.index), code.slice(hit.index, token.lastIndex).replace(/[^\n]/g, ' '));
    start = token.lastIndex;
  }
  return parts.join('') + code.slice(start);
}
export function symbols(code: string) {
  const source = mask(code),
    out: { label: string; at: number; detail: string; type: string }[] = [];
  const pattern =
    /\b(fn|function|struct|const(?!\s+\w+\s+\w+)|var|let|override|void|(?:bool|int|uint|float|double|half)(?:[234](?:x[234])?)?|[biud]?vec[234][fiuh]?|mat[234](?:x[234][fh]?)?|[fiu]32|f16)\s+(?:<[^>\n]+>\s*)?([A-Za-z_]\w*)|([a-zA-Z_]\w*)\s*:\s*(?:vec[234]\w*|[fiu]32|bool|number)\b/g;
  for (const m of source.matchAll(pattern)) {
    const label = m[2] ?? m[3]!,
      at = m.index! + (m[2] ? m[0].lastIndexOf(label) : 0),
      detail = source
        .slice(m.index!)
        .split(/[;{\n]/, 1)[0]!
        .trim()
        .slice(0, 150);
    out.push({
      label,
      at,
      detail,
      type:
        m[1] === 'struct'
          ? 'class'
          : source
                .slice(at + label.length)
                .trimStart()
                .startsWith('(')
            ? 'function'
            : 'variable',
    });
  }
  return out;
}
export function suggestions(
  doc: string,
  language: ShaderLanguage,
  project?: Readonly<ShaderProject>,
  id: CodeId = 'image',
  declarations: Completion[] = symbols(doc),
  common?: Completion[],
): Completion[] {
  const result: Completion[] = declarations;
  if (project) {
    if (id !== 'common') {
      result.push(...(common ?? symbols(sourceOf(project, 'common'))));
      const pass = id === 'sound' ? project.sound : project.passes.find((p) => p.id === id);
      pass?.channels.forEach((c, i) =>
        result.push({
          label: 'iChannel' + i,
          type: 'variable',
          boost: 5,
          detail:
            'assetId' in c
              ? (project.assets.find((a) => a.id === c.assetId)?.name ?? c.assetId)
              : c.kind === 'buffer'
                ? c.pass
                : c.kind === 'builtin'
                  ? c.texture
                  : c.kind,
        }),
      );
    }
    project.parameters?.forEach((p) =>
      result.push({
        label: 'iParams[' + p.slot + ']' + (p.kind === 'color' ? '.rgb' : '.x'),
        detail: p.name + ' · ' + p.value,
        type: 'property',
        boost: 6,
      }),
    );
  }
  if (language === 'wgsl' || language === 'glsl') {
    const wgsl = language === 'wgsl';
    result.push(
      snippetCompletion(wgsl ? 'let uv = fragCoord / iResolution.xy;' : 'vec2 uv = fragCoord / iResolution.xy;', {
        label: 'uv',
        type: 'snippet',
      }),
      snippetCompletion(
        wgsl ? 'for (var i = 0; i < ${8}; i++) {\n\t${}\n}' : 'for (int i = 0; i < ${8}; ++i) {\n\t${}\n}',
        { label: 'for', type: 'snippet' },
      ),
    );
  }
  return result;
}
class Swatch extends WidgetType {
  constructor(
    readonly start: number,
    readonly value: string,
    readonly text: string,
  ) {
    super();
  }
  eq(other: Swatch) {
    return this.start === other.start && this.text === other.text;
  }
  toDOM(view: EditorView) {
    const input = document.createElement('input');
    input.type = 'color';
    input.className = 'shader-color';
    input.value = this.value;
    input.ariaLabel = this.value;
    input.title = this.value + ' · 编辑 RGB，保留透明度';
    input.onchange = () => {
      const to = this.start + this.text.length;
      if (view.state.doc.sliceString(this.start, to) !== this.text) return;
      const insert = this.text.startsWith('#')
        ? input.value
        : input.value
            .slice(1)
            .match(/../g)!
            .map(
              (v, i) =>
                (parseInt(v, 16) / 255).toFixed(4) + (this.text.split(',')[i]!.trim().match(/[fh]$/)?.[0] ?? ''),
            )
            .join(', ');
      view.dispatch({ changes: { from: this.start, to, insert }, userEvent: 'input.color' });
    };
    return input;
  }
}
export function literalColors(doc: string) {
  const source = mask(doc),
    marks: { start: number; text: string; value: string }[] = [];
  const number = String.raw`(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[fh]?`;
  const re = new RegExp(
    String.raw`\b(?:vec[34](?:[fh]|\s*<\s*f(?:16|32)\s*>)?|(?:float|half)[34])\s*\(\s*(${number}\s*,\s*${number}\s*,\s*${number})(?=\s*[,)])`,
    'g',
  );
  for (const m of source.matchAll(re)) {
    const text = m[1]!,
      start = m.index + m[0].indexOf(text);
    if (doc.slice(start, start + text.length) !== text) continue;
    const values = text.split(',').map((x) => parseFloat(x));
    if (values.some((x) => x > 1)) continue;
    marks.push({
      text,
      start,
      value:
        '#' +
        values
          .map((x) =>
            Math.round(x * 255)
              .toString(16)
              .padStart(2, '0'),
          )
          .join(''),
    });
  }
  for (const m of doc.matchAll(/#[\da-fA-F]{6}\b/g)) marks.push({ start: m.index, text: m[0], value: m[0] });
  return marks;
}
function swatches(view: EditorView) {
  const marks = [];
  if (!view.state.readOnly)
    for (const { from, to } of view.visibleRanges) {
      for (const m of literalColors(view.state.doc.sliceString(from, to))) {
        const start = from + m.start;
        marks.push(Decoration.widget({ widget: new Swatch(start, m.value, m.text), side: -1 }).range(start));
      }
    }
  return Decoration.set(marks, true);
}
export const colorWidgets = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = swatches(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged) this.decorations = swatches(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);
export const helpTooltip = hoverTooltip((view, pos) => {
  const word = view.state.wordAt(pos);
  if (!word) return null;
  const name = view.state.sliceDoc(word.from, word.to),
    text = Object.hasOwn(signatures, name)
      ? signatures[name]
      : symbols(view.state.doc.toString()).find((v) => v.label === name)?.detail;
  if (!text) return null;
  return {
    pos: word.from,
    end: word.to,
    create: () => {
      const dom = document.createElement('code');
      dom.textContent = text;
      dom.style.padding = '6px';
      return { dom };
    },
  };
});
export const isIdentifier = (s: string) => /^[A-Za-z_]\w*$/.test(s);
export function matches(project: Readonly<ShaderProject>, query: string, identifiers: boolean) {
  const hits: { pass: CodeId; at: number; line: number; definition: boolean }[] = [];
  if (!query || (identifiers && !isIdentifier(query))) return hits;
  for (const pass of codeTabs(project)) {
    const code = sourceOf(project, pass),
      source = identifiers ? mask(code) : code;
    const defs = new Set(symbols(code).map((s) => s.at));
    let line = 1,
      prev = 0;
    for (let at = source.indexOf(query); at >= 0; at = source.indexOf(query, at + query.length)) {
      if (identifiers && (/\w/.test(source[at - 1] ?? '') || /\w/.test(source[at + query.length] ?? ''))) continue;
      line += source.slice(prev, at).split('\n').length - 1;
      prev = at;
      hits.push({ pass, at, line, definition: defs.has(at) });
    }
  }
  return hits;
}
