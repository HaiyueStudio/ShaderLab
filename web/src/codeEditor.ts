import {numericDrag,gesture} from './numericDrag.js';
import {previewFixes} from './fixPreview.js';
import {navigation,warnings} from './codeStructure.js'
import {completions,quickFixes} from './authoring.js';
import {mask,colorWidgets,helpTooltip} from './assist.js';
import {shaderCodeMenu} from './codeContextMenu.js';
import { basicSetup } from 'codemirror';
import { invertedEffects } from '@codemirror/commands';
import { EditorState, Prec, Compartment, StateField, StateEffect } from '@codemirror/state';
import { Decoration, WidgetType, type DecorationSet, EditorView, keymap, placeholder } from '@codemirror/view';
import { StreamLanguage, HighlightStyle, syntaxHighlighting, type StreamParser } from '@codemirror/language';
import { highlightCode, tags } from '@lezer/highlight';
import { setDiagnostics,linter,type Diagnostic } from '@codemirror/lint';
import { autocompletion } from '@codemirror/autocomplete';
import { t, onLocaleChange } from '../../shared/dist/views/i18n.js';
import type { CodeId, ShaderDiagnostic, ShaderLanguage } from './model.js';
import { detectShaderLanguage } from './sourceLanguage.js';
import { glslParser } from './glslLanguage.js';
import {typescriptParser} from './typescriptLanguage.js';
import {LANGUAGE_LABELS} from './model.js';
import { hlslParser } from './hlslLanguage.js';

