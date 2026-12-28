import { SHADER_LANGUAGES, SOURCE_FIELDS, COMMON_SOURCE_FIELDS, codeOf, codeTabs, createProject, LIMITS, PASS_IDS, PREVIEW_SCALES, passOf, revealCodeTab, validateProject, type CodeId, type ShaderLanguage, type ShaderProject, type ShaderDiagnostic } from '../domain/model.js';
import { cloneValue, equalData } from '../domain/values.js';
import { withFavorite } from '../domain/library.js';
import { languageOf, sourceOf, defaultGlsl, defaultHlsl } from '../domain/sourceLanguage.js';
import type { ShaderEnvironment, ShaderRequest, ShaderServices } from '../ports/services.js';
import { Cancellation } from './cancellation.js';
import { selectors, type ShaderAction, type ShaderApplicationState } from './state.js';
import {preferredSource} from '../domain/preferences.js';
import {SourceHistory,type SourceState} from './source-history.js';
import {animationSignature, renderingParameters} from '../domain/automation.js';
import {validateParameters,type ShaderParameter,type ParameterPreset} from '../domain/parameters.js';

export interface LanguageConversion {readonly session:string;readonly revision:number;readonly pass:CodeId;readonly from:ShaderLanguage;readonly to:ShaderLanguage;readonly before:string;readonly after:string}

/** One state owner for the existing editors and the future portable views. */
export class ShaderApplication {
  private current: ShaderApplicationState;
  private listeners = new Set<() => void>();
  private requests = new Set<Cancellation>();
  private compileRequest: Cancellation | undefined;
  private openRequest: Cancellation | undefined;
  private sequence = 0;
  private languageSequence = 0;
  private dead = false;
  private sourceHistory=new SourceHistory();
  private past:Readonly<ShaderProject>[]=[];
  private future:Readonly<ShaderProject>[]=[];
  private lastEdit:{pass:CodeId;time:number;group:boolean|number}|undefined;
  private replaying=false;
  canUndoProject(){return !!this.past.length;}
  canRedoProject(){return !!this.future.length;}
  replayProject(redo=false){
    const next=(redo?this.future:this.past).pop();
    if(!next)return false;
    (redo?this.past:this.future).push(this.current.project);
    this.lastEdit=undefined;this.sourceHistory.clear();this.replaying=true;
    try{
      const saved=this.savedProject
      const clean=saved&&(next===saved||equalData({...next,updatedAt:saved.updatedAt},saved))
      this.edit(clean?{...saved}:{...next,updatedAt:this.environment.clock.nowISO()});
      if(!codeTabs(next).includes(this.current.activePass))this.update({activePass:'image'});
      if(clean)this.markSaved();
    }finally{this.replaying=false}
    return true;
  }
  private lastDraft: Pick<ShaderRequest,'session'|'revision'|'activePass'> | undefined;
  private pendingConversion:LanguageConversion|undefined;private savedProject:Readonly<ShaderProject>|undefined;
  private writes: Promise<unknown> = Promise.resolve();
  private services: Partial<Pick<ShaderServices, 'projects' | 'preview' | 'convertSource'>> = {};

