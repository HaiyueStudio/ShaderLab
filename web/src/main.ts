import {studioExtra,withStudioLock} from './studioExtras.js';
import {workspaceTabs} from './workspaceTabs.js';
import {diagnosticLesson} from './lessonChallenge.js';
import {configureLinker} from './sourceLinker.js';
import { icon } from './icons.js';
import {SHADER_LANGUAGES,LANGUAGE_LABELS,type ShaderLanguage as SupportedShaderLanguage} from './model.js';
import {createSourceConverter} from './sourceConversion.js';
import {normalizeExtendedSources} from './extendedSources.js';
import {receiveProject} from '../../shared/dist/domain/library.js';
import {installProductTools,installLibraryFilters,libraryCardActions,showExampleContribution} from './productTools.js';
import {installCreationTools} from './creationTools.js';
import {decodeShare} from '../../shared/dist/domain/sharing.js';
import {PracticePage} from './practicePage.js';
import {installCommands,compileDelay} from './commandPanel.js';
import {storagePanel} from './storagePanel.js';
import {createRecoveryUI} from './recovery.js';
import { mountWebSharedEditor } from './platform/shared-editor.js';
import {installWorkbench} from './workbench.js';
import { preferences } from './preferences.js';
import { initializeSettings } from './settings.js';
import {loadWebExamples} from './exampleCatalog.js';
import {exampleUpdatedAt,type CatalogExample} from '../../shared/dist/domain/exampleCatalog.js';
import {localizeText as L, t, onLocaleChange, getLocale } from '../../shared/dist/views/i18n.js';
import { preferredProject, preferredSource } from '../../shared/dist/domain/preferences.js';
import { spatialMode,withSpatialMode } from './spatialShader.js';
import { spatialExamples,spatialLessons } from './spatialExamples.js';
import {parseScene} from './sceneSnapshot.js';
import { configureModelLoader,loadModelFiles } from './modelLoader.js';
import { readMesh } from './meshTools.js';
import { shaderPreviewModes } from '../../shared/dist/views/presentation.js';
import { saveIndicator, saveMessage } from '../../shared/dist/views/editor-controller.js';
import type {} from '@haiyue/editor-app-kit';
import type { HYToast } from '@haiyue/ui/toast';
import type { HYSelect, HYCheckbox, HYDropdown, HYDropdownSelectDetail, HYNotification } from '@haiyue/ui';
import { initializeUI } from './ui.js';
import { ShaderWorkspace } from './workspace.js';
import { ShaderRuntime } from './runtime.js';
import type { BufferPreview } from './bufferPreviews.js';
import { CodeEditor, GlslEditor, WgslPreview } from './codeEditor.js';
import { GalleryStore } from './storage.js';
import { SaveConflict, summarizeWork, type ArchivedWorkSummary } from '../../shared/dist/application/project-archive.js';
import { captureThumbnail } from '../../shared/dist/application/project-thumbnail.js';
import { examples } from './examples.js';
import { createGalleryPreview, previewProject } from './examplePreview.js';
import { createProject, codeOf, codeTabs, passOf, parseProject, PASS_IDS, PASS_LABELS, PREVIEW_SCALES, LIMITS, channelTypes, type CodeId, type ShaderLanguage, type PassId, type PreviewMode, type PreviewMesh, type PreviewScale, type ShaderProject } from './model.js';
import { BUILTIN_TEXTURES, type BuiltinTextureId } from './builtinTextures.js';
import { TutorialPage } from './tutorialPage.js';
import { findTutorial } from './tutorialContent.js';
import { createCubeUploader } from './cubeUpload.js';
import { createChannelPicker, type ChannelTarget } from './channelPicker.js';
import type { HYInput } from '@haiyue/ui/input';
import { ShaderGalleryCard } from './galleryCard.js';
import { ShaderChannelCard } from './channelCard.js';
import { languageOf, sourceOf } from './sourceLanguage.js';
import { projectTranslationOptions } from './glslProject.js';
import { translateHlsl } from './hlsl.js';
import { configureRefactorCheck } from './codeStructure.js';
import { refactorCheck } from './refactorCheck.js';
import { projectHlslOptions } from './sourceProject.js';
import { translateGlsl } from './glsl.js';
import { translateWgsl } from './wgsl.js';
import { externalCommon, glslCommon } from './sourceCommon.js';
import { exportShadertoy, exportShadertoyPass } from './shadertoyExport.js';

configureLinker(new URL('./sourceWorker.js',import.meta.url));
configureModelLoader(new URL('./modelWorker.js',import.meta.url));
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const disposeUI = initializeUI();
const notifications = document.createElement('hy-notification') as HYNotification;
const toasts = document.createElement('hy-toast') as HYToast;
document.body.append(notifications, toasts);
function showSaveSuccess(message: string) {
  toasts.success({ key: 'project-saved', message: t(message), placement: 'top', duration: 2 });
}
const sharedUIEnabled = new URLSearchParams(location.search).get('ui') !== 'legacy';
let sharedUI: ReturnType<typeof mountWebSharedEditor> | undefined;
let saveIndicatorOff = () => {};
$<HYSelect>('code-language').options = SHADER_LANGUAGES.map(value=>({value,label:LANGUAGE_LABELS[value]}));
$<HYCheckbox>('detect-language').checked = true;
$<HYSelect>('preview-scale').options = PREVIEW_SCALES.map(scale => ({ value: String(scale), label: scale * 100 + '%' }));
$<HYSelect>('sound-duration').options = [1, 4, 8, 16, 30, 60, 120].map(value => ({ value: String(value), label: `${value} 秒` }));
$<HYSelect>('sound-volume').options = [0, 0.1, 0.25, 0.5, 1].map(value => ({ value: String(value), label: `${value * 100}%` }));
$<HYSelect>('shader-space').options=['image','surface','volume'].map(value=>({value,label:value[0]!.toUpperCase()+value.slice(1)}));
function previewOptions(){
 return [...shaderPreviewModes.map(option=>({...option,label:t(option.label)})),
 ...(workspace.runtime?.modelData?[{value:'model',label:t('自定义模型')}]:[]),
 {value:'upload',label:t('上传模型…')}];
}
$<HYSelect>('mesh-select').options = [{ value: 'sphere', label: t('球体') }, { value: 'box', label: t('立方体') }, { value: 'torus', label: t('圆环') }];
const workspace = new ShaderWorkspace(), store = new GalleryStore(), samples = examples(), geometrySamples=spatialExamples();
$<HYSelect>('preview-mode').options=previewOptions();
let publishedExamples: CatalogExample[] = [];
let publishedExamplesStarted = false, publishedExamplesLoading = false, publishedExamplesFailed = false;
const app = workspace.application;
const createPreferred=()=>preferredProject(preferences().shaderLanguage,{ids:{next:()=>crypto.randomUUID()},clock:{nowISO:()=>new Date().toISOString()}});
const disposeSettings=initializeSettings(enabled=>workspace.runtime?.setMSAA(enabled));
const localeOff=onLocaleChange(()=>{controlSignature='';sharedHostState=undefined;sync();renderDiagnostics();renderGallery();renderPublishedExamples();
  document.querySelectorAll<ShaderGalleryCard>('shader-gallery-card').forEach(card=>card.localize());channelPicker.localize();$('back-gallery').setAttribute('aria-label',t('返回 Gallery'));$<HYSelect>('preview-mode').options=previewOptions();});
const uploadCube = createCubeUploader(workspace, async(pass,index)=>{const session=app.state.session;await compile();if(sharedUI&&session===app.state.session)channelPicker.open(pass,index);});
const tutorial = new TutorialPage(id => { setRoute('tutorial/' + id); $('tutorial-title').focus({ preventScroll: true }); }, project => { void run(() => open(project, true)); },id=>setRoute('practice/'+id));
const practice=new PracticePage(id=>setRoute(id?'practice/'+id:'practice'),project=>{void run(async()=>{await open(project);await save();});},id=>setRoute('tutorial/'+id));
const thumbnails = new Map<string, string>();
const galleryPreview = createGalleryPreview();
window.addEventListener('pagehide', galleryPreview.dispose, {once: true});
const thumbnailFailures = new Set<string>();
let exampleThumbnailJob: Promise<void> | undefined;
let saved: ArchivedWorkSummary[] = [], opened = false, route = 'gallery', disposed = false;
let savedGalleryState:{items:ArchivedWorkSummary[];query:string;locale:string;filter:string}|undefined;
let revision = 0, openedRevision = 0, openSequence = 0, autoTimer: ReturnType<typeof setTimeout> | undefined;
let runtimePromise: Promise<ShaderRuntime> | undefined, openPromise: Promise<void> = Promise.resolve();
let uploadTarget:ChannelTarget|undefined, translation: string | null = null;
let pendingImport: File | undefined;
let controlSignature = '', compileSequence = 0;
let editorReturnRoute = 'gallery';
let bufferPreviews: BufferPreview[] = [];
let drawerBufferPreviews:readonly BufferPreview[]=[];
const channelPicker=createChannelPicker({project:()=>workspace.document.state,session:()=>app.state.session,
  bind:async(target,channel)=>{assertChannelTarget(target);workspace.setChannel(target.pass,target.index,channel);await compile();},
  upload:beginChannelUpload,previews:previews=>{drawerBufferPreviews=previews;updateBufferPreviews();},
});
function assertChannelTarget(target:ChannelTarget){if(target.session!==app.state.session)throw Error('作品已切换，请重新选择通道。');}
function beginChannelUpload(target:ChannelTarget,kind:'image'|'video'|'cubemap'){
  assertChannelTarget(target);if(kind==='cubemap'){uploadCube(target.pass,target.index);return;}
  uploadTarget=target;$<HTMLInputElement>(kind==='video'?'video-input':'texture-input').click();
}
function updateBufferPreviews(){workspace.runtime?.setBufferPreviews(workspace.document.state.id,[...bufferPreviews,...drawerBufferPreviews]);}
let nextDragCompile=0;
const editor = new CodeEditor($('code-editor'), (pass, code, language,group) => { void run(() => app.setSource(pass,code,language,group));
  if(typeof group==='number'&&$<HYCheckbox>('auto-run').checked&&performance.now()>nextDragCompile){
    nextDragCompile=performance.now()+160;
    void run(compile);
  } }, () => { void run(compile); },{undo:()=>replayProject(),redo:()=>replayProject(true)});
