import {localizeText} from '../../shared/dist/views/i18n.js';
import {CREATION_KINDS,filterCreations,insertCreationFunction,applyCreationPreset,instantiateTemplate,type CreationKind,type CreationItem} from '../../shared/dist/domain/creationLibrary.js';
import {BUILTIN_CREATIONS} from '../../shared/dist/domain/creationSeeds.js';
import {languageOf,sourceOf} from './sourceLanguage.js';
import {ENGINE_TARGETS, ENGINE_TARGET_NAMES, effectArchive, type EngineTarget} from '../../shared/dist/domain/engineExport.js';
import {engineExportDescription, engineExportMessages} from '../../shared/dist/views/engineExport.js';
import type {CreationLibrary} from '../../shared/dist/application/creation-library.js';
import {t} from '../../shared/dist/views/i18n.js';
import {productDialog,productElement as el,type ProductPorts} from './productTools.js';
import {createEnginePackage} from './enginePackage.js';
import {translateHlsl} from './hlsl.js';
import {translateWgsl} from './wgsl.js';
import {builtinTexture} from '../../shared/dist/domain/builtinTextures.js';
const L=localizeText;
export interface CreationPorts extends ProductPorts{library:CreationLibrary;selection():string}
const kindName=(kind:CreationKind)=>L({function:'函数',template:'效果模板',preset:'参数预设'}[kind],{function:'Functions',template:'Effect templates',preset:'Parameter presets'}[kind]);
export function installCreationTools(p:CreationPorts){
 async function show(){p.flush();const owner=p.app.state.session,capturedPass=p.app.state.activePass,captured=p.selection(),language=languageOf(p.app.state.project,capturedPass),view=productDialog(L('创作素材库','Creation library'));view.root.id='creation-library';let kind:CreationKind='function',query='',favorites=false,items=await p.library.list();
  const assert=()=>{if(owner!==p.app.state.session)throw Error(L('作品已切换，请重新打开素材库','Project changed. Reopen the library.'));};
  const run=(label:string,fn:()=>unknown,id?:string)=>{const b=el('button',label,'secondary');b.type='button';if(id)b.id=id;b.onclick=()=>{if(b.disabled)return;b.disabled=true;view.error.textContent='';void Promise.resolve().then(()=>{assert();return fn();}).catch(e=>view.error.textContent=String(e instanceof Error?e.message:e)).finally(()=>b.disabled=false);};return b;};
  const tabs=el('nav','','creation-tabs'),filters=el('div','','product-row'),search=el('input'),star=run('☆ '+L('只看收藏','Favorites'),()=>{favorites=!favorites;star.setAttribute('aria-pressed',String(favorites));draw();});search.type='search';search.placeholder=L('搜索名称、说明或标签','Search names, descriptions or tags');search.ariaLabel=search.placeholder;search.oninput=()=>{query=search.value;draw();};filters.append(search,star);const list=el('div','','creation-list'),save=el('section','','creation-save'),transfer=el('div','','product-row');
  for(const value of CREATION_KINDS){const b=run(kindName(value),()=>{kind=value;for(const tab of tabs.querySelectorAll('button'))tab.setAttribute('aria-selected',String(tab===b));draw();});b.dataset.kind=value;b.role='tab';b.setAttribute('aria-selected',String(value===kind));tabs.append(b);}tabs.role='tablist';
  const reload=async()=>{items=await p.library.list();if(view.root.isConnected)draw();};
  function draw(){list.replaceChildren();save.replaceChildren();const found=filterCreations(items,kind,query,favorites);if(!found.length)list.append(el('p',L('没有匹配素材','No matching assets'),'muted'));
   for(const item of found){const card=el('article','','creation-card'),heading=el('div','','product-row'),fav=run(item.favorite?'★':'☆',async()=>{await p.library.save({...item,favorite:!item.favorite});await reload();});fav.ariaLabel=L('收藏素材','Favorite asset');heading.append(el('h3',item.name),fav);card.append(heading,el('p',item.description,'muted'),el('small',item.tags.join(' · '),'muted'));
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
 function engineExport() {
  p.flush();
  const view = productDialog(t('导出到引擎'));
  view.root.id = 'engine-export';
  const select = el('select');
  select.id = 'engine-export-target';
  for (const target of ENGINE_TARGETS) {
   const option = el('option', ENGINE_TARGET_NAMES[target]);
   option.value = target;
   select.append(option);
  }
  const description = el('p', '', 'muted');
  const button = el('button', t('导出引擎 ZIP'), 'primary');
  button.id = 'engine-export-download';
  view.error.setAttribute('role', 'status');
  const currentTarget = () => select.value as EngineTarget;
  function update() {
   const target = currentTarget();
   description.textContent = engineExportDescription(target);
   const issues = engineExportMessages(p.app.state.project, target);
   view.error.textContent = issues.join('\n');
   button.disabled = issues.length > 0;
  }
  select.onchange = update;
  button.onclick = async () => {
   p.flush();
   update();
   if (button.disabled) return;
   const target = currentTarget();
   const {session, revision} = p.app.state;
   const snapshot = p.app.snapshot();
   const matches = () => p.app.state.session === session && p.app.state.revision === revision && view.root.isConnected;
   select.disabled = button.disabled = true;
   view.error.textContent = t('正在编译并打包…');
   try {
    await p.compile();
    if (!matches()) throw Error(t('作品已修改，已取消导出'));
    if (p.app.state.compile.status !== 'ready') throw Error(t('请先修复编译错误'));
    const result = await createEnginePackage(snapshot, translateHlsl, translateWgsl, async id => {
     const response = await fetch(builtinTexture(id).url);
     if (!response.ok) throw Error('Missing built-in texture: ' + id);
     const blob = await response.blob();
     return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
     });
    }, target);
    if (!matches()) throw Error(t('作品已修改，已取消导出'));
    const filename = target === 'haiyue' ? 'ShaderLab-effect.zip' : 'ShaderLab-' + target + '.zip';
    p.download(effectArchive(result.files), filename, 'application/zip');
    view.error.textContent = t('导出完成，接入步骤见包内 README.md');
   } catch (error) {
    view.error.textContent = String(error instanceof Error ? error.message : error);
   } finally {
    select.disabled = false;
    button.disabled = engineExportMessages(p.app.state.project, target).length > 0;
   }
  };
  const field = el('label', t('目标引擎'));
  field.htmlFor = select.id;
  view.body.append(field, select, description, button);
  update();
  return view;
 }
 return{show,engineExport};
}