  constructor(readonly environment: ShaderEnvironment, project = createProject('Untitled shader', environment)) {
    this.current = { project: validateProject(project), session: environment.ids.next(), revision: 1, savedRevision: 0,
      activePass: 'image', route: 'gallery', pane: 'preview', playing: true,
      save: { status: 'idle' },draft:{status:'idle'}, compile: { status: 'idle', diagnostics: [] } };
  }
  get state(): ShaderApplicationState { return this.current; }
  get disposed() { return this.dead; }
  canUndoSource(pass=this.current.activePass){return this.sourceHistory.canUndo(pass);}
  canRedoSource(pass=this.current.activePass){return this.sourceHistory.canRedo(pass);}
  private draftGeneration=0;
  markModified(){this.draftGeneration++;this.savedProject=undefined;this.lastDraft=undefined;this.update({savedRevision:0});}
  /** Mirror a committed library change without marking any source edits as saved. */
  syncFavorite(id: string, favorite: boolean) {
    if (this.dead || this.current.project.id !== id) return;
    // Gallery favorites are out-of-band metadata, shared by every revision.
    this.past=this.past.map(v=>withFavorite(v,favorite));
    this.future=this.future.map(v=>withFavorite(v,favorite));
    if (this.savedProject) this.savedProject = withFavorite(this.savedProject, favorite);
    this.update({project: withFavorite(this.current.project, favorite)});
  }
  restoreSnapshot(project:ShaderProject){const value=validateProject(project);this.sourceHistory.clear();this.replace(value);}
  undoSource(pass=this.current.activePass){return this.replaySource(pass,false);}
  redoSource(pass=this.current.activePass){return this.replaySource(pass,true);}
  private replaySource(pass:CodeId,redo:boolean){
    const current=this.sourceState(pass);
    const next=redo?this.sourceHistory.redo(pass,current):this.sourceHistory.undo(pass,current);if(!next)return false;
    // History is captured from validated sources. Copy only the edited branch.
    const previous = this.current.project;
    const project = {...previous, updatedAt:this.environment.clock.nowISO(),
      editorLanguages:{...previous.editorLanguages, [pass]:next.language}};
    if (pass === 'sound') project.sound = {...project.sound};
    else if (pass !== 'common') project.passes = project.passes.map(p => p.id === pass ? {...p} : p);
    const target = pass === 'common' ? project : passOf(project,pass);
    const fields = pass === 'common' ? COMMON_SOURCE_FIELDS : SOURCE_FIELDS;
    for (const language of SHADER_LANGUAGES) {
      const value = next.variants?.[language], field = fields[language];
      if (value === undefined) Reflect.deleteProperty(target, field);
      else Reflect.set(target, field, value);
    }
    this.edit(project);
    const canonical = (p:Readonly<ShaderProject>) => ({...p,updatedAt:'',tabs:codeTabs(p),
      editorLanguages:['common','sound',...PASS_IDS].map(id=>languageOf(p,id as CodeId))});
    if (this.savedProject && equalData(canonical(this.savedProject),canonical(project))) this.markSaved();
    return true;
  }
  private sourceState(pass:CodeId):SourceState{const p=this.current.project,target=pass==='common'?p:passOf(p as ShaderProject,pass),fields=pass==='common'?COMMON_SOURCE_FIELDS:SOURCE_FIELDS;return {source:sourceOf(p,pass),language:languageOf(p,pass),variants:Object.fromEntries(SHADER_LANGUAGES.flatMap(language=>{const source=(target as unknown as Record<string,unknown>)[fields[language]];return typeof source==='string'?[[language,source]]:[];}))};}