editor.project=()=>app.state.project;
configureRefactorCheck(refactorCheck(translateHlsl,translateWgsl),async()=>{
 sharedUI?.controller.flushEdits();
 const {revision,session}=app.state;
 await store.checkpoint(app.snapshot(),'draft-checkpoint',app.state.activePass);
 if(revision!==app.state.revision||session!==app.state.session)throw Error('工程已切换');
});
editor.find=mode=>{sharedUI?.controller.flushEdits();void import('./find.js').then(m=>m.findAcross(app,editor.view,selectPass,mode));};
let sceneEdit: {session:string;scene:ReturnType<ShaderRuntime['sceneSnapshot']>}|undefined;
const writtenScenes=new WeakSet<object>();
let useSceneDraft=false;
function recordScene(runtime:ShaderRuntime){
 if(disposed||!opened||readOnlyPayload||runtime!==workspace.runtime||runtime.projectId!==app.state.project.id)return;
 sceneEdit={session:app.state.session,scene:runtime.sceneSnapshot()};
 if(runtime.shape==='GLB'||$<HYSelect>('preview-mode').options.some(o=>o.value==='model'))sync();
 app.markModified();refreshSaveState();queueDraft();
}
let draftTimer:ReturnType<typeof setTimeout>|undefined;let draftSession='';
// The base belongs to the editor session, not to the gallery cache or the latest thumbnail.
let saveBase:string|null=null;
// A queued draft can outlive its session, including while a save conflict is open.
// Older sessions fall back to null (require conflict review), never the current database version.
let baseOwner=app.state.session;
let previousBase:{session:string;base:string|null}|undefined;
app.subscribe(()=>{
  if(baseOwner===app.state.session){
    // A newer camera edit can arrive while a manual save is writing the previous scene.
    if(sceneEdit?.session===baseOwner&&app.state.revision===app.state.savedRevision){
      const pending=sceneEdit;
      queueMicrotask(()=>{
        if(!disposed&&pending===sceneEdit&&pending.session===app.state.session&&app.state.revision===app.state.savedRevision){
          app.markModified();refreshSaveState();queueDraft();
        }
      });
    }
    return;
  }
  previousBase={session:baseOwner,base:saveBase};
  baseOwner=app.state.session;
  saveBase=null;
});
store.snapshotFiles=async id=>{
 const r=workspace.runtime;
 if(r?.projectId===id)await r.input.flushHits();
 if(r?.projectId===id)return {...r.sceneSnapshot(),track:structuredClone(r.input.track)};
};
const recovery=createRecoveryUI({store,app,runtime:()=>workspace.runtime,comparison:()=>import('./historyComparison.js'),flush:()=>{if(opened)sharedUI?.controller.flushEdits();},open:async(project,pass,base)=>{await open(project,false,base,true);app.markModified();selectPass(pass);},openSaved:(project,base)=>open(project,false,base),refresh:refreshSavedWorks,changed:()=>{controlSignature='';sync();queueDraft();}});
async function refreshSavedWorks() {
  const result = await store.listSummaries();
  saved = result.works;
  if (result.unreadable.length) notice(t('有 {count} 个作品暂时无法读取，原始数据已保留。',{count:result.unreadable.length}),true);
  if (!disposed) renderGallery();
}
function queueDraft(){if(!opened||disposed)return;const sameSession=draftSession===app.state.session;draftSession=app.state.session;if(!workspace.document.dirty&&!sameSession)return;if(draftTimer)clearTimeout(draftTimer);const session=app.state.session;draftTimer=setTimeout(()=>{draftTimer=undefined;if(session===app.state.session&&opened)void app.saveDraft().catch(error=>notice(t('草稿保存失败：{error}',{error:String(error)}),true));},500);}
const generatedPreview = new WgslPreview($('generated-code'), '运行用 WGSL');
const shadertoyPreview = new WgslPreview($('shadertoy-code'), 'Shadertoy GLSL 导出预览', 'glsl');
let shadertoyBundle: Awaited<ReturnType<typeof exportShadertoy>> | undefined;
function renderShadertoyExport() {
  const result = shadertoyBundle?.passes.find(p => p.pass === $<HYSelect>('shadertoy-pass').value);
  shadertoyPreview.show(result?.code ?? '');
  $('shadertoy-message').textContent = !result ? '正在转换…' : result.code === null ? result.diagnostics.map(d => `${d.source === 'common' ? 'Common ' : ''}${d.line}:${d.column} ${d.message}`).join('\n') : result.warnings.join('\n');
  $('shadertoy-message').classList.toggle('error', result?.code === null);
  $('shadertoy-channels').replaceChildren();
  for (const channel of result?.channels ?? []) {
    const row = document.createElement('li'); row.textContent = `iChannel${channel.index} → ${channel.source}`; $('shadertoy-channels').append(row);
  }
  $<HTMLButtonElement>('copy-shadertoy').disabled = !result?.code;
  $<HTMLButtonElement>('download-shadertoy').disabled = !result?.code;
  $<HTMLButtonElement>('download-shadertoy-all').disabled = !shadertoyBundle || shadertoyBundle.passes.some(p => p.code === null);
  shadertoyPreview.view.requestMeasure();
}
async function showShadertoyExport() {
  const snapshot = workspace.document.serialize(), pass = app.state.activePass === 'common' ? 'image' : app.state.activePass;
  shadertoyBundle = undefined; renderShadertoyExport();
  $<HTMLDialogElement>('shadertoy-dialog').showModal();
  shadertoyBundle = await exportShadertoy(snapshot);
  if (!shadertoyBundle.passes.some(p => p.pass === pass)) shadertoyBundle.passes.push(await exportShadertoyPass(snapshot, pass));
  $<HYSelect>('shadertoy-pass').options = shadertoyBundle.passes.map(p => ({ value: p.pass, label: p.label + (p.code === null ? ' · 转换失败' : '') }));
  $<HYSelect>('shadertoy-pass').value = pass;
  renderShadertoyExport();
}
const wgslPreview = new WgslPreview($('glsl-result'));
const glslEditor = new GlslEditor($('glsl-source'), () => {
  translation = null; $<HTMLButtonElement>('apply-glsl').disabled = true;
  wgslPreview.show(''); $('glsl-messages').textContent = t('源码已修改，请重新翻译。');
  $('glsl-messages').classList.remove('error');
}, translateSource);

function translateSource() {
  const result = translateGlsl(glslEditor.value, projectTranslationOptions(workspace.document.state as ShaderProject, app.state.activePass)); translation = result.code; $<HTMLButtonElement>('apply-glsl').disabled = !translation;
  wgslPreview.show(result.code ?? '');
  $('glsl-messages').textContent = result.code ? result.warnings.join('\n') : result.diagnostics.map(d => `${d.source === 'common' ? 'Common ' : ''}${d.line}:${d.column} ${d.message}`).join('\n');
  $('glsl-messages').classList.toggle('error', !result.code);
}

const draftNoticeKey = 'haiyue.shaderlab.draftNoticeDismissed';
function shouldShowDraftNotice() {
  try { return localStorage.getItem(draftNoticeKey) !== '1'; }
  catch { return true; }
}
let showingDraftNotice = false;
function notice(message: string, error = false, includesDraftNotice = false) {
  showingDraftNotice = includesDraftNotice;
  $('notice').hidden = false;
  $('notice').classList.toggle('error', error);
  $('notice-text').textContent = t(message);
}
window.addEventListener('shaderlab-recovery-error',event=>notice((event as CustomEvent<string>).detail,true));
async function run(action: () => unknown | Promise<unknown>) { try { return await action(); } catch (error) { notice(error instanceof Error ? error.message : String(error), true); return undefined; } }
function button(label: string, action: () => unknown | Promise<unknown>, className = '') { const b = document.createElement('button'); b.textContent = t(label); b.className = className; b.onclick = () => { void run(action); }; return b; }
function bind(id: string, action: () => unknown | Promise<unknown>) { $(id).addEventListener('click', () => { void run(action); }); }
function download(bytes: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type })), a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
let readOnlyPayload='';const viewerSplits=new Map<HTMLElement,Record<string,string|null>>();
function clearReadOnly(){document.getElementById('viewer-motion')?.remove();readOnlyPayload='';document.body.classList.remove('readonly-player');document.getElementById('viewer-copy')?.remove();const field=document.querySelector('[data-hy-key="/shader-project/name/field"]') as HTMLElement&{readOnly:boolean};if(field)field.readOnly=false;for(const[split,attributes]of viewerSplits)for(const[key,value]of Object.entries(attributes)){if(value===null)split.removeAttribute(key);else split.setAttribute(key,value);}viewerSplits.clear();}
function playerLayout(){for(const id of ['workspace-split','preview-split']){const split=$(id);viewerSplits.set(split,Object.fromEntries(['ratio','min-second','bar-size'].map(key=>[key,split.getAttribute(key)])));split.setAttribute('min-second','0');split.setAttribute('bar-size','0');split.setAttribute('ratio','1');}const field=document.querySelector('[data-hy-key="/shader-project/name/field"]') as HTMLElement&{readOnly:boolean};if(field)field.readOnly=true;}
const library=installLibraryFilters(()=>{savedGalleryState=undefined;renderGallery();});
const creationTools=installCreationTools({app,library:store.creations,selection:()=>{const r=editor.view.state.selection.main;return {text:editor.view.state.sliceDoc(r.from,r.to),from:r.from,to:r.to};},runtime:()=>workspace.runtime,compile,flush:()=>sharedUI?.controller.flushEdits(),changed:()=>{queueDraft();sync();},download,open:project=>open(project)});
function collectSnippet(e:Event){void run(async()=>{await creationTools.show((e as CustomEvent).detail)})}
window.addEventListener('shaderlab-snippet',collectSnippet);
const productTools=installProductTools({app,store,selectedCode:()=>{const s=editor.view.state,r=s.selection.main;return {text:s.sliceDoc(r.from,r.to),line:s.doc.lineAt(r.from).number,at:r.from};},runtime:()=>workspace.runtime,compile,flush:()=>sharedUI?.controller.flushEdits(),changed:()=>{queueDraft();sync();},download,open:project=>open(project),find:()=>editor.find?.('find'),selectPass:(id,offset)=>{selectPass(id);if(offset!==undefined){editor.view.dispatch({selection:{anchor:offset},scrollIntoView:true});editor.view.focus();}},creations:()=>creationTools.show(),engineExport:()=>creationTools.engineExport()});
async function showReadOnly(payload:string){const project=decodeShare(payload);clearReadOnly();readOnlyPayload=payload;
  try{await open(project);}catch(error){clearReadOnly();throw error;}
  document.body.classList.add('readonly-player');playerLayout();setRoute('editor');history.replaceState(null,'','#view/'+payload);const previous=document.getElementById('viewer-copy');previous?.remove();const copy=button('复制并创作',async()=>{clearReadOnly();await open(project,true);app.markModified();});copy.id='viewer-copy';document.querySelector('.project-bar')!.append(copy);
 const gyro=workspace.runtime?.gyro;
 if(gyro?.needsPermission&&workspace.runtime?.usesMotion){
   const allow=button('启用运动感应',async()=>{if(await gyro.requestPermission())allow.remove();else allow.textContent='未授权 · 重试';});
   allow.id='viewer-motion';document.querySelector('.project-bar')!.append(allow);
 }
}
function basename() { return workspace.document.state.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim() || 'shader'; }
function exportProject() { download(JSON.stringify(workspace.document.serialize(), null, 2), `${basename()}.hyshader`, 'application/json'); }
function setRoute(next: string) {
  if (route === 'tutorial') {
    if ((next === 'tutorial' || next.startsWith('tutorial/')) &&
        findTutorial(next.split('/')[1] ?? tutorial.currentId).id === tutorial.currentId) {
      tutorial.revisit();
      history.replaceState(null, '', '#tutorial/' + tutorial.currentId);
      return;
    }
    tutorial.hide();
  }
  if(readOnlyPayload&&next!=='editor')clearReadOnly();
  if (next === 'editor' && route !== 'editor') {
    editorReturnRoute = route === 'tutorial' ? 'tutorial/' + tutorial.currentId : route === 'practice' ? 'practice/'+practice.currentId : 'gallery';
  }
  const backLabel = editorReturnRoute.startsWith('practice') ? t('返回练习场') : editorReturnRoute.startsWith('tutorial/') ? t('返回教程 · {name}',{name:findTutorial(editorReturnRoute.slice(9)).title}) : '返回 Gallery';
  $('back-gallery').setAttribute('aria-label', t(backLabel)); $('back-gallery').title = t(backLabel);
  route = next.startsWith('tutorial') ? 'tutorial' : next.startsWith('practice') ? 'practice' : next;
  document.body.dataset.route = route;
  if (route !== 'gallery') {
    galleryPreview.suspend();
    $('saved-projects').querySelector<HTMLElement>('.card-menu:popover-open')?.hidePopover();
  }
  app.dispatch({ type: 'route.select', route: route === 'editor' ? 'editor' : 'gallery' });
  $('gallery').hidden = route !== 'gallery'; $('workspace').hidden = route !== 'editor'; $('tutorial').hidden = route !== 'tutorial'; $('practice').hidden=route!=='practice';practice.setVisible(route==='practice');
  sharedUI?.setVisible(route === 'editor');
  for (const page of ['gallery', 'editor', 'tutorial', 'practice']) {
    $('nav-' + page).classList.toggle('active', route === page);
    if (route === page) $('nav-' + page).setAttribute('aria-current', 'page'); else $('nav-' + page).removeAttribute('aria-current');
  }
  if (route === 'tutorial') { tutorial.show(next.split('/')[1] ?? tutorial.currentId); next = 'tutorial/' + tutorial.currentId; }
  if(route==='practice'){practice.show(next.split('/')[1]??'');next='practice'+(practice.currentId?'/'+practice.currentId:'');}
  workspace.runtime?.setVisible(route === 'editor'); history.replaceState(null, '',readOnlyPayload&&next==='editor'?'#view/'+readOnlyPayload:`#${next}`);
  window.scrollTo(0, route==='tutorial' ? tutorial.scrollPosition : 0);
  if (next === 'gallery') { renderGallery(); void generateExampleThumbnails(); if (!publishedExamplesStarted) void refreshPublishedExamples(); }
}
let lastDeviceRecovery = -Infinity;
let recovering:Promise<ShaderRuntime>|undefined;
let pendingPreview:{session:string;state:ReturnType<ShaderRuntime['recoveryState']>}|undefined;

