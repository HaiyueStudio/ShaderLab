import {StackLayout,Label,TextField,TextView,Switch,File,knownFolders,path,type Page} from '@nativescript/core';
import {confirmNative} from './confirmation';
import {hyShowNativeOverlay} from '@haiyue/native/ui';
import {nativeAction, paintNativeIcon, pickNative} from './presentation';
import {shaderTheme} from '../../../shared/dist/views/presentation.js';
import {getLocale,localizeText,t} from '../../../shared/dist/views/i18n.js';
import {CREATION_KINDS,filterCreations,insertCreationFunction,applyCreationPreset,instantiateTemplate,type CreationKind,type CreationItem} from '../../../shared/dist/domain/creationLibrary.js';
import {BUILTIN_CREATIONS} from '../../../shared/dist/domain/creationSeeds.js';
import {languageOf,sourceOf} from '../../../shared/dist/domain/sourceLanguage.js';
import {ENGINE_TARGETS, ENGINE_TARGET_NAMES, effectArchive, type EngineTarget} from '../../../shared/dist/domain/engineExport.js';
import {engineExportDescription, engineExportMessages} from '../../../shared/dist/views/engineExport.js';
import type {CreationLibrary} from '../../../shared/dist/application/creation-library.js';
import type {ShaderProject} from '../project';
import type {NativeProductPorts} from './product-tools';
import type {createEngineManifest,createEnginePackage} from '../../../web/src/enginePackage.js';
import {pickFile,shareFile,writeBytes} from '../files';
import {DEFAULT_HYA_EXPORT,hyaExportOptions} from '../../../shared/dist/domain/hyaExport.js';
const L=localizeText;
const kindName=(kind:CreationKind)=>L({function:'函数',template:'效果模板',preset:'参数预设'}[kind],{function:'Functions',template:'Effect templates',preset:'Parameter presets'}[kind]);
function text(value:string,cls=''){const v=new Label();v.text=value;v.textWrap=true;v.className=cls;v.marginBottom=8;return v;}
function body(){const v=new StackLayout();v.padding=16;return v;}
function field(host:StackLayout,label:string,value='',id?:string){host.addChild(text(label,'muted'));const v=new TextField();v.text=value;v.hint=label;v.accessibilityLabel=label;v.autocorrect=false;v.autocapitalizationType='none';v.marginBottom=10;if(id)v.id=v.accessibilityIdentifier=id;host.addChild(v);return v;}
function panel(page:Page,title:string,content:StackLayout){const modal=hyShowNativeOverlay(page,{title,content,theme:shaderTheme,kind:'drawer',width:700,closeLabel:L('关闭','Close')});const leave=()=>modal.close();page.on('navigatingFrom',leave);void modal.closed.finally(()=>page.off('navigatingFrom',leave));return modal;}
export interface NativeCreationPorts extends NativeProductPorts{library:CreationLibrary;selection():string;open(project:ShaderProject):Promise<void>;manifest(project:ShaderProject):ReturnType<typeof createEngineManifest>;package(project:ShaderProject,target?:EngineTarget):ReturnType<typeof createEnginePackage>}
export async function nativeCreationLibrary(p:NativeCreationPorts){p.flush();const owner=p.app.state.session,pass=p.app.state.activePass,language=languageOf(p.app.state.project,pass),captured=p.selection(),content=body(),error=text(''),tabs=new StackLayout(),list=new StackLayout(),save=body();let kind:CreationKind='function',favorites=false,query='',snapshot=await p.library.inspect();content.addChild(error);
 const modal=panel(p.page,L('创作素材库','Creation library'),content);modal.page.accessibilityIdentifier='creation-library';
 const assert=()=>{if(owner!==p.app.state.session)throw Error(L('作品已切换，请重新打开素材库','Project changed. Reopen the library.'));};
 const action=(host:StackLayout,label:string,fn:()=>unknown,id?:string)=>{const b=nativeAction(label);if(id)b.id=b.accessibilityIdentifier=id;b.marginBottom=6;b.on('tap',()=>{if(!b.isEnabled)return;b.isEnabled=false;error.text='';void Promise.resolve().then(()=>{assert();return fn();}).catch(e=>error.text=String(e instanceof Error?e.message:e)).finally(()=>b.isEnabled=true);});host.addChild(b);return b;};
 tabs.orientation='horizontal';for(const value of CREATION_KINDS){const button=action(tabs,kindName(value),()=>{kind=value;draw();},'creation-kind-'+value);button.width='33%';}content.addChild(tabs);
 const paintFavorite=(control:ReturnType<typeof nativeAction>,selected:boolean)=>{
  paintNativeIcon(control,selected?'star-selected':'star',18,'12 center');control.paddingLeft=32;control.accessibilityState=selected?'selected':undefined;
 };
 const search=field(content,L('搜索素材','Search assets'));search.on('textChange',()=>{query=search.text??'';draw();});const favorite=action(content,L('只看收藏','Favorites'),()=>{favorites=!favorites;paintFavorite(favorite,favorites);draw();});paintFavorite(favorite,false);content.addChild(list);content.addChild(save);
 const reload=async()=>{snapshot=await p.library.inspect();draw();};
 function draw(){
  const {items,unreadable}=snapshot;
  list.removeChildren();save.removeChildren();
  if(unreadable.length){
   const label=L('删除损坏记录','Delete unreadable entries');
   list.addChild(text(L('以下素材无法读取，已保留并跳过导出','Unreadable assets retained and excluded from export')+' · '+unreadable.join(', ')));
   action(list,label,async()=>{
    if(!await confirmNative(list,{title:label,message:L('此操作无法撤销。','This cannot be undone.')+'\n'+unreadable.join(', '),accept:label,destructive:true}))return;
    await p.library.discardUnreadable(unreadable);
    await reload();
   });
  }
  list.addChild(text(kindName(kind),'section'));const authored=(item:CreationItem)=>BUILTIN_CREATIONS.some(seed=>seed.id===item.id&&seed.name===item.name&&seed.description===item.description);const found=filterCreations(items,kind,'',favorites).filter(item=>!query||[item.name,item.description,...item.tags,...(authored(item)?[t(item.name),t(item.description)]:[])].join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase()));if(!found.length)list.addChild(text(L('没有匹配素材','No matching assets'),'muted'));
  for(const item of found){const card=body();card.className='card';card.addChild(text(authored(item)?t(item.name):item.name,'section'));card.addChild(text(authored(item)?t(item.description):item.description,'muted'));card.addChild(text(item.tags.join(' · '),'muted'));const star=action(card,item.favorite?t('取消收藏'):L('收藏','Favorite'),async()=>{await p.library.save({...item,favorite:!item.favorite});await reload();});paintFavorite(star,!!item.favorite);
   action(card,L('查看内容','View contents'),()=>{const detail=body(),source=new TextView();source.editable=false;source.height=340;source.fontFamily='monospace';source.fontSize=12;source.text=item.kind==='function'?item.sources[language]??L('没有当前语言版本','No current language version'):item.kind==='preset'?item.parameters.map(v=>`iParams[${v.slot}] · ${v.name} (${v.kind}) = ${v.value}`).join('\n'):item.project.passes.filter(v=>v.enabled).map(v=>v.id+'\n'+sourceOf(item.project,v.id)).join('\n\n');detail.addChild(source);panel(modal.page,item.name,detail);});
   const use=action(card,item.kind==='template'?L('由模板创建作品','Create from template'):item.kind==='function'?L('插入到当前页顶部','Insert at module top'):L('应用参数预设','Apply parameter preset'),async()=>{p.flush();assert();if(item.kind==='template'){await p.open(instantiateTemplate(item,crypto.randomUUID(),new Date().toISOString()));modal.close();}else if(item.kind==='function'){if(p.app.state.activePass!==pass||languageOf(p.app.state.project,pass)!==language)throw Error('Pass / language changed');p.app.setSource(pass,insertCreationFunction(sourceOf(p.app.state.project,pass),item,language),language);p.changed();modal.close();}else{const values=applyCreationPreset(p.app.state.project.parameters??[],item);p.app.configureParameters(values);p.runtime()?.setParameters(values);p.changed();error.text=L('已应用参数预设','Parameter preset applied');}},'creation-use-'+item.id);if(item.kind==='function')use.isEnabled=!!item.sources[language];
   if(!BUILTIN_CREATIONS.some(v=>v.id===item.id))action(card,L('删除素材','Delete asset'),async()=>{await p.library.remove(item.id);await reload();});list.addChild(card);
  }
  save.addChild(text(L('收藏自己的素材','Save your own asset'),'section'));const name=field(save,L('素材名称','Asset name'),kind==='template'?p.app.state.project.name:'','creation-name'),description=field(save,L('用途说明','Description')),tags=field(save,L('标签（逗号分隔）','Tags (comma separated)'));name.maxLength=120;description.maxLength=2000;let source:TextView|undefined;
  if(kind==='function'){save.addChild(text(L('选中编辑器内的辅助函数后打开素材库，或在下方粘贴。插入位于页顶，可撤销。','Select helper functions before opening the library, or paste below. Inserts at module top with undo.'),'muted'));source=new TextView();source.text=captured||(pass==='common'?sourceOf(p.app.state.project,'common'):'');source.height=140;source.fontFamily='monospace';source.id=source.accessibilityIdentifier='creation-source';save.addChild(source);}
  action(save,L('保存到素材库','Save to library'),async()=>{p.flush();const base={id:crypto.randomUUID(),name:name.text?.trim()??'',description:description.text?.trim()??'',tags:[...new Set((tags.text??'').split(/[,，]/).map(v=>v.trim()).filter(Boolean))],favorite:true,updatedAt:new Date().toISOString()},item:CreationItem=kind==='function'?{...base,kind,sources:{[language]:source!.text??''}}:kind==='template'?{...base,kind,project:p.app.snapshot()}:{...base,kind,parameters:[...p.app.state.project.parameters??[]]};await p.library.save(item);await reload();},'creation-save');
 }
 action(content,L('导入素材包','Import library'),async()=>{const file=await pickFile('project');if(!file)return;if(File.fromPath(file).size>64*1024*1024)throw Error('Library exceeds 64 MB');const result=await p.library.import(await File.fromPath(file).readText());await reload();error.text=L('导入完成','Imported')+` · +${result.added} / ${result.skipped} skipped / ${result.conflicts} copies`;},'creation-import');
 action(content,L('导出素材库','Export library'),async()=>{const file=path.join(knownFolders.temp().path,'ShaderLab-library.hylib');await File.fromPath(file).writeText(await p.library.export());await shareFile(file);},'creation-export');draw();return modal;
}
export function nativeEngineExport(p: NativeCreationPorts, hya = false) {
  p.flush();
  let target: EngineTarget = 'haiyue';
  let closed = false;
  let exporting = false;
  const content = body(), status = text('', 'muted'), description = text('', 'muted');
  const selector = nativeAction(ENGINE_TARGET_NAMES[target]);
  selector.id = selector.accessibilityIdentifier = 'engine-export-target';
  const download = nativeAction(t(hya ? '导出 HYA 素材' : '导出引擎 ZIP'));
  download.id = download.accessibilityIdentifier = hya ? 'hya-export-download' : 'engine-export-download';
  if (!hya) {content.addChild(text(t('目标引擎')));content.addChild(selector);}
  content.addChild(description);
  const settings = body(), inputs = (['width','height','duration'] as const).map((key,index) => {
    const input = field(settings,t(['画面宽度','画面高度','播放时长（秒）'][index]!),String(DEFAULT_HYA_EXPORT[key]),'hya-export-'+key);
    input.keyboardType = 'number'; return input;
  });
  const include = new Switch();include.checked=false;include.id='hya-include-project';
  settings.addChild(text(t('附带完整工程（含未使用的素材及源码）')));settings.addChild(include);
  const loop = new Switch();loop.checked = true;loop.id = loop.accessibilityIdentifier = 'hya-export-loop';loop.accessibilityLabel = t('循环播放');
  const unlimited = new Switch();unlimited.checked = DEFAULT_HYA_EXPORT.unlimited;unlimited.id = unlimited.accessibilityIdentifier = 'hya-export-unlimited';unlimited.accessibilityLabel = t('持续播放（不限时长）');
  settings.addChild(text(t('持续播放（不限时长）')));settings.addChild(unlimited);
  settings.addChild(text(t('循环播放')));settings.addChild(loop);
  const playbackNote = text(t('持续推进时间并保留反馈，直到手动停止。'),'muted');settings.addChild(playbackNote);
  function syncPlayback(){inputs[2]!.isEnabled=!exporting&&!unlimited.checked;loop.isEnabled=!exporting&&!unlimited.checked;playbackNote.visibility=unlimited.checked?'visible':'collapse';}
  unlimited.on('checkedChange',syncPlayback);
  if(hya)content.addChild(settings);
  content.addChild(status);content.addChild(download);
  const modal = panel(p.page, t(hya ? '导出 HYA 素材' : '导出到引擎'), content);
  modal.page.accessibilityIdentifier = hya ? 'hya-export' : 'engine-export';
  void modal.closed.then(() => closed = true);

  function update() {
    selector.text = ENGINE_TARGET_NAMES[target];
    selector.accessibilityLabel = t('目标引擎') + ' · ' + ENGINE_TARGET_NAMES[target];
    description.text = hya ? t('实时 Shader、参数、预设与静态纹理保存在单个 HYA 文件中。需要 Haiyue 的 HYA Shader 扩展；循环时重置反馈。') : engineExportDescription(target);
    const issues = engineExportMessages(p.app.state.project, target);
    status.text = issues.join('\n');
    download.isEnabled = issues.length === 0;
  }
  selector.on('tap', async () => {
    const choice = await pickNative(selector, '目标引擎',
      ENGINE_TARGETS.map(value => ({value, label: ENGINE_TARGET_NAMES[value]})), target);
    if (closed || !choice) return;
    target = choice as EngineTarget;
    update();
  });
  download.on('tap', async () => {
    if (exporting || !download.isEnabled) return;
    p.flush();
    update();
    if (!download.isEnabled) return;
    selector.isEnabled = download.isEnabled = false;
    exporting = true;for(const input of [...inputs,loop,unlimited,include])input.isEnabled = false;
    status.text = t('正在编译并打包…');
    try {
      const {snapshot,matches:current}=p.app.renderingSnapshot();
      const matches=()=>!closed&&current();
      const options = hya ? hyaExportOptions({width:Number(inputs[0]!.text),height:Number(inputs[1]!.text),duration:Number(inputs[2]!.text),loop:loop.checked,unlimited:unlimited.checked}) : undefined;
      await p.compile();
      if (!matches()) throw Error(t('作品已修改，已取消导出'));
      if (p.app.state.compile.status !== 'ready') throw Error(t('请先修复编译错误'));
      let bytes:Uint8Array,filename:string;
      if(hya){
        const manifest=await p.manifest(snapshot);
        if(!matches())throw Error(t('作品已修改，已取消导出'));
        const {createHyaAsset}=await import('../../../web/src/hyaPackage.js');
        if(!matches())throw Error(t('作品已修改，已取消导出'));
        const asset=createHyaAsset(snapshot,manifest,options,include.checked);bytes=asset.bytes;filename=asset.filename;
      }else{
        const result=await p.package(snapshot,target);
        if(!matches())throw Error(t('作品已修改，已取消导出'));
        bytes=effectArchive(result.files);filename=target === 'haiyue' ? 'ShaderLab-effect.zip' : 'ShaderLab-' + target + '.zip';
      }
      if(!matches())throw Error(t('作品已修改，已取消导出'));
      const file = path.join(knownFolders.temp().path, filename);
      writeBytes(file, bytes);
      status.text = t(hya ? 'HYA 素材已导出，Shader 与参数可在播放器中实时运行。' : '导出完成，接入步骤见包内 README.md');
      await shareFile(file);
    } catch (error) {
      status.text = t(String(error instanceof Error ? error.message : error));
    } finally {
      selector.isEnabled = true;
      exporting = false;for(const input of [...inputs,loop,unlimited,include])input.isEnabled = true;
      syncPlayback();
      download.isEnabled = engineExportMessages(p.app.state.project, target).length === 0;
    }
  });
  update();
  syncPlayback();
  return modal;
}
