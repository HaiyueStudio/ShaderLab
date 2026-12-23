import { icon } from './icons.js';
import {localizeText} from '../../shared/dist/views/i18n.js';
import {CREATION_KINDS,filterCreations,insertCreationFunction,applyCreationPreset,instantiateTemplate,type CreationKind,type CreationItem} from '../../shared/dist/domain/creationLibrary.js';
import {BUILTIN_CREATIONS} from '../../shared/dist/domain/creationSeeds.js';
import {languageOf,sourceOf} from './sourceLanguage.js';
import {ENGINE_TARGETS, ENGINE_TARGET_NAMES, effectArchive, type EngineTarget} from '../../shared/dist/domain/engineExport.js';
import {engineExportDescription, engineExportMessages} from '../../shared/dist/views/engineExport.js';
import type {CreationLibrary} from '../../shared/dist/application/creation-library.js';
import {t} from '../../shared/dist/views/i18n.js';
import {productDialog,input,productElement as el,type ProductPorts} from './toolDialog.js';
import {createEngineManifest,createEnginePackage} from './enginePackage.js';
import {translateHlsl} from './hlsl.js';
import {translateWgsl} from './wgsl.js';
import {builtinTexture} from '../../shared/dist/domain/builtinTextures.js';
import {DEFAULT_HYA_EXPORT,hyaExportOptions} from '../../shared/dist/domain/hyaExport.js';
const L=localizeText;
export interface CreationPorts extends ProductPorts{library:CreationLibrary;selection():string}
const kindName=(kind:CreationKind)=>L({function:'函数',template:'效果模板',preset:'参数预设'}[kind],{function:'Functions',template:'Effect templates',preset:'Parameter presets'}[kind]);
export function installCreationTools(p:CreationPorts){
 async function show(){p.flush();const owner=p.app.state.session,capturedPass=p.app.state.activePass,captured=p.selection(),language=languageOf(p.app.state.project,capturedPass),view=productDialog(L('创作素材库','Creation library'));view.root.id='creation-library';let kind:CreationKind='function',query='',favorites=false,items=await p.library.list();
  const assert=()=>{if(owner!==p.app.state.session)throw Error(L('作品已切换，请重新打开素材库','Project changed. Reopen the library.'));};
  const run=(label:string,fn:()=>unknown,id?:string)=>{const b=el('button',label,'secondary');b.type='button';if(id)b.id=id;b.onclick=()=>{if(b.disabled)return;b.disabled=true;view.error.textContent='';void Promise.resolve().then(()=>{assert();return fn();}).catch(e=>view.error.textContent=String(e instanceof Error?e.message:e)).finally(()=>b.disabled=false);};return b;};
  const tabs=el('nav','','creation-tabs'),filters=el('div','','product-row'),search=el('input'),star=run(L('只看收藏','Favorites'),()=>{favorites=!favorites;star.setAttribute('aria-pressed',String(favorites));draw();});search.type='search';search.placeholder=L('搜索名称、说明或标签','Search names, descriptions or tags');search.ariaLabel=search.placeholder;search.oninput=()=>{query=search.value;draw();};star.prepend(icon('star'));star.setAttribute('aria-pressed',String(favorites));filters.append(search,star);const list=el('div','','creation-list'),save=el('section','','creation-save'),transfer=el('div','','product-row');
  for(const value of CREATION_KINDS){const b=run(kindName(value),()=>{kind=value;for(const tab of tabs.querySelectorAll('button'))tab.setAttribute('aria-selected',String(tab===b));draw();});b.dataset.kind=value;b.role='tab';b.setAttribute('aria-selected',String(value===kind));tabs.append(b);}tabs.role='tablist';
  const reload=async()=>{items=await p.library.list();if(view.root.isConnected)draw();};
  function draw(){list.replaceChildren();save.replaceChildren();const found=filterCreations(items,kind,query,favorites);if(!found.length)list.append(el('p',L('没有匹配素材','No matching assets'),'muted'));
   for(const item of found){const card=el('article','','creation-card'),heading=el('div','','product-row'),fav=run('',async()=>{await p.library.save({...item,favorite:!item.favorite});await reload();});fav.append(icon('star'));fav.setAttribute('aria-pressed',String(!!item.favorite));fav.ariaLabel=item.favorite?t('取消收藏'):L('收藏素材','Favorite asset');heading.append(el('h3',item.name),fav);card.append(heading,el('p',item.description,'muted'),el('small',item.tags.join(' · '),'muted'));
    const detail=el('details'),summary=el('summary',L('查看内容','View contents')),code=el('pre');code.textContent=item.kind==='function'?item.sources[language]??L('没有当前语言版本','No source for current language'):item.kind==='preset'?item.parameters.map(v=>`iParams[${v.slot}] · ${v.name} (${v.kind}) = ${v.value}`).join('\n'):item.project.passes.filter(v=>v.enabled).map(v=>v.id+'\n'+sourceOf(item.project,v.id)).join('\n\n');detail.append(summary,code);card.append(detail);
    const use=run(item.kind==='function'?L('插入到当前页顶部','Insert at module top'):item.kind==='template'?L('由模板创建作品','Create from template'):L('应用参数预设','Apply parameter preset'),async()=>{p.flush();assert();if(item.kind==='function'){if(p.app.state.activePass!==capturedPass||languageOf(p.app.state.project,capturedPass)!==language)throw Error('Pass / language changed');p.app.setSource(capturedPass,insertCreationFunction(sourceOf(p.app.state.project,capturedPass),item,language),language);p.changed();view.root.close();}else if(item.kind==='template'){await p.open(instantiateTemplate(item,crypto.randomUUID(),new Date().toISOString()));view.root.close();}else{const parameters=applyCreationPreset(p.app.state.project.parameters??[],item);p.app.configureParameters(parameters);p.runtime()?.setParameters(parameters);p.changed();view.error.textContent=L('已应用参数预设','Parameter preset applied');}});use.dataset.use=item.id;if(item.kind==='function')use.disabled=!item.sources[language];card.append(use);
    if(!BUILTIN_CREATIONS.some(v=>v.id===item.id))card.append(run(L('删除素材','Delete asset'),async()=>{await p.library.remove(item.id);await reload();}));list.append(card);
   }
   save.append(el('h3',L('收藏自己的素材','Save your own asset')));const name=el('input'),description=el('input'),tags=el('input');name.placeholder=name.ariaLabel=L('素材名称','Asset name');name.maxLength=120;name.id='creation-name';name.value=kind==='template'?p.app.state.project.name:'';description.placeholder=description.ariaLabel=L('用途说明','Description');description.maxLength=2000;tags.placeholder=tags.ariaLabel=L('标签（逗号分隔）','Tags (comma separated)');save.append(name,description,tags);
   let source:HTMLTextAreaElement|undefined;if(kind==='function'){source=el('textarea');source.id='creation-source';source.ariaLabel=L('函数源码','Function source');source.value=captured|| (capturedPass==='common'?sourceOf(p.app.state.project,'common'):'');source.spellcheck=false;save.append(el('p',L('先在编辑器选中函数，或在下方粘贴辅助函数。保存当前语言；插入在页顶，可撤销。','Select helper functions in the editor or paste below. Saves the current language; inserts at module top with undo.'),'muted'),source);}
   save.append(run(L('保存到素材库','Save to library'),async()=>{p.flush();const base={id:crypto.randomUUID(),name:name.value.trim(),description:description.value.trim(),tags:[...new Set(tags.value.split(/[,，]/).map(v=>v.trim()).filter(Boolean))],favorite:true,updatedAt:new Date().toISOString()},item:CreationItem=kind==='function'?{...base,kind,sources:{[language]:source!.value}}:kind==='template'?{...base,kind,project:p.app.snapshot()}:{...base,kind,parameters:[...p.app.state.project.parameters??[]]};await p.library.save(item);await reload();},'creation-save'));
  }
  transfer.append(run(L('导入素材包','Import library'),()=>{const file=el('input');file.type='file';file.accept='.hylib,application/json';file.onchange=()=>{void(async()=>{try{const selected=file.files?.[0];if(!selected)return;if(selected.size>64*1024*1024)throw Error('Library exceeds 64 MB');const result=await p.library.import(await selected.text());await reload();view.error.textContent=L('导入完成','Imported')+` · +${result.added} / ${result.skipped} skipped / ${result.conflicts} copies`;}catch(e){view.error.textContent=String(e);}})();};file.click();}),run(L('导出素材库','Export library'),async()=>p.download(await p.library.export(),'ShaderLab-library.hylib','application/json'),'creation-export'));
  view.body.append(tabs,filters,list,save,transfer);draw();return view;
 }
 function engineExport(hya = false) {
  p.flush();
  const view = productDialog(t(hya ? '导出 HYA 素材' : '导出到引擎'));
  view.root.id = hya ? 'hya-export' : 'engine-export';
  const select = el('select');
  select.id = 'engine-export-target';
  for (const target of ENGINE_TARGETS) {
   const option = el('option', ENGINE_TARGET_NAMES[target]);
   option.value = target;
   select.append(option);
  }
  const description = el('p', '', 'muted');
  const button = el('button', t(hya ? '导出 HYA 素材' : '导出引擎 ZIP'), 'primary');
  button.id = hya ? 'hya-export-download' : 'engine-export-download';
  const settings = el('div', '', 'hya-export-settings');
  const inputs = (['width','height','duration'] as const).map((key, index) => {
   const label = el('label', '', 'product-field'), input = el('input');
   label.append(el('span',t(['画面宽度','画面高度','播放时长（秒）'][index]!)));
   input.type = 'number'; input.id = 'hya-export-' + key; input.value = String(DEFAULT_HYA_EXPORT[key]);
   input.min = '1'; input.max = key === 'duration' ? '3600' : '2048'; input.step = '1';
   label.htmlFor = input.id; label.append(input); settings.append(label); return input;
  });
  const loop = el('input'); loop.type = 'checkbox'; loop.id = 'hya-export-loop'; loop.checked = true;
  const loopLabel = el('label', '', 'product-field hya-export-loop'); loopLabel.htmlFor = loop.id; loopLabel.append(loop,el('span',t('循环播放')));
  const unlimited = el('input'); unlimited.type = 'checkbox'; unlimited.id = 'hya-export-unlimited'; unlimited.checked = DEFAULT_HYA_EXPORT.unlimited;
  const unlimitedLabel = el('label', '', 'product-field hya-export-loop'); unlimitedLabel.htmlFor = unlimited.id; unlimitedLabel.append(unlimited,el('span',t('持续播放（不限时长）')));
  const playbackNote = el('p',t('持续推进时间并保留反馈，直到手动停止。'),'muted hya-export-playback-note');
  settings.append(unlimitedLabel,loopLabel,playbackNote);
  settings.hidden = !hya;
  const include = el('input'), lock = el('input'), preset = el('select'), stats = el('p','','muted');
  include.type = lock.type = 'checkbox'; include.id='hya-include-project';
  const checkbox=(control:HTMLInputElement,name:string)=>{const row=el('label','','product-field');row.append(control,el('span',name));return row;};
  const preview=el('button',L('预览 HYA','Preview HYA'),'secondary'),canvas=el('canvas','','studio-checker');
  canvas.hidden=true; canvas.style.cssText='width:100%;max-height:36vh;object-fit:contain';
  const offset=input(L('开始时间（秒）','Start (seconds)'),'0','number');offset.field.min='0';offset.field.max='3600';offset.field.step='0.01';
  const key='shaderlab.hya.'+p.app.state.project.id;
  if(hya)try{
    const saved=JSON.parse(localStorage.getItem(key)??'null');
    if(saved){offset.field.value=String(saved.startTime??0);const opts=hyaExportOptions(saved);inputs[0]!.value=String(opts.width);inputs[1]!.value=String(opts.height);inputs[2]!.value=String(opts.duration);loop.checked=opts.loop;unlimited.checked=opts.unlimited;lock.checked=saved.lock===true;include.checked=saved.include===true;}
  }catch{}
  preset.ariaLabel=L('尺寸预设','Size preset');
  for(const size of [L('自定义','Custom'),'512×512','1024×1024','2048×2048','1920×1080','1080×1920'])preset.add(new Option(size,size));
  let ratio=+inputs[0]!.value/+inputs[1]!.value;
  lock.onchange=()=>{ratio=+inputs[0]!.value/+inputs[1]!.value||1;};
  preset.onchange=()=>{if(preset.selectedIndex){const [w,h]=preset.value.split('×');inputs[0]!.value=w!;inputs[1]!.value=h!;ratio=Number(w)/Number(h);}};
  inputs.slice(0,2).forEach((field,i)=>field.oninput=()=>{preset.selectedIndex=0;if(lock.checked&&field.valueAsNumber>0)inputs[1-i]!.value=String(Math.max(1,Math.round(field.valueAsNumber*(i?ratio:1/ratio))));});
  let player:AbortController|undefined;
  const stop=()=>{player?.abort();canvas.hidden=true;};
  const project=p.app.state.project;
  const sourceBytes=project.passes.filter(v=>v.enabled).reduce((n,v)=>n+v.code.length+project.common.length,0);
  const used=new Set(project.passes.filter(v=>v.enabled).flatMap(v=>v.channels.map(c=>'assetId' in c?c.assetId:'')));
  const textures=project.assets.filter(a=>used.has(a.id)).reduce((sum,a)=>sum+('faces' in a?Object.values(a.faces):[a.dataUrl]).reduce((n,uri)=>n+uri.length*.75,0),0);
  let projectBytes:number|undefined;
  const estimate=()=>{
    stop();
    const bytes=sourceBytes+textures+(include.checked?(projectBytes??=new TextEncoder().encode(JSON.stringify(project)).length):0);
    stats.textContent=L('引用纹理约 ','Textures ≈ ')+(textures/1024).toFixed(1)+' KiB · '+L('文件预估 ','File ≈ ')+(bytes/1024).toFixed(1)+' KiB · '+L('预览后显示准确大小','Preview for exact file size');
  };
  settings.prepend(preset,checkbox(lock,L('锁定宽高比','Lock aspect ratio')));
  settings.append(offset.row);
  const interval=p.runtime()?.loop;
  if(hya&&interval){
    const use=el('button',L('使用时间轴区间','Use timeline range'),'secondary');
    use.onclick=()=>{if(exporting)return;offset.field.value=String(interval.start);inputs[2]!.value=String(interval.end-interval.start);unlimited.checked=false;loop.checked=true;syncPlayback();estimate();};
    settings.append(use);
  }
  settings.append(checkbox(include,L('附带完整工程（含未使用的素材及源码）','Include project, unused assets and sources')),stats);
  if(hya)settings.append(el('p',L('文件始终包含实时 WGSL。起点偏移仅作用于 iTime，反馈从空白开始。','Includes WGSL. Offset shifts iTime. Feedback starts empty.'),'muted'));
  if(p.app.state.project.passes.some(v=>v.enabled&&v.sampling?.some(Boolean)))settings.append(el('p',L('HYA 播放器使用默认采样设置。','HYA uses the default sampler.'),'muted'));
  settings.oninput=estimate;settings.onchange=estimate;
  view.root.addEventListener('close',stop,{once:true});if(hya)estimate();
  view.error.setAttribute('role', 'status');
  const currentTarget = () => hya ? 'haiyue' : select.value as EngineTarget;
  let exporting = false;
  function syncPlayback() {
   inputs[2]!.disabled = exporting || unlimited.checked;
   loop.disabled = exporting || unlimited.checked;
   playbackNote.hidden = !unlimited.checked;
  }
  unlimited.onchange = syncPlayback;
  function update() {
   const target = currentTarget();
   description.textContent = hya ? t('实时 Shader、参数、预设与静态纹理保存在单个 HYA 文件中。需要 Haiyue 的 HYA Shader 扩展；循环时重置反馈。') : engineExportDescription(target);
   const issues = engineExportMessages(p.app.state.project, target);
   view.error.dataset.state = 'message';
   view.error.textContent = issues.join('\n');
   preview.disabled=button.disabled = issues.length > 0;
  }
  select.onchange = update;
  button.onclick = () => generate(false);
  preview.onclick = () => generate(true);
  async function generate(play:boolean) {
   if (exporting || button.disabled) return;
   p.flush();
   update();
   if (button.disabled) return;
   const target = currentTarget();
   const startTime=offset.field.valueAsNumber;
   stop();offset.field.disabled=preview.disabled=include.disabled=lock.disabled=preset.disabled=select.disabled=button.disabled=true;
   exporting = true; for (const input of [...inputs, loop, unlimited]) input.disabled = true;
   view.error.textContent = t('正在编译并打包…');
   try {
    const {snapshot,matches:current}=p.app.renderingSnapshot();
    const matches=()=>current()&&view.root.isConnected;
    const options = hya ? hyaExportOptions({width:Number(inputs[0]!.value),height:Number(inputs[1]!.value),duration:Number(inputs[2]!.value),loop:loop.checked,unlimited:unlimited.checked}) : undefined;
    await p.compile();
    if (!matches()) throw Error(t('作品已修改，已取消导出'));
    if (p.app.state.compile.status !== 'ready') throw Error(t('请先修复编译错误'));
    const builtin = async (id:string) => {
     const response = await fetch(builtinTexture(id).url);
     if (!response.ok) throw Error('Missing built-in texture: ' + id);
     const blob = await response.blob();
     return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
     });
    };
    if (hya) {
     const manifest = await createEngineManifest(snapshot, translateHlsl, translateWgsl, builtin,startTime);
     if (!matches()) throw Error(t('作品已修改，已取消导出'));
     const {createHyaAsset} = await import('./hyaPackage.js');
     if (!matches()) throw Error(t('作品已修改，已取消导出'));
     const asset = createHyaAsset(snapshot, manifest, options, include.checked);
     stats.textContent='HYA · '+(asset.bytes.byteLength/1024).toFixed(1)+' KiB';
     try{localStorage.setItem(key,JSON.stringify({...options,startTime,lock:lock.checked,include:include.checked}));}catch{}
     if(play){const {previewHya}=await import('./hyaPreview.js');if(!matches())return;player=new AbortController();canvas.hidden=false;await previewHya(canvas,p.runtime()!.engine.device,asset.bytes,player.signal);view.error.textContent='';return;}
     if (!matches()) throw Error(t('作品已修改，已取消导出'));
     p.download(asset.bytes, asset.filename, asset.mimeType);
     view.error.dataset.state = 'success';
     view.error.textContent = t('HYA 素材已导出，Shader 与参数可在播放器中实时运行。');
    } else {
     const result = await createEnginePackage(snapshot, translateHlsl, translateWgsl, builtin, target);
     if (!matches()) throw Error(t('作品已修改，已取消导出'));
     const filename = target === 'haiyue' ? 'ShaderLab-effect.zip' : 'ShaderLab-' + target + '.zip';
     p.download(effectArchive(result.files), filename, 'application/zip');
     view.error.textContent = t('导出完成，接入步骤见包内 README.md');
    }
   } catch (error) {
    view.error.dataset.state = 'error';
    view.error.textContent = t(String(error instanceof Error ? error.message : error));
   } finally {
    offset.field.disabled=preview.disabled=include.disabled=lock.disabled=preset.disabled=select.disabled=false;
    exporting = false; for (const input of [...inputs, loop, unlimited]) input.disabled = false;
    syncPlayback();
    preview.disabled=button.disabled = engineExportMessages(p.app.state.project, target).length > 0;
   }
  };
  const field = el('label', t('目标引擎'));
  field.htmlFor = select.id;
  field.hidden = select.hidden = hya;
  if(hya)view.body.append(description,settings,preview,canvas,button);
  else view.body.append(field,select,description,button);
  update();
  syncPlayback();
  return view;
 }
 return{show,engineExport};
}