function gpuError(message:string) {
  $('fps-label').textContent='0 FPS';
  $('gpu-message').textContent=message;
  $('gpu-overlay').hidden=false;
  $('gpu-overlay').classList.add('failed');
  $('gpu-retry').hidden=false;
}
function ensureRuntime():Promise<ShaderRuntime> {
  return recovering ?? (runtimePromise ??= initializeRuntime());
}
async function initializeRuntime() {
    const runtime = new ShaderRuntime($<HTMLCanvasElement>('shader-canvas'));
    runtime.onError = gpuError;
    runtime.onSceneEdit=()=>recordScene(runtime);
    runtime.onSceneWarning = message => toasts.warning({message,placement:'top'});
    runtime.onDeviceLost=()=>{
      if(disposed||workspace.runtime!==runtime||recovering)return;
      if(performance.now()-lastDeviceRecovery<15000) {
        gpuError('GPU 连接反复中断，请稍后点击重新加载预览。');
        return;
      }
      lastDeviceRecovery=performance.now();
      void recoverPreview().catch(()=>{});
    };
    try { await runtime.initialize();runtime.setMSAA(preferences().msaa); }
    catch (error) { await runtime.dispose().catch(()=>{}); runtime.onError?.(`无法启动 WebGPU：${error instanceof Error ? error.message : String(error)}。仍可编辑、导入和保存代码。请使用支持 WebGPU 的浏览器或检查硬件加速。`); throw error; }
    if(disposed){await runtime.dispose();throw Error('Editor disposed');}
    runtime.sceneRequest={id:app.state.project.id,draft:useSceneDraft};
    workspace.runtime = runtime; runtime.onSoundError = message => notice(message, true); runtime.onCameraError = message => notice(message, true); runtime.onSoundProgress = fraction => { $('compile-state').textContent = t('正在合成音频… {percent}%',{percent:Math.round(fraction*100)}); }; updateBufferPreviews();
    let nextTimeUpdate = 0;
    const label = (id:string, text:string) => {
      const element=$(id);
      if (element.textContent!==text) element.textContent=text;
    };
    runtime.onFrame = state => {
      const fpsText = state.playing && !state.fps ? '— FPS' : `${Math.round(state.fps)} FPS`;
      label('fps-label', fpsText);
      const now=performance.now();
      if (!state.playing || state.frame<=1 || now>=nextTimeUpdate) {
        label('time-label', state.time.toFixed(2)+' s');
        nextTimeUpdate=now+50;
      }
      label('resolution-label', state.width+' × '+state.height);
      if (!sharedUI) { const glyph = $('play-pause').querySelector('hy-icon')!; const name = state.playing ? 'pause' : 'play'; if (glyph.getAttribute('name') !== name) glyph.setAttribute('name', name); const title=t(state.playing ? '暂停' : '播放');if($('play-pause').ariaLabel!==title)$('play-pause').ariaLabel=title; }
      if (!$('gpu-overlay').hidden) $('gpu-overlay').hidden = true;
      label('sound-toggle',t(state.sound.audible ? '静音' : '开启声音'));
      const pressed=String(state.sound.audible);
      if ($('sound-toggle').getAttribute('aria-pressed')!==pressed) $('sound-toggle').setAttribute('aria-pressed',pressed);
    };
    runtime.setVisible(route === 'editor' && !recovering); return runtime;
}
function recoverPreview():Promise<ShaderRuntime> {
  if(recovering)return recovering;
  const session=app.state.session;
  const old=workspace.runtime;
  if(old && !pendingPreview)pendingPreview={session,state:old.recoveryState()};
  const state=pendingPreview?.session===session?pendingPreview.state:undefined;
  const stale=()=>disposed||session!==app.state.session;
  workspace.runtime=undefined;
  runtimePromise=undefined;
  $('gpu-message').textContent='正在重建 GPU 预览…';
  $('gpu-overlay').hidden=false;
  $('gpu-overlay').classList.remove('failed');
  $('gpu-retry').hidden=true;
  recovering=(async()=>{
    if(old) {
      old.onError=old.onFrame=old.onDeviceLost=undefined;
      old.invalidate();
      await old.dispose().catch(()=>{});
    }
    if(disposed)throw Error('Editor disposed');
    const runtime=await initializeRuntime();
    runtimePromise=Promise.resolve(runtime);
    if(!stale()){
      if(state&&state.project.id===app.state.project.id){
        const restarted=await runtime.restorePreview(state,stale);
        if(!stale()&&restarted)notice('GPU 预览已恢复，长时间反馈从首帧重新播放。');
      }else{
        await workspace.compile();
        if(!stale())runtime.setPlaying(app.state.playing);
      }
    }
    pendingPreview=undefined;
    runtime.setVisible(route==='editor');
    if(runtime.status().ready)$('gpu-overlay').hidden=true;
    else if(!stale())gpuError('GPU 已重新连接，请修正代码后运行。');
    return runtime;
  })().catch(error=>{
    if(!disposed)gpuError('预览恢复失败，可重试或继续编辑、保存。'+String(error));
    throw error;
  }).finally(()=>{recovering=undefined;});
  return recovering;
}
async function compile() {
  if (sharedUI) { await sharedUI.controller.compile(); return; }
  const sequence = ++compileSequence;
  $('compile-state').textContent = t('正在编译…'); $<HTMLButtonElement>('compile').disabled = true;
  try {
    await ensureRuntime(); const compiled = await workspace.compile();
    if (compiled && sequence === compileSequence) { controlSignature = ''; sync(); }
    if (!compiled && !workspace.diagnostics.length) $('compile-state').textContent = t('代码已变化，请重新运行');
  } finally { if (sequence === compileSequence) $<HTMLButtonElement>('compile').disabled = false; }
}
async function showGenerated(pass: CodeId, line = 1) {
  const project = structuredClone(workspace.document.state);
  const errors=await normalizeExtendedSources(project,translateWgsl,'common');if(errors.length)throw Error(errors.map(d=>d.message).join('\n'));
  const currentLanguage=languageOf(project,pass);
  const result = currentLanguage==='typescript'||currentLanguage==='slang'?{code:await createSourceConverter({wgsl:translateWgsl,hlsl:translateHlsl})(project,pass,'wgsl'),diagnostics:[],warnings:[]}:currentLanguage === 'hlsl' ? await translateHlsl(sourceOf(project, pass), await projectHlslOptions(project as ShaderProject, pass, translateWgsl)) : currentLanguage === 'glsl' ? translateGlsl(sourceOf(project, pass), { ...projectTranslationOptions(project as ShaderProject, pass), ...(externalCommon(sourceOf(project, pass)) ? {common: await glslCommon(project, pass, translateWgsl)} : {}) }) : null;
  generatedPreview.show(result ? result.code ?? '' : codeOf(project, pass));
  $('generated-message').textContent = result?.code === null ? result.diagnostics.map(d => `${d.line}:${d.column} ${d.message}`).join('\n') : t('只读预览 · {pass} · 可选择复制',{pass:PASS_LABELS[pass]});
  const notes = $<HTMLDetailsElement>('generated-notes');
  notes.hidden = !result?.warnings.length; notes.open = false;
  notes.querySelector('p')!.textContent = result?.warnings.join('\n') ?? '';
  $<HTMLDialogElement>('generated-dialog').showModal();
  const target = generatedPreview.view.state.doc.line(Math.max(1, Math.min(line, generatedPreview.view.state.doc.lines)));
  generatedPreview.view.dispatch({ selection: { anchor: target.from }, scrollIntoView: true }); generatedPreview.view.focus();
}
function compileStatus(name: 'success' | 'edit' | 'error', message: string) {
  const label = $('compile-state'), text = t(message);
  if (label.textContent !== text || label.firstElementChild?.getAttribute('name') !== name) label.replaceChildren(icon(name, 13), text);
}
function renderDiagnostics() {
  const diagnostics = workspace.diagnostics, list = $('diagnostics'); list.replaceChildren();
  $('diagnostics-count').textContent = t('{errors} 个错误 · {warnings} 个警告',{errors:diagnostics.filter(d=>d.severity==='error').length,warnings:diagnostics.filter(d=>d.severity==='warning').length});
  if (!diagnostics.length) { const p = document.createElement('p'); p.className = 'diagnostics-empty'; p.textContent = t(workspace.compiledRevision ? '编译成功 · Haiyue WebGPU' : '点击运行，查看你的 Shader。'); if (workspace.compiledRevision) p.prepend(icon('check', 14)); list.append(p); }
  for (const diagnostic of diagnostics) list.append(button(`${PASS_LABELS[diagnostic.pass]}:${diagnostic.line}:${diagnostic.column} · ${(diagnostic.language ?? 'wgsl').toUpperCase()}  ${diagnostic.message}`, () => { if (languageOf(workspace.document.state, diagnostic.pass) !== 'wgsl' && diagnostic.language !== languageOf(workspace.document.state, diagnostic.pass)) showGenerated(diagnostic.pass, diagnostic.line); else { selectPass(diagnostic.pass); editor.focusLine(diagnostic.line); } }, `diagnostic ${diagnostic.severity}`));
  const firstError=diagnostics.find(x=>x.severity==='error');
  if(firstError)list.append(button(L('查看相关教程','Related lesson'),()=>{sharedUI?.controller.flushEdits();setRoute('tutorial/'+diagnosticLesson(firstError.message))},'secondary'));
  editor.diagnostics(diagnostics);
  if (diagnostics.some(d => d.severity === 'error')) compileStatus('error', '编译失败 · 保留上次预览');
  else if (workspace.compiledRevision === workspace.document.revision) compileStatus('success', '已编译');
  else compileStatus('edit', '代码已修改');
}
function replayProject(redo=false){
 sharedUI?.controller.flushEdits();
 if(!app.replayProject(redo))return false;
 selectPass(app.state.activePass);
 for(const panel of document.querySelectorAll<HTMLDialogElement>('dialog.studio-docked'))panel.close();
 queueDraft();void run(compile);return true;
}
function selectPass(pass: CodeId) { app.dispatch({ type: 'pass.select', pass }); editor.show(pass, sourceOf(workspace.document.state, pass), languageOf(workspace.document.state, pass)); controlSignature = ''; sync(); renderDiagnostics(); }
let sharedHostState: { signature:string; source:string } | undefined;
function sync() {
  for(const control of document.querySelectorAll<HTMLElement>('[data-recovery-label]'))control.textContent=t(control.dataset.recoveryLabel!);
  for(const[id,label,enabled]of [['undo-source','撤销',app.canUndoProject()],['redo-source','重做',app.canRedoProject()]] as const){const button=document.getElementById(id) as HTMLButtonElement|null;if(button){button.disabled=!enabled;button.title=t(label);button.setAttribute('aria-label',button.title);}}
  const p = workspace.document.state, language = languageOf(p, app.state.activePass), source = sourceOf(p, app.state.activePass);
  const visibleTabs = codeTabs(p);
  const signature = JSON.stringify([app.state.activePass, language, visibleTabs, Boolean(workspace.runtime), p.sound.enabled, p.sound.channels, p.passes.map(item => [item.id, item.enabled, item.channels]), p.assets.map(a => [a.id, a.name])]);
  // The shared fragments own name/scale/playback/save. Only refresh the legacy
  // host controls when their inputs change; compiling a new scale does not
  // rewrite the language, sound selectors or CodeMirror contents.
  if(sharedUI){
    const hostSignature=JSON.stringify([signature,p.preview.mode,p.preview.mesh,workspace.runtime?.shape,!!workspace.runtime?.modelData,p.sound.duration,p.sound.volume]);
    const same=sharedHostState?.signature===hostSignature&&sharedHostState.source===source&&controlSignature===signature;
    sharedHostState={signature:hostSignature,source};
    if (same) { if (workspace.compiledRevision !== workspace.document.revision) compileStatus('edit', '代码已修改 · Ctrl / ⌘ + Enter 运行'); return; }
  }
  $<HYSelect>('code-language').value = language;
  $('view-wgsl').hidden = language === 'wgsl';
  if (!sharedUI && document.activeElement !== $('project-name')) $<HTMLInputElement>('project-name').value = p.name;
  if (editor.view.state.doc.toString() !== source || editor.language !== language) editor.show(app.state.activePass, source, language);
  if (!sharedUI) {
    $<HYSelect>('preview-scale').value = String(p.preview.scale);
    $<HYSelect>('mesh-select').value = p.preview.mesh;
    $('mode-canvas').setAttribute('aria-pressed', String(p.preview.mode === 'canvas'));
    $('mode-scene').setAttribute('aria-pressed', String(p.preview.mode === 'scene'));
  }
  const space=$<HYSelect>('shader-space');
  space.hidden=languageOf(p,'image')!=='wgsl';
  space.value=spatialMode(passOf(p as ShaderProject,'image').code)??'image';
  const previewMode=p.preview.mode==='canvas'?'canvas':workspace.runtime?.shape==='GLB'?'model':p.preview.mesh;
  if(Boolean(workspace.runtime?.modelData)!==$<HYSelect>('preview-mode').options.some(o=>o.value==='model'))$<HYSelect>('preview-mode').options=previewOptions();
  if($<HYSelect>('preview-mode').value!==previewMode)$<HYSelect>('preview-mode').value=previewMode;
  $('scene-controls').hidden = p.preview.mode !== 'scene';
  $('sound-settings').hidden = app.state.activePass !== 'sound';
  $('sound-toggle').hidden = !p.sound.enabled;
  for (const [id, value, label] of [['sound-duration', p.sound.duration, t('{seconds} 秒',{seconds:p.sound.duration})], ['sound-volume', p.sound.volume, `${Math.round(p.sound.volume * 100)}%`]] as const) {
    const select = $<HYSelect>(id); if (!select.options.some(option => option.value === String(value))) select.options = [...select.options, { value: String(value), label }];
    select.value = String(value);
  }
  if (signature !== controlSignature) {
    controlSignature = signature; const tabs = $('pass-tabs'); tabs.replaceChildren();
    for (const id of visibleTabs) {
      const b = button(PASS_LABELS[id], () => selectPass(id), id === 'common' || passOf(p as ShaderProject, id).enabled ? 'enabled' : '');
      b.dataset.pass = id; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(id === app.state.activePass)); tabs.append(b);
      if(id===app.state.activePass){const indicator=document.createElement('span');indicator.className='tab-save-indicator';indicator.setAttribute('aria-hidden','true');b.append(indicator);}
    }
    refreshSaveState();
    const available = (['buffer-a', 'buffer-b', 'buffer-c', 'buffer-d', 'sound', 'common'] as CodeId[]).filter(id => !visibleTabs.includes(id));
    $<HYDropdown>('add-pass-menu').items = available.map(id => ({ value: id, label: PASS_LABELS[id], disabled: id === 'sound' && !workspace.runtime }));
    $<HYDropdown>('add-pass-menu').hidden = !available.length;
    $('pass-enable-label').hidden = app.state.activePass === 'image' || app.state.activePass === 'common';
    $<HYCheckbox>('pass-enabled').checked = app.state.activePass === 'common' || passOf(p as ShaderProject, app.state.activePass).enabled;
    $('common-help').hidden = app.state.activePass !== 'common';
    $('channel-pass-label').textContent = PASS_LABELS[app.state.activePass].toUpperCase();
    $('channel-kinds').textContent = t(app.state.activePass === 'sound' ? '静态图片 / 内置纹理 / Cubemap' : '图片 / 视频 / 键盘 / Buffer'); renderChannels();
  }
  if (workspace.compiledRevision !== workspace.document.revision) compileStatus('edit', '代码已修改 · Ctrl / ⌘ + Enter 运行');
}
function renderChannels() {
  const p = workspace.document.state, container = $('channels'); container.replaceChildren();
  bufferPreviews = [];
  if (app.state.activePass === 'common') {
    const hint = document.createElement('p'); hint.className = 'muted common-channel-help'; hint.textContent = t('Common 没有独立纹理通道。公共函数中的 channel0–3 使用调用它的 Buffer / Image / Sound 的绑定。'); container.append(hint);
    updateBufferPreviews(); return;
  }
  const targetPass = app.state.activePass, pass = passOf(p as ShaderProject, targetPass);
  pass.channels.forEach((channel, index) => {
    const card = new ShaderChannelCard();
    card.configure({
      project: p, pass: targetPass, index, channel,
      choose: () => { void run(() => channelPicker.open(targetPass, index)); },
      clear: () => { void run(async () => { workspace.setChannel(targetPass, index, { kind: 'none' }); await compile(); }); },
    });
    if (card.bufferPreview) bufferPreviews.push(card.bufferPreview);
    if (!sharedUI) {
      const select = document.createElement('hy-select') as HYSelect; select.setAttribute('aria-label', `iChannel${index} 来源`);
      select.options = [{ value: 'none', label: '无纹理' }, ...(targetPass === 'sound' ? [] : [{ value: 'keyboard', label: '键盘 · 256 × 3' }, { value: 'camera:environment', label: '后置相机 · 实时视频' }, { value: 'camera:user', label: '前置相机 · 实时视频' }]),
        ...BUILTIN_TEXTURES.map(asset => ({ value: 'builtin:' + asset.id, label: '内置 · ' + asset.name })),
        ...PASS_IDS.filter(id => id !== 'image' && targetPass !== 'sound').map(id => ({ value: id, label: `${PASS_LABELS[id]}${id === app.state.activePass ? ' · ' + t('上一帧') : ''}` })),
        ...p.assets.filter(asset => targetPass !== 'sound' || asset.kind !== 'video').map(asset => ({ value: `${asset.kind ?? 'image'}:${asset.id}`, label: `${asset.kind === 'cubemap' ? 'Cubemap · ' : asset.kind === 'video' ? '视频 · ' : ''}${asset.name}` }))];
      select.value = channel.kind === 'camera' ? 'camera:' + channel.facing : channel.kind === 'buffer' ? channel.pass : (channel.kind === 'image' || channel.kind === 'cubemap' || channel.kind === 'video') ? `${channel.kind}:${channel.assetId}` : channel.kind === 'builtin' ? 'builtin:' + channel.texture : channel.kind;
      select.addEventListener('value-change', () => { void run(async () => {
        const value = select.value; workspace.setChannel(targetPass, index, value === 'none' ? { kind: 'none' } : value.startsWith('camera:') ? { kind: 'camera', facing: value === 'camera:user' ? 'user' : 'environment' } : value === 'keyboard' ? { kind: 'keyboard' } : value.startsWith('builtin:') ? { kind: 'builtin', texture: value.slice(8) as BuiltinTextureId } : value.startsWith('video:') ? { kind: 'video', assetId: value.slice(6) } : value.startsWith('image:') ? { kind: 'image', assetId: value.slice(6) } : value.startsWith('cubemap:') ? { kind: 'cubemap', assetId: value.slice(8) } : { kind: 'buffer', pass: value as Exclude<PassId, 'image'> }); await compile();
      }); });
      const upload = button('上传图片', () => { beginChannelUpload({pass:targetPass,index,session:app.state.session},'image'); }, 'upload-channel');
      const cube = button('上传立方体贴图', () => uploadCube(targetPass, index), 'upload-cubemap');
      const video = button('上传视频', () => { beginChannelUpload({pass:targetPass,index,session:app.state.session},'video'); }, 'upload-video');
      const tools = document.createElement('div');
      tools.className = 'legacy-channel-tools';
      for (const [entry, name] of [[upload, 'image'], [video, 'play'], [cube, 'upload']] as const) {
        entry.title = entry.textContent!;
        entry.setAttribute('aria-label', entry.title);
        entry.replaceChildren(icon(name, 14));
      }
      video.hidden = targetPass === 'sound';
      tools.append(select, upload, video, cube);
      card.append(tools);
    }
    container.append(card);
  });
  updateBufferPreviews();
}
function hasUnsavedChanges() { return opened && (!!sceneEdit || (workspace.document.dirty && workspace.document.revision !== openedRevision) || (sharedUI !== undefined && sharedUI.controller.getSnapshot().name !== app.state.project.name)); }
function refreshSaveState() {
  const view=sharedUI?.controller.getSnapshot();
  const status=view?saveIndicator(view):workspace.document.dirty||app.state.save.status==='failed'?'modified':'saved';
  const feedback=t(app.state.save.status==='saving'?'正在保存…':app.state.save.status==='failed'?'保存失败：'+app.state.save.error:status==='modified'?'有未保存的修改':'已保存');
  const tab=document.querySelector<HTMLButtonElement>('#pass-tabs [aria-selected="true"]');
  if(tab){tab.dataset.saveState=status;tab.title=feedback;tab.setAttribute('aria-label',PASS_LABELS[app.state.activePass]+' · '+feedback);}
  window.haiyueEditorHost?.updateDocumentState({ dirty: hasUnsavedChanges(), name: workspace.document.state.name, locale: preferences().locale });
}
function changed() {
  sync();
  refreshSaveState();
  if (workspace.document.revision === revision) return;
  revision = workspace.document.revision;
  queueDraft();
  if (workspace.configuringSound) return;
  if (autoTimer) clearTimeout(autoTimer);
  if (opened && $<HYCheckbox>('auto-run').checked) autoTimer = setTimeout(() => { void run(compile); }, compileDelay());
}
// Browser-specific persistence and thumbnail capture; sequencing/dirty state live in app.
app.connect({ projects: {
  async open(context) {
    const file = pendingImport; pendingImport = undefined;
    if (!file || context.signal.aborted) return null;
    if (file.size > LIMITS.projectBytes) throw new Error('工程不能超过 48 MB。');
    const incoming = parseProject(await file.text());
    const existing = await store.loadWork(incoming.id);
    return receiveProject(incoming,existing?[existing.project]:[],crypto.randomUUID(),new Date().toISOString());
  },
  onDraftError: error => notice(t('草稿保存失败：{error}', {error:String(error)}), true),
  saveDraft: async (snapshot,context) => {
    if(context.signal.aborted)return;
    const edit=sceneEdit?.session===context.session?sceneEdit:undefined;
    if(!edit&&context.session===app.state.session&&context.revision<=app.state.savedRevision){
      if(context.revision===app.state.revision){await store.ready();await store.archive.discardDraft(snapshot.id,context.session);}
      return;
    }
    if(opened||context.session!==app.state.session){
      if(edit&&!writtenScenes.has(edit)){
        await studioExtra('scene-draft:'+snapshot.id,edit.scene);
        writtenScenes.add(edit);
      }
      await store.draft(snapshot as ShaderProject,context.activePass,context.session,context.session===app.state.session?saveBase:previousBase?.session===context.session?previousBase.base:null,!!edit);
    }
  },
  checkpoint:async(snapshot,context)=>{if(!context.signal.aborted)await store.checkpoint(snapshot as ShaderProject,context.reason==='edit'?'draft-checkpoint':'before-conversion',context.activePass);},
  async save(project, context) {
    if (context.signal.aborted) return 'cancelled';
    const work = project as ShaderProject;
    const summary = summarizeWork(work,saved.find(item => item.project.id === project.id)?.thumbnail ?? '');
    await store.ready();
    const edit=sceneEdit?.session===context.session?sceneEdit:undefined;
    let expected=saveBase;
    while(!context.signal.aborted){
      try {
        const runtime=workspace.runtime;
        if(runtime?.projectId===work.id&&!edit)await runtime.sceneReady;
        if(runtime?.projectId===work.id)await runtime.input.flushHits();
        if(context.signal.aborted)return 'cancelled';
        const files=runtime?.projectId===work.id&&app.state.session===context.session?
          {...(edit?.scene??runtime.sceneSnapshot()),track:structuredClone(runtime.input.track)}:undefined;
        await withStudioLock(work.id,async()=>{
          await store.syncScene(work.id);
          const version=await store.archive.saveChecked(work,expected,undefined,context.session,!!edit,files);
          if(!context.signal.aborted)saveBase=version;
          if(edit)await store.syncScene(work.id);
        });
        if(edit===sceneEdit)sceneEdit=undefined;
        break;
      } catch(error) {
        if(!(error instanceof SaveConflict))throw error;
        const latest=await store.loadWork(work.id);
        if(!latest)throw Error('已保存的版本不存在，请导出工程以保留修改。');
        const choice=await recovery.conflict(work,latest.project,context.signal);
        if(context.signal.aborted||context.revision!==app.state.revision)return 'cancelled';
        if(choice==='copy'){
          const copy={...work,id:crypto.randomUUID(),name:(work.name.slice(0,111)+' · Copy'),updatedAt:new Date().toISOString()};
          const base=await store.copyWork(work.id,copy,undefined,edit?.scene);
          if(!context.signal.aborted&&context.revision===app.state.revision){
            workspace.open(copy);
            saveBase=base;
          }
          await refreshSavedWorks();
          showSaveSuccess('副本已保存');
          return 'cancelled';
        }
        if(choice!=='overwrite')return 'cancelled';
        expected=latest.base;
      }
    }
    if(context.signal.aborted)return 'cancelled';
    if (!disposed) {
      if (summary.usesCamera) summary.thumbnail = '';
      saved = [summary, ...saved.filter(item => item.project.id !== project.id)];
      if (route === 'gallery') renderGallery();
    }
    const runtime = workspace.runtime, status = runtime?.status();
    if (!summary.usesCamera && runtime && status?.ready && status.frame > 0 && !context.signal.aborted
      && app.state.session === context.session && app.state.revision === context.revision && workspace.compiledRevision === context.revision) {
      void captureThumbnail(async () => imageDataUrl(await runtime.readImage()),(ms,expire)=>{
        const timer=setTimeout(expire,ms);return()=>clearTimeout(timer);
      }).then(async thumbnail => {
        if (!thumbnail || disposed || !await store.archive.updateThumbnail(work,thumbnail) || disposed) return;
        const index = saved.indexOf(summary);
        if (index < 0) return;
        saved = saved.map((item,i) => i === index ? {...item,thumbnail} : item);
        const card = Array.from($('saved-projects').querySelectorAll<ShaderGalleryCard>('shader-gallery-card'))
          .find(item => item.projectId === project.id);
        card?.setPoster(thumbnail);
      }).catch(() => {});
    }
    return 'saved';
  },
} });
async function save() {
  if(readOnlyPayload)return false;
  if (!opened) return false;
  try {
    if (sharedUI) return await sharedUI.controller.save();
    const saved = await app.save();
    if (saved) showSaveSuccess(workspace.document.dirty ? '已保存；仍有新的修改' : '作品已保存');
    return saved;
  }
  catch (error) { throw new Error(`本地保存失败：${String(error)}。请导出工程以保留作品。`); }
}
async function open(project: ShaderProject, fork = false, base:string|null=null,draft=false) {
  if(opened&&workspace.document.dirty)await app.saveDraft();
  useSceneDraft=draft;
  workspace.open(project, fork);
  saveBase=base;
  await openPromise;
}
function savedCard(item: ArchivedWorkSummary) {
  const {project, thumbnail, imageLanguage} = item;
  const category = project.library?.tags[0] || project.library?.folder || LANGUAGE_LABELS[imageLanguage];
  const load = async () => {
    const work = await store.loadWork(project.id);
    if (!work) throw Error(t('作品不存在。'));
    return work.project;
  };
  const card = new ShaderGalleryCard().configure({
    project, category, open: () => void run(() => recovery.openWork(project.id)),
    preview: { player: galleryPreview, source: async current=>{
      const work=await store.loadWork(project.id);
      if(!work||!current())return;
      const doc=work.project;
      if(!spatialMode(passOf(doc,'image').code))return {project:doc};
      const {base,files}=await store.archive.sceneEntry(doc.id,undefined,false,undefined,['saved','model']);
      if(!current()||base!==work.base)return;
      if(!files.saved)return {project:doc};
      const scene=parseScene(files,doc.passes.filter(p=>p.enabled).map(p=>p.id));
      // Keep the poster on expensive models. Spatial shaders don't sample the scene HDR.
      if(scene.saved.shape==='GLB'){
        if(!scene.model||scene.model.byteLength>4*1024*1024)return;
        const model=await loadModelFiles(scene.model,current);
        if(!model||!current())return;
        scene.model=model;
      }else scene.model=undefined;
      return {project:doc,scene};
    } },
  });
  card.setPoster(thumbnail);
  libraryCardActions(card, project, {
    load,
    onOpen: galleryPreview.suspend,
    favorite: async value => {
      await app.whenWritesSettled();
      const {before,after}=await store.archive.setFavorite(project.id, value);
      if(project.id===app.state.project.id && saveBase===before) saveBase=after;
      app.syncFavorite(project.id, value);
      await refreshSavedWorks();
    },
    save: async copy => {
      await store.copyWork(project.id,copy,thumbnail);
      await refreshSavedWorks();
    },
    contribute: work => showExampleContribution(work, download),
    remove: async () => {
      if (!confirm(t('将“{name}”移到回收站？之后可以恢复。', {name: project.name}))) return;
      if (workspace.document.state.id === project.id) {
        opened = false;
        if (autoTimer) clearTimeout(autoTimer);
        refreshSaveState();
      }
      await app.whenWritesSettled();
      await store.delete(project.id);
      saved = saved.filter(p => p.project.id !== project.id);
      renderGallery();
    },
  });
  return card;
}
function exampleCard(project: ShaderProject, category: string, key: string, description?: string) {
  const card = new ShaderGalleryCard().configure({
    project, category, description, open: () => void run(() => open(project, true)),
    preview: { player: galleryPreview, source: project },
  });
  card.classList.add('example-card');
  card.dataset.poster = key;
  return card;
}
function refreshPosters() {
  for (const card of document.querySelectorAll<ShaderGalleryCard>('shader-gallery-card[data-poster]')) {
    const key = card.dataset.poster!;
    card.setPoster(thumbnails.get(key), thumbnailFailures.has(key) ? '预览暂不可用' : '正在生成预览…');
  }
}
// A bundled project may also appear in the published catalog. Render it once
// while keeping independent previews for later revisions of the same project.
function publishedPoster(item:CatalogExample) {
  const sample=geometrySamples.find(s=>s.project.id===item.project.id);
  if(sample && JSON.stringify({...sample.project,updatedAt:item.project.updatedAt})===JSON.stringify(item.project))return sample.id;
  return 'published:'+item.id;
}
function renderPublishedExamples() {
  const section = $('published-examples'), status = $('published-examples-status');
  section.hidden = !publishedExamples.length && !publishedExamplesFailed;
  section.setAttribute('aria-busy', String(publishedExamplesLoading));
  $('published-examples-title').textContent = t('官方示例');
  $('retry-published-examples').textContent = t('重试');
  $('retry-published-examples').hidden = !publishedExamplesFailed || publishedExamplesLoading;
  status.hidden = !publishedExamplesFailed;
  status.textContent = t(publishedExamplesLoading ? '正在加载仓库示例…' : '仓库示例暂时无法加载。');
  const grid = $('published-example-cards');
  grid.replaceChildren(...publishedExamples.map(item => {
    const description = [
      t('作者 · {name}', {name: item.author ?? t('未署名')}),
      t('更新于 {date}', {date: exampleUpdatedAt(item)}),
    ].join(' · ');
    const card = exampleCard(item.project, item.category || t('官方示例'), publishedPoster(item), description);
    card.dataset.example = item.id;
    return card;
  }));
  refreshPosters();
}
async function refreshPublishedExamples() {
  if (publishedExamplesLoading) return;
  publishedExamplesStarted = publishedExamplesLoading = true;
  renderPublishedExamples();
  try {
    publishedExamples = await loadWebExamples($('published-examples').dataset.catalog || 'examples/index.json', new URL(location.href));
    publishedExamplesFailed = false;
  } catch {
    publishedExamplesFailed = true;
  } finally {
    publishedExamplesLoading = false;
    if (!disposed) renderPublishedExamples();
    if (!disposed && route === 'gallery' && publishedExamples.length) {
      await exampleThumbnailJob;
      if (route === 'gallery') void generateExampleThumbnails(false);
    }
  }
}
function renderGallery() {
  // Updating a poster must not detach a hovered, focused or pressed button.
  const grid = $('examples');
  if (!grid.childElementCount) grid.append(...samples.map(sample => exampleCard(sample.project, sample.category, sample.id)));
  const geometryGrid=$('geometry-examples');
  if(!geometryGrid.childElementCount)geometryGrid.append(...geometrySamples.map(sample=>exampleCard(sample.project,sample.category,sample.id)));
  refreshPosters();
  $('examples').setAttribute('aria-busy', String(Boolean(exampleThumbnailJob)));
  $('retry-example-previews').hidden = !thumbnailFailures.size || Boolean(exampleThumbnailJob);
  const query = $<HYInput>('gallery-search').value.toLowerCase();
  $('project-count').textContent = String(saved.length);
  // Thumbnail completion must not replace a saved card between pointer-down
  // and click, or the user's attempt to open their work is silently lost.
  const locale=getLocale();
  const filter=JSON.stringify(library.filter);
  if(savedGalleryState?.items===saved&&savedGalleryState.query===query&&savedGalleryState.locale===locale&&savedGalleryState.filter===filter)return;
  savedGalleryState={items:saved,query,locale,filter};
  const items = library.select(saved,{...library.filter,query});
  const savedGrid = $('saved-projects');
  savedGrid.querySelector<HTMLElement>('.card-menu:popover-open')?.hidePopover();
  savedGrid.replaceChildren(...items.map(savedCard));
  $('empty-gallery').hidden = items.length !== 0;
}
function imageDataUrl(result: { width: number; height: number; pixels: Uint8Array }, maxWidth = 480) {
  const canvas = document.createElement('canvas'); canvas.width = result.width; canvas.height = result.height;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(result.pixels), result.width, result.height), 0, 0);
  const output = document.createElement('canvas'); output.width = Math.min(maxWidth, result.width); output.height = Math.max(1, Math.round(output.width * result.height / result.width));
  output.getContext('2d')!.drawImage(canvas, 0, 0, output.width, output.height); return output.toDataURL('image/png');
}
function resumeThumbnails() {
  if (route === 'gallery' && !document.hidden) void generateExampleThumbnails(false);
}
document.addEventListener('visibilitychange', resumeThumbnails);
function generateExampleThumbnails(retryFailures = true): Promise<void> {
  // Keep completed posters across routes and resume only the missing ones.
  if (exampleThumbnailJob) return exampleThumbnailJob;
  const candidates = [
    ...[...samples,...geometrySamples].map(sample => ({id: sample.id, project: sample.previewProject ?? sample.project})),
    ...publishedExamples.map(item => ({id: publishedPoster(item), project: item.project})).filter(item=>item.id.startsWith('published:')),
  ];
  const missing = candidates.filter(({id}) => !thumbnails.has(id) && (retryFailures || !thumbnailFailures.has(id)));
  const active = () => !disposed && route === 'gallery' && !document.hidden;
  if (!active() || !missing.length) return Promise.resolve();
  missing.forEach(sample => thumbnailFailures.delete(sample.id));
  exampleThumbnailJob = (async () => {
    let canvas: HTMLCanvasElement | undefined, runtime: ShaderRuntime | undefined;
    try {
      if (!navigator.gpu) throw new Error('WebGPU unavailable');
      canvas = document.createElement('canvas'); canvas.className = 'thumb-render'; document.body.append(canvas);
      runtime = new ShaderRuntime(canvas);
      await runtime.initialize(); runtime.setVisible(false); runtime.setPlaying(false);
      for (const sample of missing) {
        if (!active()) break;
        try {
          const prepared = await runtime.prepare(previewProject(sample.project));
          if (!active()) { runtime.releasePrepared(prepared); break; }
          runtime.commit(prepared);
          for (let frame = 0; frame < (sample.id === 'feedback' ? 80 : 1); frame++) runtime.step();
          thumbnails.set(sample.id, imageDataUrl(await runtime.readImage()));
        } catch { if (active()) thumbnailFailures.add(sample.id); }
        if (!disposed && route === 'gallery') renderGallery();
      }
    } catch { if (active()) missing.forEach(sample => { if (!thumbnails.has(sample.id)) thumbnailFailures.add(sample.id); }); }
    finally { await runtime?.dispose().catch(() => {}); canvas?.remove(); }
  })().finally(() => {
    exampleThumbnailJob = undefined;
    if (active()) {
      renderGallery();
      // The gallery may have reopened or received new examples during the job.
      void generateExampleThumbnails(false);
    }
  });
  if (route === 'gallery') renderGallery();
  return exampleThumbnailJob;
}