  connect(services: Partial<Pick<ShaderServices, 'projects' | 'preview' | 'convertSource'>>) { this.assertLive(); this.services = { ...this.services, ...services }; }
  subscribe(listener: () => void) {
    this.assertLive(); this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  select<T>(selector: (state: ShaderApplicationState) => T, listener: (value: T) => void, equal = Object.is) {
    let value = selector(this.current);
    return this.subscribe(() => { const next = selector(this.current); if (!equal(value, next)) { value = next; listener(next); } });
  }
  snapshot(): ShaderProject { return cloneValue(this.current.project); }

  /** Capture a render/export request before an async compile. The only
   * acceptable revision change is that compile publishing its own annotations. */
  renderingSnapshot() {
    const {project, session, revision} = this.current;
    const snapshot = this.snapshot(), previous = snapshot.parameters ?? [];
    const declared = renderingParameters(snapshot);
    const added = declared.length !== previous.length;
    if (added) snapshot.parameters = declared;
    const matches = () => {
      const state = this.current;
      if (session !== state.session) return false;
      return state.revision === revision || (added && state.revision === revision + 1 &&
        state.project.passes === project.passes && state.project.sound === project.sound &&
        state.compile.acceptedRevision === state.revision && equalData(state.project.parameters, declared));
    };
    return {snapshot, matches};
  }
  configureParameters(parameters:ShaderParameter[],presets=this.current.project.parameterPresets??[]){
    validateParameters(parameters,presets);
    const compiled = selectors.compiled(this.current);
    const recompile = !equalData(animationSignature(this.current.project.parameters), animationSignature(parameters));
    this.edit({...this.current.project,parameters:cloneValue(parameters),parameterPresets:cloneValue(presets),updatedAt:this.environment.clock.nowISO()});
    if(compiled && !recompile)this.acknowledgeCompiled(this.current.revision);
    return { recompile };
  }
  private assertLive() { if (this.dead) throw new Error('编辑会话已关闭。'); }
  private update(patch: Partial<ShaderApplicationState>) {
    this.current = { ...this.current, ...patch };
    for (const listener of [...this.listeners]) { if (this.dead) break; if (this.listeners.has(listener)) listener(); }
  }
  private edit(project: ShaderProject,pass?:CodeId,group:boolean|number=false) {
    // Project branches are immutable between revisions. Avoid copying binary asset strings per keystroke.
    if(!this.replaying){
      const time=Date.parse(this.environment.clock.nowISO());
      if(!group||!pass||this.lastEdit?.pass!==pass||this.lastEdit.group!==group||(group===true&&time-this.lastEdit.time>600)){
        this.past.push(this.current.project);
        if(this.past.length>60)this.past.shift();
      }
      this.lastEdit=pass?{pass,time,group}:undefined;this.future=[];
    }
    this.assertLive(); this.compileRequest?.abort(); this.openRequest?.abort();
    this.update({ project, revision: this.current.revision + 1,draft:{status:'idle'},
      compile: { ...this.current.compile, status: 'idle' } });
  }
  replace(project: ShaderProject) { this.edit(validateProject(project)); }
  change(change: (project: ShaderProject) => void) {
    this.assertLive(); const next = this.snapshot(); change(next);
    next.updatedAt = this.environment.clock.nowISO(); this.replace(next);
  }
  markSaved(revision = this.current.revision, session = this.current.session,project?:Readonly<ShaderProject>) {
    if (this.dead || session !== this.current.session) return;
    if(project)this.savedProject=project;else if(revision===this.current.revision)this.savedProject=this.current.project;
    this.update({ savedRevision: Math.max(this.current.savedRevision, Math.min(revision, this.current.revision)) });
  }
  /** Metadata-only runtime changes (sound volume/duration) preserve a valid graph. */
  acknowledgeCompiled(revision: number) {
    if (!this.dead && revision === this.current.revision)
      this.update({ compile: { ...this.current.compile, status: 'ready', acceptedRevision: revision } });
  }
  setSource(pass: CodeId, source: string, language: ShaderLanguage,group:boolean|number=false) {
    this.assertLive();
    if (!['common', 'sound', ...PASS_IDS].includes(pass)) throw new Error('Pass 不存在。');
    if (typeof source !== 'string' || source.length > LIMITS.code) throw new Error('单个 Pass 代码不能超过 100 KB。');
    if (!SHADER_LANGUAGES.includes(language)) throw new Error('不支持的代码语言。');
    const previous = this.current.project;
    if (sourceOf(previous, pass) === source && languageOf(previous, pass) === language) return;
    this.sourceHistory.push(pass,this.sourceState(pass),group,Date.parse(this.environment.clock.nowISO()));
    // Preserve immutable asset identities: typing must not copy 48 MB projects.
    const next = { ...previous, editorLanguages: { ...previous.editorLanguages, [pass]: language }, updatedAt: this.environment.clock.nowISO() };
    revealCodeTab(next, pass);
    if (pass === 'common') next[COMMON_SOURCE_FIELDS[language]]=source;
    else {
      const target = { ...passOf(next, pass), [SOURCE_FIELDS[language]]: source };
      if (target.id === 'sound') next.sound = target;
      else next.passes = next.passes.map(item => item.id === pass ? target : item);
    }
    this.edit(next,pass,group);
  }
  /** Legacy automation code.set deliberately removes alternate authoring sources. */
  setCode(pass: CodeId, code: string) {
    if (codeOf(this.current.project, pass) === code) return;
    if (typeof code !== 'string' || code.length > LIMITS.code) throw new Error('单个 Pass 代码不能超过 100 KB。');
    this.change(project => {
      project.editorLanguages = { ...project.editorLanguages, [pass]: 'wgsl' }; revealCodeTab(project, pass);
      if (pass === 'common') { project.common = code; delete project.commonGlsl; delete project.commonHlsl;delete project.commonTypescript;delete project.commonSlang; }
      else { const target = passOf(project, pass); target.code = code; delete target.glsl; delete target.hlsl;delete target.typescript;delete target.slang; }
    });
  }
  /** Explicit recovery of an older draft; UI language selection uses conversion. */
  restoreLanguageDraft(pass: CodeId, language: ShaderLanguage) {
    if (languageOf(this.current.project, pass) === language) return;
    const project = this.current.project;
    const source=(pass==='common'?project[COMMON_SOURCE_FIELDS[language]]:passOf(project as ShaderProject,pass)[SOURCE_FIELDS[language]])??(language==='hlsl'?defaultHlsl(pass):language==='glsl'?defaultGlsl(pass):preferredSource(pass,language));
    this.setSource(pass, source, language);
  }
  /** Convert the captured revision, then commit source and language together. */
  async prepareLanguageConversion(pass:CodeId,language:ShaderLanguage):Promise<LanguageConversion|null>{
    this.assertLive();
    if (!SHADER_LANGUAGES.includes(language)) throw new Error('不支持的代码语言。');
    const sequence = ++this.languageSequence;
    if (languageOf(this.current.project, pass) === language) return null;
    if (!this.services.convertSource) throw new Error('代码转换服务尚未就绪。');
    const { session, revision } = this.current;
    const code = await this.services.convertSource(this.snapshot(), pass, language);
    if (this.dead || sequence !== this.languageSequence || session !== this.current.session) return null;
    if (revision !== this.current.revision) throw new Error('转换期间代码或工程已更改，请重新选择语言。');
    return this.pendingConversion={session,revision,pass,from:languageOf(this.current.project,pass),to:language,before:sourceOf(this.current.project,pass),after:code};
  }
  async checkpoint(){
    if(!this.services.projects?.checkpoint)return;
    const {context,signal}=this.request(),snapshot=this.snapshot();
    try{await this.enqueue(()=>this.owns(context,true)?this.services.projects!.checkpoint!(snapshot,{...context,activePass:this.current.activePass,reason:'edit'}):Promise.resolve());}
    finally{this.requests.delete(signal);}
    if(!this.owns(context,true))throw Error('创建检查点时作品已修改');
  }
  async applyLanguageConversion(plan:LanguageConversion):Promise<boolean>{
    this.assertLive();if(this.pendingConversion!==plan||plan.session!==this.current.session)return false;
    if(plan.revision!==this.current.revision)throw Error('预览后代码或工程已修改，请重新转换。');
    if(this.services.projects?.checkpoint){
      const {context,signal}=this.request(),snapshot=this.snapshot();
      try{await this.enqueue(()=>this.owns(context,true)?this.services.projects!.checkpoint!(snapshot,{...context,activePass:plan.pass}):Promise.resolve());}
      finally{this.requests.delete(signal);}
      if(!this.owns(context,true)||this.pendingConversion!==plan)throw Error('保存转换检查点期间作品已修改，请重新转换。');
    }
    this.pendingConversion=undefined;this.setSource(plan.pass,plan.after,plan.to);
    return true;
  }
  cancelLanguageConversion(plan?:LanguageConversion){if(plan&&this.pendingConversion!==plan)return;this.pendingConversion=undefined;++this.languageSequence;}
  async switchLanguage(pass:CodeId,language:ShaderLanguage):Promise<boolean>{const plan=await this.prepareLanguageConversion(pass,language);return plan?this.applyLanguageConversion(plan):false;}
  dispatch(action: ShaderAction): void | Promise<boolean> {
    if (action.type === 'session.dispose') { this.dispose(); return; }
    this.assertLive();
    switch (action.type) {
      case 'project.open': {
        const project = validateProject(action.project);
        // Session changes cannot cancel a captured recovery write of the old
        // dirty work. The write queue orders it before the next session's draft.
        if(this.current.route==='editor'&&this.current.revision!==this.current.savedRevision&&this.services.projects&&!this.hasDraft(this.current)){
          const snapshot=this.snapshot(),context:ShaderRequest={session:this.current.session,revision:this.current.revision,activePass:this.current.activePass,request:++this.sequence,signal:new Cancellation()};
          const projects = this.services.projects;
          void this.enqueue(()=>this.writeDraft(projects,snapshot,context)).catch(error=>{
            if (!this.dead) projects.onDraftError?.(error);
          });
        }
        if (action.fork) { project.id = this.environment.ids.next(); project.updatedAt = this.environment.clock.nowISO(); }
        const session = this.environment.ids.next();
        this.past=[];this.future=[];this.lastEdit=undefined;this.sourceHistory.clear();this.pendingConversion=undefined;this.savedProject=action.fork?undefined:project;
        this.cancelRequests();
        this.update({ project, session, revision: this.current.revision + 1, savedRevision: this.current.revision + 1,
          activePass: 'image', route: 'editor', pane: 'preview', save: { status: 'idle' },draft:{status:'idle'}, compile: { status: 'idle', diagnostics: [] } });
        return;
      }
      case 'project.rename': if (action.name !== this.current.project.name) this.change(p => { p.name = action.name; }); return;
      case 'source.edit': this.setSource(action.pass, action.source, action.language); return;
      case 'preview.scale': {
        if (action.value === this.current.project.preview.scale) return;
        if (!(PREVIEW_SCALES as readonly number[]).includes(action.value)) throw new Error('预览设置无效。');
        const updatedAt = this.environment.clock.nowISO();
        if (typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt))) throw new Error('保存日期无效。');
        // The owned project is already valid. Scaling cannot alter its asset or
        // pass graph; keep those immutable branches instead of cloning and
        // revalidating all shader sources/textures on every picker operation.
        const previous = this.current.project;
        this.edit({ ...previous, preview: { ...previous.preview, scale: action.value }, updatedAt });
        return;
      }
      case 'preview.mode': if (action.mode !== this.current.project.preview.mode || action.mesh !== this.current.project.preview.mesh) this.change(p => { p.preview.mode = action.mode; p.preview.mesh = action.mesh; }); return;
      case 'pass.select':
        if (!codeTabs(this.current.project).includes(action.pass)) throw new Error('页签尚未添加。');
        if (action.pass !== this.current.activePass) this.update({ activePass: action.pass }); return;
      case 'pass.add':
        if (!codeTabs(this.current.project).includes(action.pass) || (action.pass !== 'common' && !passOf(this.current.project as ShaderProject, action.pass).enabled))
          this.change(p => { revealCodeTab(p, action.pass); if (action.pass !== 'common') passOf(p, action.pass).enabled = true; });
        this.dispatch({ type: 'pass.select', pass: action.pass }); return;
      case 'pass.enable': this.change(p => {
        if (action.pass === 'image' && !action.enabled) throw new Error('Image 必须启用。');
        revealCodeTab(p, action.pass); passOf(p, action.pass).enabled = action.enabled;
        if (!action.enabled) for (const pass of p.passes) pass.channels = pass.channels.map(c => c.kind === 'buffer' && c.pass === action.pass ? { kind: 'none' } : c);
      }); return;
      case 'channel.set':
        if (!Number.isInteger(action.index) || action.index < 0 || action.index > 3) throw new Error('通道索引必须为 0–3。');
        this.change(p => {
          revealCodeTab(p, action.pass);
          if (action.channel.kind === 'buffer') { revealCodeTab(p, action.channel.pass); passOf(p, action.channel.pass).enabled = true; }
          if (action.channel.kind === 'camera') {
            const facing = action.channel.facing;
            for (const pass of p.passes) for (const channel of pass.channels) if (channel.kind === 'camera') channel.facing = facing;
          }
          passOf(p, action.pass).channels[action.index] = cloneValue(action.channel);
        }); return;
      case 'preview.play': this.preview().play(action.value); this.update({ playing: action.value }); return;
      case 'preview.step': this.preview().step(); this.update({ playing: false }); return;
      case 'preview.reset': this.preview().reset(); return;
      case 'pane.select': if (action.pane !== this.current.pane) this.update({ pane: action.pane }); return;
      case 'route.select': if (action.route !== this.current.route) this.update({ route: action.route }); return;
      case 'compile.request': return this.compile();
      case 'save.request': return this.save();
      case 'draft.request': return this.saveDraft();
      case 'project.pick': return this.pick();
    }
  }
  private preview() { if (!this.services.preview) throw new Error('GPU 尚未就绪；请先打开编辑页。'); return this.services.preview; }
  private projects() { if (!this.services.projects) throw new Error('工程存储尚未连接。'); return this.services.projects; }
  private request() {
    const signal = new Cancellation(); this.requests.add(signal);
    const context: ShaderRequest = { session: this.current.session, revision: this.current.revision,
      activePass: this.current.activePass, request: ++this.sequence, signal };
    return { signal, context };
  }
  private owns(context: ShaderRequest, revision = false) {
    return !this.dead && !context.signal.aborted && context.session === this.current.session && (!revision || context.revision === this.current.revision);
  }
  async compile(): Promise<boolean> { return (await this.prepareCompilation()).commit(); }
  /** Two phases also serve EditorPlatform's synchronous transaction commit/rollback. */
  async prepareCompilation(): Promise<{ commit(): boolean; release(): void }> {
    this.assertLive(); const preview = this.preview();
    this.compileRequest?.abort(); const { context, signal } = this.request(); this.compileRequest = signal;
    let declared:ShaderParameter[]|undefined;
    this.update({ compile: { ...this.current.compile, status: 'compiling', request: context.request } });
    let unsubscribe = () => {};
    let handle: string | undefined, diagnostics: readonly ShaderDiagnostic[] = [], finished = false;
    const release = () => {
      if (finished) return; finished = true; unsubscribe();
      if (handle !== undefined) preview.release(handle);
      this.requests.delete(signal); if (this.compileRequest === signal) this.compileRequest = undefined;
    };
    try {
      const {snapshot}=this.renderingSnapshot();
      if (snapshot.parameters && snapshot.parameters.length !== this.current.project.parameters?.length) {
        declared = cloneValue(snapshot.parameters);
      }
      const result = await preview.prepare(snapshot, context); handle = result.handle; diagnostics = result.diagnostics;
    } catch (error) { diagnostics = diagnosticErrors(error, context.activePass); }
    unsubscribe = signal.onAbort(release);
    return {
      release: () => {
        if (!finished && this.owns(context, true) && this.current.compile.request === context.request)
          this.update({ compile: { ...this.current.compile, status: 'idle' } });
        signal.abort(); release();
      },
      commit: () => {
        if (finished) return false;
        try {
          if (!this.owns(context, true)) return false;
          if (handle === undefined || diagnostics.some(d => d.severity === 'error')) {
            this.update({ compile: { ...this.current.compile, status: 'failed', diagnostics } }); return false;
          }
          preview.commit(handle, context); handle = undefined;
          preview.play(this.current.playing);
          // Publish new annotation slots only after an accepted compile. A failed
          // or cancelled preview must not mutate the document or invalidate a save.
          const added=declared!==undefined;
          const revision=context.revision+(added?1:0);
          this.update({
            ...(added?{project:{...this.current.project,parameters:declared!,updatedAt:this.environment.clock.nowISO()},revision,draft:{status:'idle' as const}}:{}),
            compile:{status:'ready',request:context.request,acceptedRevision:revision,diagnostics}
          });
          return true;
        } catch (error) {
          if (this.owns(context, true)) this.update({ compile: { ...this.current.compile, status: 'failed', diagnostics: diagnosticErrors(error, context.activePass) } });
          return false;
        } finally { release(); }
      },
    };
  }
  private enqueue<T>(operation: () => Promise<T>) {
    const job = this.writes.then(operation, operation); this.writes = job.catch(() => {}); return job;
  }
  whenWritesSettled() { return this.writes; }
  private hasDraft(key: Pick<ShaderRequest,'session'|'revision'|'activePass'>) {
    return this.lastDraft?.session === key.session && this.lastDraft.revision === key.revision
      && this.lastDraft.activePass === key.activePass;
  }
  private async writeDraft(projects: ShaderServices['projects'], snapshot: ShaderProject, context: ShaderRequest) {
    // Recheck inside the queue: a previous write may have completed while waiting.
    if (this.hasDraft(context)) return;
    // Edits to external scene assets can invalidate a draft without changing the source revision.
    const generation = this.draftGeneration;
    await projects.saveDraft(snapshot,context);
    if (generation !== this.draftGeneration) return;
    const {session,revision,activePass} = context;
    this.lastDraft = {session,revision,activePass};
  }
  async save(): Promise<boolean> {
    this.assertLive(); const projects = this.projects(), snapshot = this.snapshot(), { context, signal } = this.request();
    const generation=this.draftGeneration;
    this.update({ save: { status: 'saving', request: context.request } });
    try {
      const saved = await this.enqueue(() => this.owns(context) ? projects.save(snapshot, context) : Promise.resolve('cancelled' as const));
      if (!this.owns(context)) return false;
      if (saved === 'saved') {
        this.lastDraft = undefined;
        // Attaching a new recording frame during IO does not change the source revision.
        if(generation===this.draftGeneration)this.markSaved(context.revision, context.session,snapshot);
      }
      if (this.current.save.request === context.request) this.update({ save: { status: 'idle' } });
      return saved === 'saved';
    } catch (error) {
      if (!this.owns(context)) return false;
      if (this.current.save.request === context.request) this.update({ save: { status: 'failed', request: context.request, error: String(error) } });
      throw error;
    } finally { this.requests.delete(signal); }
  }
  async saveDraft(): Promise<boolean> {
    this.assertLive(); const projects = this.projects(), snapshot = this.snapshot(), { context, signal } = this.request();
    this.update({draft:{status:'saving',request:context.request}});
    try {
      const saved=await this.enqueue(async () => { if (!this.owns(context)) return false; await this.writeDraft(projects,snapshot,context); return this.owns(context); });
      if(saved&&this.current.draft.request===context.request)this.update({draft:{status:context.revision===this.current.revision?'saved':'idle',revision:context.revision}});return saved;
    } catch (error) { if (!this.owns(context)) return false;if(this.current.draft.request===context.request)this.update({draft:{status:'failed',error:String(error)}});throw error; }
    finally { this.requests.delete(signal); }
  }
  async pick(fork = false): Promise<boolean> {
    this.assertLive(); const projects = this.projects(); this.openRequest?.abort();
    const { context, signal } = this.request(); this.openRequest = signal;
    try {
      const project = await projects.open(context);
      if (!project || !this.owns(context, true)) return false;
      this.dispatch({ type: 'project.open', project, fork }); return true;
    } catch (error) { if (!this.owns(context, true)) return false; throw error; }
    finally { this.requests.delete(signal); if (this.openRequest === signal) this.openRequest = undefined; }
  }
  private cancelRequests() { for (const signal of this.requests) signal.abort(); this.requests.clear(); }
  dispose() { if (this.dead) return; this.dead = true; this.cancelRequests(); this.listeners.clear(); }
}

function diagnosticErrors(error: unknown, pass: CodeId): readonly ShaderDiagnostic[] {
  if (error && typeof error === 'object' && 'diagnostics' in error && Array.isArray(error.diagnostics)) return error.diagnostics;
  return [{ pass, severity: 'error', message: String(error), line: 1, column: 1 }];
}
export { selectors };