export const BUILTINS = ['iResolution', 'iTime', 'iTimeDelta', 'iFrame', 'iFrameRate', 'iMouse', 'iPosition','iWorldPosition','iNormal','iUV','iCameraPosition','iViewDirection','mainVertex','iModelMatrix','iViewMatrix','iProjectionMatrix','iLocalPosition','iWorldNormal','iTangent','iBitangent','iUV1','iVertexColor','iMaterialID','iSubmeshID','iBoundsMin','iBoundsMax','iSceneDepth','iBackDepth','iScreenUV','iLightDirection','iLightColor','iHitDistance','iPreviousHitPosition','iHitVelocity','iHitPosition','iHover','iHitUV','iHitNormal','iVolumeRange','iVolumeRanges','iVolumeLayer','iVolumeLayerCount','iSteps','iGyro','iGesture','iAudioBands','iOrientation','iAccelerometer','audioFFT','audioWave', 'iDate', 'iSampleRate', 'iChannelResolution', 'iChannelTime', 'iParams', 'iChannel0', 'iChannel1', 'iChannel2', 'iChannel3', 'iSampler', 'channel0', 'channel1', 'channel2', 'channel3'];
const keywords = new Set('fn var let const override struct return if else for while loop continuing break continue switch case default discard enable requires diagnostic true false'.split(' '));
const types = /^(?:[fiub]32|f16|bool|vec[234][fhiu]?|mat[234]x[234][fh]?|array|ptr|atomic|sampler|texture_\w+)$/;
export const wgslParser: StreamParser<{ depth: number }> = {
  startState: () => ({ depth: 0 }),
  token(stream, state) {
    if (state.depth || stream.match('/*')) {
      if (!state.depth) state.depth = 1;
      while (!stream.eol()) { if (stream.match('/*')) state.depth++; else if (stream.match('*/')) { if (--state.depth === 0) break; } else stream.next(); }
      return 'comment';
    }
    if (stream.eatSpace()) return null;
    if (stream.match('//')) { stream.skipToEnd(); return 'comment'; }
    if (stream.match(/@\w+/)) return 'meta';
    if (stream.match(/(?:0x[\da-f]+(?:\.[\da-f]*)?(?:p[+-]?\d+)?|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)[fhiu]?/i)) return 'number';
    if (stream.match(/[A-Za-z_]\w*/)) { const token = stream.current(); return keywords.has(token) ? 'keyword' : types.test(token) ? 'typeName' : BUILTINS.includes(token) ? 'variableName.special' : stream.match(/^\s*\(/, false) ? 'variableName.function' : 'variableName'; }
    stream.next(); return 'operator';
  },
  languageData: { commentTokens: { line: '//', block: { open: '/*', close: '*/' } }, closeBrackets: { brackets: ['(', '[', '{'] } },
};
const wgslLanguage = StreamLanguage.define(wgslParser);
const colors = HighlightStyle.define([
  { tag: tags.keyword, color: '#c4a5fa' }, { tag: tags.typeName, color: '#8ad9cd' },
  { tag: tags.number, color: '#efbd85' }, { tag: tags.comment, color: '#697789', fontStyle: 'italic' },
  { tag: tags.special(tags.variableName), color: '#aee879' }, { tag: tags.function(tags.variableName), color: '#a6caff' },
  { tag: [tags.meta, tags.macroName], color: '#e6a0b5' }, { tag: tags.string, color: '#b5d68b' },
]);
export function highlightWgsl(source: string) {
  const fragment = document.createDocumentFragment();
  highlightCode(source, wgslLanguage.parser.parse(source), colors, (text, classes) => {
    if (!classes) return fragment.append(text);
    const span = document.createElement('span');
    span.className = classes;
    span.textContent = text;
    fragment.append(span);
  }, () => fragment.append('\n'));
  return fragment;
}
const editorTheme = EditorView.theme({ '&': { height: '100%', backgroundColor: '#13161d', color: '#d4dbe5', fontSize: '13px' }, '.cm-scroller': { fontFamily: '"Cascadia Code", "SFMono-Regular", Consolas, monospace', lineHeight: '1.85' }, '.cm-gutters': { backgroundColor: '#13161d', color: '#505d70', border: 'none' }, '.cm-activeLineGutter': { backgroundColor: '#202630', color: '#b5ef6b' }, '.cm-activeLine': { backgroundColor: '#1b202a80' }, '.cm-cursor': { borderLeftColor: '#b5ef6b' }, '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: '#354251' }, '.cm-content': { padding: '16px 0' }, '.cm-line': { padding: '0 20px' }, '.cm-tooltip': { backgroundColor: '#202630', color: '#d4dbe5', borderColor: '#3a4552' } }, { dark: true });
const languageEffect = StateEffect.define<ShaderLanguage>();
class InlineError extends WidgetType{
  constructor(readonly message:string){super();}
  override eq(other:InlineError){return other.message===this.message;}
  toDOM(){
    const label=document.createElement('span');
    label.className='cm-shader-error';label.title=this.message;
    label.textContent=this.message.split('\n')[0]!.slice(0,180);
    return label;
  }
}
const inlineMessages=StateEffect.define<DecorationSet>();
const errorWidgets=StateField.define<DecorationSet>({
  create:()=>Decoration.none,
  update(value,tr){
    for(const effect of tr.effects)if(effect.is(inlineMessages))return effect.value;
    return tr.docChanged?Decoration.none:value;
  },
  provide:field=>EditorView.decorations.from(field)
});
const languageState = StateField.define<ShaderLanguage>({ create: () => 'wgsl', update: (value, tr) => {
  for (const effect of tr.effects) if (effect.is(languageEffect)) value = effect.value;
  return value;
} });
const languageExtensions = (language: ShaderLanguage) => [
  language === 'typescript' ? StreamLanguage.define(typescriptParser) : language === 'hlsl'||language==='slang' ? StreamLanguage.define(hlslParser) : language === 'glsl' ? StreamLanguage.define(glslParser) : wgslLanguage,
  EditorView.contentAttributes.of({ 'aria-label': t('{language} 代码编辑器',{language:LANGUAGE_LABELS[language]}), spellcheck: 'false' }),
];
export class CodeEditor {
  readonly view: EditorView;
  project?:()=>Readonly<import('./model.js').ShaderProject>;
  find?:(mode:string)=>void;
  private pass: CodeId = 'image';
  private states = new Map<string, EditorState>();
  private readonly languageConfig = new Compartment();
  autoDetect = true;
  get language() { return this.view.state.field(languageState); }
  private replacing = false;
  private localeOff:()=>void;
  constructor(parent: HTMLElement, onChange: (pass: CodeId, code: string, language: ShaderLanguage,group?:boolean|number) => void, compile: () => void,private readonly history?:{undo():boolean;redo():boolean}) {
    // Split panes use slots. Mount styles in the actual DOM root, not the split's
    // composed ShadowRoot, whose styles cannot reach slotted editor descendants.
    this.view = new EditorView({ parent, root: parent.getRootNode() as Document | ShadowRoot, state: this.createState('', onChange, compile) });
    this.onChange = onChange; this.compile = compile;
    this.localeOff=onLocaleChange(()=>this.view.dispatch({effects:this.languageConfig.reconfigure(languageExtensions(this.language))}));
  }
  private readonly onChange: (pass: CodeId, code: string, language: ShaderLanguage,group?:boolean|number) => void;
  private readonly compile: () => void;
  private createState(code: string, onChange: (pass: CodeId, code: string, language: ShaderLanguage,group?:boolean|number) => void, compile: () => void, language: ShaderLanguage = 'wgsl') {
    return EditorState.create({ doc: code, extensions: [basicSetup,errorWidgets, languageState.init(() => language), this.languageConfig.of(languageExtensions(language)), syntaxHighlighting(colors), navigation,shaderCodeMenu(()=>this.language,()=>this.project?.(),()=>this.pass),
      invertedEffects.of(tr => tr.effects.some(effect => effect.is(languageEffect)) ? [
        languageEffect.of(tr.startState.field(languageState)),
        this.languageConfig.reconfigure(languageExtensions(tr.startState.field(languageState))),
      ] : []),
      EditorState.transactionExtender.of(tr => {
        if (!this.autoDetect || !tr.docChanged || !tr.isUserEvent('input.paste')) return null;
        const detected = detectShaderLanguage(tr.newDoc.toString(), tr.startState.field(languageState));
        return detected && detected !== tr.startState.field(languageState) ? { effects: [languageEffect.of(detected), this.languageConfig.reconfigure(languageExtensions(detected))] } : null;
      }),
      numericDrag,colorWidgets,helpTooltip,
      linter(view=>{
        const doc=view.state.doc.toString(),src=mask(doc),stack:number[]=[];
        const result:Diagnostic[]=quickFixes(doc,view.state.field(languageState)).map(f=>({
          from:Math.max(0,f.from-1),to:f.to,severity:'warning',message:f.message,
          actions:[{name:'预览修复',apply(v){if(v.state.doc.toString()===doc)previewFixes(v,v.state.field(languageState),f.from);}}]
        }));
        for(const m of src.matchAll(/[(){}\[\]]/g)){
          const at=m.index!,i='([{'.indexOf(m[0]);
          if(i>=0)stack.push(at);
          else if(stack.length&&'([{'.indexOf(src[stack.at(-1)!]!)===')]}'.indexOf(m[0]))stack.pop();
          else result.push({from:at,to:at+1,severity:'error',message:'括号不匹配'});
        }
        for(const at of stack.slice(-10))result.push({from:at,to:at+1,severity:'error',message:'括号未闭合'});
        return result.concat(warnings(view.state)).slice(0,60);
      },{delay:380}),
      autocompletion({ override: [context => { const member=context.matchBefore(/\w+\.\w*/);
        if(member&&!/^(gpu|Math)\./.test(member.text))return {from:member.from+member.text.indexOf('.')+1,options:completions(context.state.doc.toString(),context.pos,context.state.field(languageState),this.project?.(),this.pass)};
        const word = context.matchBefore(/(?:gpu\.|Math\.)?\w*/); return !word || word.from === word.to && !context.explicit ? null : { from: word.from, options: [...completions(context.state.doc.toString(),context.pos,context.state.field(languageState),this.project?.(),this.pass),...[...BUILTINS, ...(['hlsl','slang'].includes(context.state.field(languageState)) ? ['float2', 'float3', 'float4', 'float', 'int', 'mul', 'lerp', 'saturate', 'frac', 'Texture2D', 'SampleLevel'] : context.state.field(languageState)==='typescript'?['vec2f','vec3f','vec4f','number','function','gpu.add','gpu.sub','gpu.mul','gpu.div','Math.sin','Math.cos']:context.state.field(languageState) === 'glsl' ? ['vec2', 'vec3', 'vec4', 'float', 'int', 'texture', 'void', 'mix'] : ['vec2f', 'vec3f', 'vec4f', 'textureSampleLevel', 'mix']), 'mainImage', 'mainSound', 'sin', 'cos', 'tanh', 'smoothstep', 'length', 'normalize', 'dot'].map(label => ({ label, type: label.startsWith('i') ? 'variable' : 'function' }))] }; }] }),
      Prec.highest(keymap.of([...Object.entries({'Mod-Shift-f':'find',F12:'definition','Shift-F12':'refs',F2:'rename'}).map(([key,mode])=>({key,run:()=>{this.find?.(mode);return !!this.find;}})),{ key: 'Mod-Enter', run: () => { compile(); return true; } },{key:'Mod-z',run:()=>this.history?.undo()??false},{key:'Mod-Shift-z',run:()=>this.history?.redo()??false},{key:'Mod-y',run:()=>this.history?.redo()??false}])),
      EditorView.updateListener.of(update => { if (update.docChanged && !this.replacing) onChange(this.pass, update.state.doc.toString(), update.state.field(languageState),update.transactions[0]?.annotation(gesture)??update.transactions.every(tr=>tr.isUserEvent('input.type')||tr.isUserEvent('delete'))); }),
      editorTheme] });
  }
  show(pass: CodeId, code: string, language: ShaderLanguage = 'wgsl') {
    this.states.set(this.pass + ':' + this.language, this.view.state); this.pass = pass;
    let state = this.states.get(pass + ':' + language);
    if (!state || state.doc.toString() !== code) state = this.createState(code, this.onChange, this.compile, language);
    this.replacing = true; this.view.setState(state); this.replacing = false;
  }
  reset() { this.states.clear(); this.replacing = true; this.view.setState(this.createState('', this.onChange, this.compile)); this.replacing = false; }
  diagnostics(diagnostics: ShaderDiagnostic[]) {
    const relevant=diagnostics.filter(d=>d.pass===this.pass&&(d.language??'wgsl')===this.language);
    const errors=new Map<number,string>();
    for(const d of relevant)if(d.severity==='error'&&!errors.has(d.line)&&errors.size<40)errors.set(d.line,d.message);
    const lines=[...errors].map(([line,message])=>Decoration.widget({widget:new InlineError(message),side:1})
      .range(this.view.state.doc.line(Math.max(1,Math.min(line,this.view.state.doc.lines))).to));
    this.view.dispatch({effects:inlineMessages.of(Decoration.set(lines,true))});
    const suggestions=quickFixes(this.view.state.doc.toString(),this.language);
    this.view.dispatch(setDiagnostics(this.view.state, relevant.map(d => {
      const line = this.view.state.doc.line(Math.max(1, Math.min(this.view.state.doc.lines, d.line)));
      const from = Math.min(line.to, line.from + d.column - 1);
      const fix=suggestions.find(f=>f.from>=line.from&&f.from<=line.to);
      return { from, to: Math.min(line.to, from + 1), severity: d.severity, message: d.message,
        ...(fix?{actions:[{name:'预览修复',apply:()=>previewFixes(this.view,this.language,fix.from)}]}:{}) };
    })));
  }
  focusLine(line: number) { const position = this.view.state.doc.line(Math.max(1, Math.min(line, this.view.state.doc.lines))).from; this.view.dispatch({ selection: { anchor: position }, effects: EditorView.scrollIntoView(position, { y: 'center' }) }); this.view.focus(); }
  destroy() { this.localeOff();this.view.destroy(); }
}

export class GlslEditor {
  readonly view: EditorView;
  constructor(parent: HTMLElement, onChange: () => void, translate: () => void) {
    this.view = new EditorView({ parent, root: parent.getRootNode() as Document | ShadowRoot,
      state: EditorState.create({ extensions: [basicSetup, StreamLanguage.define(glslParser), syntaxHighlighting(colors), editorTheme, shaderCodeMenu(()=>'glsl'),
        placeholder('void mainImage(out vec4 fragColor, in vec2 fragCoord) { ... }'),
        EditorView.contentAttributes.of({ 'aria-label': 'Shadertoy GLSL 源码', spellcheck: 'false' }),
        Prec.highest(keymap.of([{ key: 'Mod-Enter', run: () => { translate(); return true; } }])),
        EditorView.updateListener.of(update => { if (update.docChanged) onChange(); }),
      ] }),
    });
  }
  get value() { return this.view.state.doc.toString(); }
  set value(code: string) { this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: code } }); }
  focus() { this.view.requestMeasure(); this.view.focus(); }
  destroy() { this.view.destroy(); }
}

export class WgslPreview {
  readonly view: EditorView;
  constructor(parent: HTMLElement, label = '转换后的 WGSL 代码', language: ShaderLanguage = 'wgsl') {
    this.view = new EditorView({ parent, root: parent.getRootNode() as Document | ShadowRoot,
      state: EditorState.create({ extensions: [basicSetup, language === 'typescript' ? StreamLanguage.define(typescriptParser) : language === 'hlsl'||language==='slang' ? StreamLanguage.define(hlslParser) : language === 'glsl' ? StreamLanguage.define(glslParser) : wgslLanguage, syntaxHighlighting(colors), editorTheme,
        EditorState.readOnly.of(true), EditorView.editable.of(false),
        EditorView.contentAttributes.of({ 'aria-label': label, tabindex: '0' }),
      ] }),
    });
  }
  show(code: string) { this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: code } }); }
  destroy() { this.view.destroy(); }
}