async function start() {
  const initialRoute=location.hash.slice(1);
  if(/^device\/[a-f0-9]{48}$/.test(initialRoute))return (await import('./devicePreview.js')).devicePreview(initialRoute.slice(7));
  await workspace.start();
  if (sharedUIEnabled) sharedUI = mountWebSharedEditor(app, {
    ensurePreview: async () => { if (autoTimer) clearTimeout(autoTimer); return ensureRuntime(); },
    flushEditor: () => { app.setSource(app.state.activePass, editor.view.state.doc.toString(), editor.language); },
    previewModeChanged: () => { const {mode,mesh}=app.state.project.preview; workspace.runtime?.selectPreview(mode,mesh); },
    playbackChanged: () => {},
    compiled: () => { sync(); renderDiagnostics(); },
    saved: showSaveSuccess,
    exportProject: () => exportProject(),
  }, { canvas: $<HTMLCanvasElement>('shader-canvas'), editor: editor.view.dom,
    focusEditor: () => editor.view.focus(), measureEditor: () => editor.view.requestMeasure(),
    previewVisible: visible => workspace.runtime?.setVisible(visible && route === 'editor'),
  });
  if(sharedUI)saveIndicatorOff=sharedUI.controller.subscribe(state=>saveIndicator(state)+':'+saveMessage(state),()=>refreshSaveState());
  Object.defineProperty(window, 'haiyueEditor', { value: workspace.api, configurable: true });
  workspace.platform.rpc.connect(window.haiyueEditorIPC);
  workspace.onCompiled = renderDiagnostics;
  $('gallery-search').before(button('批量整理',()=>void run(async()=>{await (await import('./bulk.js')).organize(store,refreshSavedWorks,download)}),'secondary'))
  const tabs=workspaceTabs(app,editor,open,()=>saveBase,selectPass,productTools.launch,()=>void open(createPreferred()),store);
  workspace.onOpen = () => {
    saveBase=null;sceneEdit=undefined;
    const runtime=workspace.runtime;
    if(runtime)runtime.sceneRequest={id:app.state.project.id,draft:useSceneDraft};
    const draft=useSceneDraft;
    channelPicker.close();uploadTarget=undefined;
    editorReturnRoute = route === 'tutorial' ? 'tutorial/' + tutorial.currentId : route === 'practice' ? 'practice/'+practice.currentId : 'gallery';
    opened = true; openedRevision = workspace.document.revision; ++openSequence;
    editor.reset(); editor.show(app.state.activePass, sourceOf(workspace.document.state, app.state.activePass), languageOf(workspace.document.state, app.state.activePass));
    controlSignature = ''; revision = 0; setRoute('editor'); changed();
    openPromise = (async () => { const owner=app.state.session;await run(compile);
      const r=workspace.runtime;
      if(r&&app.state.session===owner){
        await r.sceneReady;
        if(app.state.session===owner){
          if(draft&&r.loadedSceneDraft&&!sceneEdit)recordScene(r);
          sync();
        }
      }
      if(app.state.session===owner){useSceneDraft=false;if(!readOnlyPayload)tabs.opened();}
     })();
  };
  workspace.document.subscribe(changed);
  Object.defineProperty(window, 'shaderEditor', { value: Object.freeze({
    open: (project: ShaderProject) => open(project), create: () => open(createPreferred()), compile,
    translateGlsl, translateHlsl, translateWgsl, exportShadertoy: () => exportShadertoy(workspace.document.serialize()), getProject: () => workspace.document.serialize(), getStatus: () => workspace.runtime?.status() ?? null, getSharedUI: () => sharedUI?.diagnostics() ?? null, getApplicationState: () => app.state, save,
  }), configurable: true });
  window.addEventListener('shaderlab-inspect',()=>{void run(()=>productTools.inspection())});
  window.addEventListener('shaderlab-functions',e=>void import('./functionLab.js').then(m=>m.functionLab((e as CustomEvent).detail)))
  const disposeCommands=installCommands(app,editor,selectPass,compile,save,exportProject,()=>creationTools.engineExport(true),tabs.layout,productTools.launch,()=>open(createPreferred()));
  bind('dismiss-notice', () => {
    $('notice').hidden = true;
    if (showingDraftNotice) {
      try { localStorage.setItem(draftNoticeKey, '1'); }
      catch { /* Storage may be disabled. The banner still closes for this page. */ }
    }
  });
  bind('new-project', () => open(createPreferred())); bind('empty-new', () => open(createPreferred()));
  const featured = samples.find(sample => sample.id === 'aurora') ?? samples[0]!;
  const hero = exampleCard(featured.project, featured.category, featured.id);
  hero.id = 'hero-example';
  $('gallery-hero').append(hero);
  bind('nav-practice',()=>setRoute('practice'));
  bind('spatial-lessons',async()=>{
    const {productDialog,productElement,action}=await import('./toolDialog.js');
    const panel=productDialog(L('3D 交互教程','Interactive 3D lessons'));
    for(const lesson of spatialLessons()){
      panel.body.append(productElement('h3',lesson.name),productElement('p',lesson.description),
        action(L('打开练习','Open exercise'),async()=>{panel.root.close();await open(lesson,true);}));
    }
  });
  bind('nav-tutorial', () => setRoute('tutorial'));
  window.addEventListener('hashchange', () => { void run(async () => {
    const hash = location.hash.slice(1);
    if(hash.startsWith('view/')){await showReadOnly(hash.slice(5));return;}
    clearReadOnly();
    if (hash === 'practice' || hash.startsWith('practice/')) setRoute(hash);
    else if (hash === 'tutorial' || hash.startsWith('tutorial/')) setRoute(hash);
    else if (hash === 'editor') { if (!opened) {if(!await tabs.resume())await open(createPreferred())} else setRoute('editor'); }
    else setRoute('gallery');
  }); });
  bind('nav-gallery', () => setRoute('gallery')); bind('back-gallery', () => {
    setRoute(editorReturnRoute);
    if (route === 'tutorial') {
      $('tutorial-title').focus({ preventScroll: true });
    }
  });
  bind('retry-example-previews', generateExampleThumbnails);
  bind('retry-published-examples', refreshPublishedExamples);
  document.querySelector<HTMLAnchorElement>('.brand')!.onclick = event => { event.preventDefault(); setRoute('gallery'); };
  bind('nav-editor', async () => { if (!opened) {if(!await tabs.resume())await open(createPreferred())} else { setRoute('editor'); await ensureRuntime(); } });
  bind('import-project', () => $<HTMLInputElement>('project-input').click());
  $<HTMLInputElement>('project-input').onchange = () => { void run(async () => {
    const input = $<HTMLInputElement>('project-input'), files=Array.from(input.files??[]),file = files[0]; input.value = ''; if (!file) return;
    if(/\.hybackup$/i.test(file.name)){
      if(files.length!==1)throw Error('每次请选择一个 App 工程包');
      const {restoreMobile}=await import('./portableBridge.js');
      const count=await restoreMobile(store,file);
      if(count){await refreshSavedWorks();notice('已恢复 '+count+' 条记录到本地作品库')}
      return;
    }
    if(/\.zip$/i.test(file.name)){
      const {restoreBackup}=await import('./backupRestore.js');
      const warnings:string[]=[];let restored:string[]=[];
      const count=await restoreBackup(store,files,{restored:ids=>restored=ids,warn:m=>warnings.push(m)});
      if(count!==undefined){
        await refreshSavedWorks();
        if(restored.length===1)await recovery.openWork(restored[0]!);
        notice(['恢复作品 '+count,...warnings].join(' · '),!!warnings.length);
      }
      return;
    }
    if(files.length!==1)throw Error('请选择一个工程或一套 ZIP 分包');
    pendingImport = file;
    if(opened&&workspace.document.dirty)await app.saveDraft();
    if (await app.pick(true)) { void workspace.runtime?.setSoundAudible(false); workspace.onOpen?.(); await openPromise; }
  }); };
  if (!sharedUI) bind('save-project', save);
  if (!sharedUI) bind('export-project', exportProject);
  // The explicit legacy rollback retains its historical conversion dialogs.
  if (!sharedUI) {
    const actions=document.querySelector('.project-actions')!;
    const glsl=button('GLSL → WGSL',()=>{
      const project=workspace.document.state,source=app.state.activePass==='common'?project.commonGlsl:passOf(project as ShaderProject,app.state.activePass).glsl;
      translation=null;$<HTMLButtonElement>('apply-glsl').disabled=true;wgslPreview.show('');
      if(source!==undefined)glslEditor.value=source;
      $('glsl-messages').classList.remove('error');
      $('glsl-messages').textContent=app.state.activePass==='common'?'Common 只需公共定义，无需 mainImage / mainSound；宏与函数会参与其他 Pass 的转换。':'转换时会自动加入已导入的 Common GLSL。';
      $<HTMLDialogElement>('glsl-dialog').showModal();glslEditor.focus();
    },'quiet');glsl.id='glsl-button';
    const shadertoy=button('导出 GLSL',showShadertoyExport,'quiet');shadertoy.append(icon('arrow-up-right',14));shadertoy.id='shadertoy-button';actions.prepend(glsl,shadertoy);
  }
  if (!sharedUI) $<HTMLInputElement>('project-name').onchange = () => { void run(() => app.dispatch({ type: 'project.rename', name: $<HTMLInputElement>('project-name').value.trim() || 'Untitled shader' })); };
  const search = $<HYInput>('gallery-search');
  search.addEventListener('input', renderGallery);
  search.addEventListener('search', () => { search.focus(); renderGallery(); });
  const recoveryActions=document.createElement('div');recoveryActions.className='recovery-actions';for(const[label,action]of [['恢复草稿',recovery.drafts],['回收站',recovery.trash],['本地存储',()=>storagePanel(store,refreshSavedWorks)]] as const){const control=button(label,action);control.dataset.recoveryLabel=label;recoveryActions.append(control);}document.querySelector('.my-work .section-heading')!.append(recoveryActions);
  const history=button('版本历史',recovery.history,'quiet');history.id='project-history';history.dataset.recoveryLabel='版本历史';document.querySelector('.project-bar')!.append(history);
  for (const [name, label, action] of [['undo','撤销',()=>replayProject()],['redo','重做',()=>replayProject(true)]] as const) {
    const control = button('', action, 'quiet'); control.id = name + '-source';
    control.append(icon(name, 18)); control.title = control.ariaLabel = t(label);
    $('builtin-variables-button').before(control);
  }
  $('add-pass-menu').addEventListener('item-select', event => {
    const pass = (event as CustomEvent<HYDropdownSelectDetail>).detail.value as CodeId;
    if (!['common', 'sound', ...PASS_IDS].includes(pass) || codeTabs(workspace.document.state).includes(pass)) return;
    // Begin AudioContext.resume synchronously in the menu's user gesture, before GPU work.
    const runtime = workspace.runtime, projectId = workspace.document.state.id, owner = openSequence;
    const audio = pass === 'sound' && runtime ? runtime.setSoundAudible(true).then(() => true, error => { notice(String(error), true); return false; }) : Promise.resolve(false);
    workspace.addPass(pass);app.setSource(pass,preferredSource(pass,preferences().shaderLanguage),preferences().shaderLanguage); selectPass(pass);
    document.querySelector<HTMLButtonElement>(`#pass-tabs [data-pass="${pass}"]`)?.focus();
    void run(async () => {
      const armed = await audio;
      if (workspace.document.state.id !== projectId || owner !== openSequence) return;
      if (autoTimer) clearTimeout(autoTimer);
      if (armed && workspace.document.state.sound.enabled) app.dispatch({ type: 'preview.play', value: true });
      await compile();
    });
  });
  $('add-pass').addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown') return;
    event.preventDefault(); $<HYDropdown>('add-pass-menu').show();
    $<HYDropdown>('add-pass-menu').shadowRoot?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  });
  $('code-language').addEventListener('value-change', () => { void run(async () => {
    const select = $<HYSelect>('code-language');
    const language = select.value as ShaderLanguage;
    select.disabled = true;
    try {const plan=await app.prepareLanguageConversion(app.state.activePass,language);if(plan&&await recovery.review(plan))notifications.success({ key: 'source-conversion', message: t('已转换为 {language}',{language:LANGUAGE_LABELS[language]}), duration: 3,placement:'bottomRight' });}
    catch (error) { notifications.error({ key: 'source-conversion', message: '代码转换失败', description: error instanceof Error ? error.message : String(error) }); }
    finally { select.disabled = false; select.value = languageOf(workspace.document.state, app.state.activePass); sync(); renderDiagnostics(); }
  }); });
  $('detect-language').addEventListener('checked-change', () => { editor.autoDetect = $<HYCheckbox>('detect-language').checked; });
  bind('view-wgsl', () => showGenerated(app.state.activePass));
  $('shadertoy-pass').addEventListener('value-change', renderShadertoyExport);
  bind('copy-shadertoy', async () => {
    const result = shadertoyBundle?.passes.find(p => p.pass === $<HYSelect>('shadertoy-pass').value);
    if (!result?.code) return;
    try { await navigator.clipboard.writeText(result.code); notice(result.label + ' GLSL 已复制。'); }
    catch { shadertoyPreview.view.dispatch({ selection: { anchor: 0, head: shadertoyPreview.view.state.doc.length } }); shadertoyPreview.view.focus(); notice('请按 Ctrl / ⌘ + C 复制已选中的代码。'); }
  });
  bind('download-shadertoy', () => {
    const result = shadertoyBundle?.passes.find(p => p.pass === $<HYSelect>('shadertoy-pass').value);
    if (result?.code) download(result.code, `${basename()}-${result.pass}.glsl`, 'text/plain');
  });
  bind('download-shadertoy-all', () => { if (shadertoyBundle) download(JSON.stringify(shadertoyBundle, null, 2), `${basename()}-shadertoy.json`, 'application/json'); });
  bind('compile', compile);
  $('auto-run').addEventListener('checked-change', () => { if ($<HYCheckbox>('auto-run').checked) void run(compile); else if (autoTimer) clearTimeout(autoTimer); });
  const modelPicker = $<HTMLInputElement>('model-input'), viewport=$('viewport');
  let modelSession='',importSequence=0;
  const applyModel=async(files:File[],owner:string)=>{
    const runtime=workspace.runtime,seq=++importSequence;
    if(!runtime||runtime.projectId!==app.state.project.id||owner!==app.state.session)throw Error(t('请先运行作品'));
    const current=()=>!disposed&&seq===importSequence&&owner===app.state.session&&runtime===workspace.runtime;
    const bytes=await loadModelFiles(files,current);
    if(!bytes||!current())return;
    const geometry=readMesh(bytes);
    app.dispatch({type:'preview.mode',mode:'scene',mesh:app.state.project.preview.mesh});
    runtime.setMode('scene');
    runtime.replaceModel(bytes,geometry);
    runtime.chooseOutput('Basic');
    runtime.sceneEdited();
    sync();
  };
  modelPicker.onchange=()=>{
    const files=Array.from(modelPicker.files??[]);modelPicker.value='';
    if(files.length)void run(()=>applyModel(files,modelSession));
  };
  const dragging=(e:DragEvent)=>e.dataTransfer?.types.includes('Files')&&!readOnlyPayload;
  viewport.addEventListener('dragover',e=>{
    if(!dragging(e))return;
    e.preventDefault();e.dataTransfer!.dropEffect='copy';viewport.classList.add('model-drop');
  });
  viewport.addEventListener('dragleave',e=>{
    if(!viewport.contains(e.relatedTarget as Node|null))viewport.classList.remove('model-drop')
  });
  viewport.addEventListener('drop',e=>{
    viewport.classList.remove('model-drop');
    if(!dragging(e))return;
    e.preventDefault();
    const files=Array.from(e.dataTransfer!.files);
    void run(()=>applyModel(files,app.state.session));
  });
  $('shader-space').addEventListener('value-change',()=>void run(async()=>{
    sharedUI?.controller.flushEdits();
    const mode=$<HYSelect>('shader-space').value;
    if((mode!=='surface'&&mode!=='volume'&&mode!=='image')||languageOf(app.state.project,'image')!=='wgsl')return;
    const code=passOf(app.state.project as ShaderProject,'image').code;
    if((spatialMode(code)??'image')===mode)return;
    app.setCode('image',withSpatialMode(code,mode));
    selectPass('image');
    await compile();
  }));
  $('preview-mode').addEventListener('value-change', () => { void run(() => {
    const value=$<HYSelect>('preview-mode').value;
    ++importSequence;
    if(value==='upload'){
      modelSession=app.state.session;
      sharedHostState=undefined;sync();modelPicker.click();return;
    }
    const runtime=workspace.runtime;
    if(value==='model'&&runtime?.modelData){
      const mesh=readMesh(runtime.modelData);
      app.dispatch({type:'preview.mode',mode:'scene',mesh:app.state.project.preview.mesh});
      runtime.setMode('scene');runtime.chooseMesh('GLB',mesh);runtime.sceneEdited();
    }else workspace.preview(value==='canvas'?'canvas':'scene',value==='canvas'?workspace.document.state.preview.mesh:value as PreviewMesh);
    sync();
  }); });
  const mode = (mode: PreviewMode) => { workspace.preview(mode, $<HYSelect>('mesh-select').value as PreviewMesh); };
  if (!sharedUI) {
  bind('mode-canvas', () => mode('canvas')); bind('mode-scene', () => mode('scene'));
  $('mesh-select').addEventListener('value-change', () => { void run(() => mode('scene')); });
  $('preview-scale').addEventListener('value-change', () => { void run(async () => { app.dispatch({ type: 'preview.scale', value: Number($<HYSelect>('preview-scale').value) as PreviewScale }); await compile(); }); });
  }
  $('pass-enabled').addEventListener('checked-change', () => { void run(async () => { if (app.state.activePass === 'common') return; workspace.setEnabled(app.state.activePass, $<HYCheckbox>('pass-enabled').checked); await compile(); }); });
  if (!sharedUI) { bind('play-pause', () => app.dispatch({ type: 'preview.play', value: !app.state.playing })); bind('reset-time', () => app.dispatch({ type: 'preview.reset' })); bind('step-frame', () => app.dispatch({ type: 'preview.step' })); }
  bind('reset-camera', () => {workspace.runtime?.resetCamera();workspace.runtime?.sceneEdited()});
  bind('fullscreen', () => document.fullscreenElement ? document.exitFullscreen() : $('viewport').requestFullscreen());
  bind('capture', async () => { const result = await (await ensureRuntime()).readImage(); const url = imageDataUrl(result, result.width); const a = document.createElement('a'); a.href = url; a.download = `${basename()}.png`; a.click(); });
  for (const kind of ['image', 'video'] as const) $<HTMLInputElement>(kind === 'video' ? 'video-input' : 'texture-input').onchange = () => { void run(async () => {
    const input = $<HTMLInputElement>(kind === 'video' ? 'video-input' : 'texture-input'), file = input.files?.[0],target=uploadTarget; input.value = '';uploadTarget=undefined;if (!file||!target) return;assertChannelTarget(target);
    if (kind === 'image' && (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > LIMITS.imageBytes)) throw new Error('请选择不超过 8 MB 的 PNG、JPEG 或 WebP 图片。');
    if (kind === 'video' && (!['video/mp4', 'video/webm'].includes(file.type) || file.size > LIMITS.videoBytes)) throw new Error('请选择不超过 24 MB 的 MP4 或 WebM 视频。');
    const pass = target.pass, index = target.index;
    const resource = workspace.api.putResource(new Uint8Array(await file.arrayBuffer()));
    try {
      const response = await workspace.api.execute({ apiVersion: '1', requestId: crypto.randomUUID(), operation: kind === 'video' ? 'shader.video.upload' : 'shader.texture.upload', documentId: workspace.document.identity.id, expectedRevision: workspace.document.revision, params: { resourceId: resource.resourceId, name: file.name.slice(0, 160), mimeType: file.type } });
      if (response.status !== 'completed') throw new Error(response.error.message);
      assertChannelTarget(target);workspace.setChannel(pass, index, { kind, assetId: (response.value as { assetId: string }).assetId });await compile();channelPicker.refresh();
    } catch(error){channelPicker.report(error instanceof Error?error.message:String(error));throw error;}finally { workspace.api.releaseResource(resource.resourceId); }
  }); };
  bind('sound-toggle', async () => {
    const runtime = workspace.runtime; if (!runtime) return;
    await runtime.setSoundAudible(!runtime.status().sound.audible);
    if (runtime.status().sound.audible) app.dispatch({ type: 'preview.play', value: true });
    $('sound-toggle').textContent = runtime.status().sound.audible ? '静音' : '开启声音';
    $('sound-toggle').setAttribute('aria-pressed', String(runtime.status().sound.audible));
  });
  $('sound-duration').addEventListener('value-change', () => { void run(() => workspace.configureSound({ duration: Number($<HYSelect>('sound-duration').value) })); });
  $('sound-volume').addEventListener('value-change', () => { void run(() => workspace.configureSound({ volume: Number($<HYSelect>('sound-volume').value) })); });
  bind('sound-export', async () => {
    const button = $<HTMLButtonElement>('sound-export'); button.disabled = true; button.textContent = t('正在导出…');
    try { const bytes = await workspace.runtime?.exportSound(workspace.document.state.sound.duration); if (!bytes) throw new Error('请先运行 Sound。'); download(bytes, `${basename()}.wav`, 'audio/wav'); }
    finally { button.disabled = false; button.textContent = t('导出 WAV'); }
  });
  bind('help-button', () => $<HTMLDialogElement>('help-dialog').showModal());
  bind('translate-glsl', translateSource);
  bind('apply-glsl', async () => { if (!translation) return; workspace.applyGlsl(app.state.activePass, glslEditor.value); editor.show(app.state.activePass, sourceOf(workspace.document.state, app.state.activePass), languageOf(workspace.document.state, app.state.activePass)); $<HTMLDialogElement>('glsl-dialog').close(); await compile(); });
  bind('gpu-retry', () => recoverPreview());
  const timeControl=$('time-label');timeControl.role='button';timeControl.tabIndex=0;timeControl.style.cursor='pointer';timeControl.title='Timeline · 60 FPS';
  timeControl.onclick=()=>void run(productTools.timeline);
  timeControl.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();timeControl.click();}};
  const workbench = installWorkbench({app,
    parameters: () => { void run(productTools.parameters); },
    hya: () => { void run(() => creationTools.engineExport(true)); },
    project: () => { void run(() => { sharedUI?.controller.flushEdits(); exportProject(); }); },
    portable:()=>void run(async()=>{
      sharedUI?.controller.flushEdits();
      const {toMobile}=await import('./portableBridge.js');
      const doc=app.snapshot(),r=workspace.runtime;
      if(r?.projectId!==doc.id)throw Error('请先运行当前作品');
      await r.input.flushHits();
      if(r.projectId!==doc.id)throw Error('已切换作品');
      download(toMobile(doc,r.sceneSnapshot(),r.input.track),basename()+'.hybackup','application/octet-stream')
    }),
    full:()=>void run(async()=>{
      sharedUI?.controller.flushEdits();
      const snapshot=workspace.document.serialize(),name=basename();
      const {fullBackup}=await import('./backupPack.js');
      const parts=await fullBackup(snapshot,workspace.runtime);
      if(parts.length===1){download(parts[0]!,name+'.zip','application/zip');return}
      const {productDialog,action}=await import('./toolDialog.js');
      const panel=productDialog('完整工程 · 请下载全部分包，导入时一起选择');
      parts.forEach((part,i)=>{
        const title=name+'-'+(i+1)+'.zip';
        panel.body.append(action(title,()=>download(part,title,'application/zip')));
      });
    }),
    engine: () => { void run(() => creationTools.engineExport()); },
    glsl: () => { void run(showShadertoyExport); },
    image: () => productTools.sharing('png'),
    media: () => productTools.sharing('video'),
    audio: () => $('sound-export').click(),
  });
  window.addEventListener('keydown', event => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { if(route!=='editor')return;event.preventDefault();void run(save); } });
  window.addEventListener('beforeunload', event => { if(opened&&workspace.document.dirty)void app.saveDraft().catch(()=>{});if (hasUnsavedChanges()) { event.preventDefault(); event.returnValue = ''; } });
  window.addEventListener('pagehide', () => { const closing=opened&&workspace.document.dirty?app.saveDraft():app.whenWritesSettled().then(()=>false);disposed = true;if(draftTimer)clearTimeout(draftTimer); if (autoTimer) clearTimeout(autoTimer); document.removeEventListener('visibilitychange', resumeThumbnails);saveIndicatorOff();localeOff();tabs.dispose();window.removeEventListener('shaderlab-snippet',collectSnippet);disposeCommands();workbench.dispose();productTools.dispose();library.dispose();disposeSettings();uploadCube.dispose(); channelPicker.dispose();sharedUI?.dispose(); notifications.remove();toasts.remove(); disposeUI(); tutorial.dispose(); practice.dispose(); wgslPreview.destroy(); generatedPreview.destroy(); shadertoyPreview.destroy(); glslEditor.destroy(); editor.destroy();void closing.catch(()=>{}).finally(async()=>{await workspace.dispose();await store.close();}); }, { once: true });
  window.haiyueEditorHost?.onSaveAndClose(async () => { const session=app.state.session;try { await save(); return session===app.state.session&&!workspace.document.dirty; } catch { return false; } });
  try { await refreshSavedWorks(); } catch (error) { notice(`无法读取 Gallery：${String(error)}。原有数据保留，可导入工程继续创作。`, true); }
  let recoveredDrafts = 0;
  try {
    const {items,unreadable} = await store.archive.listDrafts();
    recoveredDrafts = items.length;
    const messages = [];
    const showDraftNotice = recoveredDrafts > 0 && shouldShowDraftNotice();
    if (showDraftNotice) messages.push(t('发现 {count} 份恢复草稿，可继续之前的创作。', {count:recoveredDrafts}));
    if (unreadable.length) messages.push(t('有 {count} 个作品暂时无法读取，原始数据已保留。', {count:unreadable.length}));
    if (messages.length) notice(messages.join(' '), unreadable.length > 0, showDraftNotice);
  } catch (error) { notice(String(error), true); }
  renderGallery(); $('app').setAttribute('aria-busy', 'false');
  // Opening a project through desktop IPC can finish while the gallery loads.
  if(opened||location.hash.slice(1)!==initialRoute)return;
  if(initialRoute.startsWith('view/'))await showReadOnly(initialRoute.slice(5));
  else if (initialRoute === 'editor') {
    if(await tabs.resume())return;
    let latest:Awaited<ReturnType<typeof store.loadWork>>=null;
    if(saved[0])try{latest=await store.loadWork(saved[0].project.id);}catch(error){notice(String(error),true);}
    if(!opened&&location.hash.slice(1)===initialRoute){
      await open(latest?.project ?? createPreferred(),false,latest?.base??null);if(recoveredDrafts)void run(recovery.drafts);
    }
  }
  else if (initialRoute === 'practice' || initialRoute.startsWith('practice/')) setRoute(initialRoute);
  else if (initialRoute === 'tutorial' || initialRoute.startsWith('tutorial/')) setRoute(initialRoute);
  else setRoute('gallery');
}
void run(start);
