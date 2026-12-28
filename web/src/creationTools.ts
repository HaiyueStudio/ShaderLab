import {deliveryOptions} from './deliveryOptions.js'
import {snippetInfo,insertSnippet} from './snippets.js';
import type {CodeId} from './model.js';
import { icon } from './icons.js';
import {localizeText} from '../../shared/dist/views/i18n.js';
import {CREATION_KINDS,filterCreations,insertCreationFunction,applyCreationPreset,instantiateTemplate,type CreationKind,type CreationItem} from '../../shared/dist/domain/creationLibrary.js';
import {BUILTIN_CREATIONS} from '../../shared/dist/domain/creationSeeds.js';
import {languageOf,sourceOf} from './sourceLanguage.js';
import {ENGINE_TARGETS, ENGINE_TARGET_NAMES, effectArchive, type EngineTarget} from '../../shared/dist/domain/engineExport.js';
import {engineExportDescription, engineExportMessages} from '../../shared/dist/views/engineExport.js';
import type {CreationLibrary} from '../../shared/dist/application/creation-library.js';
import {t} from '../../shared/dist/views/i18n.js';
import {action,productDialog,input,productElement as el,type ProductPorts} from './toolDialog.js';
import {createEngineManifest,createEnginePackage} from './enginePackage.js';
import {translateHlsl} from './hlsl.js';
import {translateWgsl} from './wgsl.js';
import {builtinTexture} from '../../shared/dist/domain/builtinTextures.js';
import {DEFAULT_HYA_EXPORT,hyaExportOptions} from '../../shared/dist/domain/hyaExport.js';
import {diskOption,BatchZip} from './batchZip.js';
import {compatibility} from './hyaCompatibility.js';
const L=localizeText;
export interface CreationPorts extends ProductPorts{library:CreationLibrary;selection():{text:string;from:number;to:number}}
const kindName=(kind:CreationKind)=>L({function:'函数',template:'效果模板',preset:'参数预设'}[kind],{function:'Functions',template:'Effect templates',preset:'Parameter presets'}[kind]);
export function installCreationTools(p:CreationPorts){
 async function show(selected?:{pass:CodeId;text:string;from:number;to:number}){
   p.flush();const owner=p.app.state.session,capturedPass=selected?.pass??p.app.state.activePass,range=selected??p.selection(),captured=range.text,original=sourceOf(p.app.state.project,capturedPass),language=languageOf(p.app.state.project,capturedPass),view=productDialog(L('创作素材库','Creation library'));view.root.id='creation-library';let kind:CreationKind='function',query='',favorites=false,snapshot=await p.library.inspect();
  const assert=()=>{if(owner!==p.app.state.session)throw Error(L('作品已切换，请重新打开素材库','Project changed. Reopen the library.'));};
  const run=(label:string,fn:()=>unknown,id?:string)=>{const b=el('button',label,'secondary');b.type='button';if(id)b.id=id;b.onclick=()=>{if(b.disabled)return;b.disabled=true;view.error.textContent='';void Promise.resolve().then(()=>{assert();return fn();}).catch(e=>view.error.textContent=String(e instanceof Error?e.message:e)).finally(()=>b.disabled=false);};return b;};
  const tabs=el('nav','','creation-tabs'),filters=el('div','','product-row'),search=el('input'),star=run(L('只看收藏','Favorites'),()=>{favorites=!favorites;star.setAttribute('aria-pressed',String(favorites));draw();});search.type='search';search.placeholder=L('搜索名称、说明或标签','Search names, descriptions or tags');search.ariaLabel=search.placeholder;search.oninput=()=>{query=search.value;draw();};star.prepend(icon('star'));star.setAttribute('aria-pressed',String(favorites));filters.append(search,star);const list=el('div','','creation-list'),save=el('section','','creation-save'),transfer=el('div','','product-row');
  for(const value of CREATION_KINDS){const b=run(kindName(value),()=>{kind=value;for(const tab of tabs.querySelectorAll('button'))tab.setAttribute('aria-selected',String(tab===b));draw();});b.dataset.kind=value;b.role='tab';b.setAttribute('aria-selected',String(value===kind));tabs.append(b);}tabs.role='tablist';
  const reload=async()=>{snapshot=await p.library.inspect();if(view.root.isConnected)draw();};
  const warning=el('div','','product-row');
  function draw(){
   const {items,unreadable}=snapshot;
   warning.replaceChildren();
   warning.hidden=!unreadable.length;
   if(unreadable.length){
    const label=L('删除损坏记录','Delete unreadable entries');
    warning.append(el('p',L('以下素材无法读取，已保留并跳过导出','Unreadable assets retained and excluded from export')+' · '+unreadable.join(', ')),
     run(label,async()=>{
      if(!confirm(L('永久删除以下损坏记录？此操作无法撤销。','Permanently delete these unreadable entries? This cannot be undone.')+'\n'+unreadable.join(', ')))return;
      await p.library.discardUnreadable(unreadable);
      await reload();
     }));
   }
   list.replaceChildren();save.replaceChildren();const found=filterCreations(items,kind,query,favorites);if(!found.length)list.append(el('p',L('没有匹配素材','No matching assets'),'muted'));
   for(const item of found){const card=el('article','','creation-card'),heading=el('div','','product-row'),fav=run('',async()=>{await p.library.save({...item,favorite:!item.favorite});await reload();});fav.append(icon('star'));fav.setAttribute('aria-pressed',String(!!item.favorite));fav.ariaLabel=item.favorite?t('取消收藏'):L('收藏素材','Favorite asset');heading.append(el('h3',item.name),fav);card.append(heading,el('p',item.description,'muted'),el('small',item.tags.join(' · '),'muted'));
    const detail=el('details'),summary=el('summary',L('查看内容','View contents')),code=el('pre');code.textContent=item.kind==='function'?item.sources[language]??L('没有当前语言版本','No source for current language'):item.kind==='preset'?item.parameters.map(v=>`iParams[${v.slot}] · ${v.name} (${v.kind}) = ${v.value}`).join('\n'):item.project.passes.filter(v=>v.enabled).map(v=>v.id+'\n'+sourceOf(item.project,v.id)).join('\n\n');detail.append(summary,code);card.append(detail);
    const use=run(item.kind==='function'?item.snippet?.inline?L('插入到选区','Insert at selection'):L('插入到当前页顶部','Insert at module top'):item.kind==='template'?L('由模板创建作品','Create from template'):L('应用参数预设','Apply parameter preset'),async()=>{p.flush();assert();if(item.kind==='function'){if((!selected&&p.app.state.activePass!==capturedPass)||languageOf(p.app.state.project,capturedPass)!==language||sourceOf(p.app.state.project,capturedPass)!==original)throw Error('Pass / language changed');if(item.snippet){
      p.app.change(project=>insertSnippet(project,capturedPass,item,range.from,range.to));
    }else p.app.setSource(capturedPass,insertCreationFunction(sourceOf(p.app.state.project,capturedPass),item,language),language);p.changed();view.root.close();}else if(item.kind==='template'){await p.open(instantiateTemplate(item,crypto.randomUUID(),new Date().toISOString()));view.root.close();}else{const parameters=applyCreationPreset(p.app.state.project.parameters??[],item);p.app.configureParameters(parameters);p.runtime()?.setParameters(parameters);p.changed();view.error.textContent=L('已应用参数预设','Parameter preset applied');}});use.dataset.use=item.id;if(item.kind==='function')use.disabled=!item.sources[language];card.append(use);
    if(!BUILTIN_CREATIONS.some(v=>v.id===item.id))card.append(run(L('删除素材','Delete asset'),async()=>{await p.library.remove(item.id);await reload();}));list.append(card);
   }
   save.append(el('h3',L('收藏自己的素材','Save your own asset')));const name=el('input'),description=el('input'),tags=el('input');name.placeholder=name.ariaLabel=L('素材名称','Asset name');name.maxLength=120;name.id='creation-name';name.value=kind==='template'?p.app.state.project.name:'';description.placeholder=description.ariaLabel=L('用途说明','Description');description.maxLength=2000;tags.placeholder=tags.ariaLabel=L('标签（逗号分隔）','Tags (comma separated)');save.append(name,description,tags);
   const deps=el('pre','','muted');
   let source:HTMLTextAreaElement|undefined;if(kind==='function'){source=el('textarea');source.id='creation-source';source.ariaLabel=L('函数源码','Function source');source.value=captured|| (capturedPass==='common'?sourceOf(p.app.state.project,'common'):'');source.spellcheck=false;save.append(el('p',L('函数插入页顶，表达式替换选区。自动识别同语言辅助函数和固定参数槽，请核对依赖。','Functions go at the top. Expressions replace the selection. Check helper and parameter dependencies.'),'muted'),source,deps);
    source.oninput=()=>{
      const s=snippetInfo(p.app.state.project,capturedPass,source!.value);
      deps.textContent=[s.inline?'插入选区':'插入页顶',...s.parameters.map(q=>'iParams['+q.slot+'] · '+q.name),s.helpers].filter(Boolean).join('\n');
    };
    source.dispatchEvent(new Event('input'));
    if(selected){name.value=captured.trim().slice(0,45);view.body.prepend(save);}
   }
   save.append(run(L('保存到素材库','Save to library'),async()=>{p.flush();const base={id:crypto.randomUUID(),name:name.value.trim(),description:description.value.trim(),tags:[...new Set(tags.value.split(/[,，]/).map(v=>v.trim()).filter(Boolean))],favorite:true,updatedAt:new Date().toISOString()},item:CreationItem=kind==='function'?{...base,kind,sources:{[language]:source!.value},snippet:snippetInfo(p.app.state.project,capturedPass,source!.value)}:kind==='template'?{...base,kind,project:p.app.snapshot()}:{...base,kind,parameters:[...p.app.state.project.parameters??[]]};await p.library.save(item);await reload();},'creation-save'));
  }
  transfer.append(run(L('导入素材包','Import library'),()=>{const file=el('input');file.type='file';file.accept='.hylib,application/json';file.onchange=()=>{void(async()=>{try{const selected=file.files?.[0];if(!selected)return;if(selected.size>64*1024*1024)throw Error('Library exceeds 64 MB');const result=await p.library.import(await selected.text());await reload();view.error.textContent=L('导入完成','Imported')+` · +${result.added} / ${result.skipped} skipped / ${result.conflicts} copies`;}catch(e){view.error.textContent=String(e);}})();};file.click();}),run(L('导出素材库','Export library'),async()=>p.download(await p.library.export(),'ShaderLab-library.hylib','application/json'),'creation-export'));
  view.body.append(tabs,filters,warning,list,save,transfer);draw();if(selected){const field=save.querySelector("input");field?.focus();field?.select()}return view;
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
   input.min = '1'; input.max = key === 'duration' ? '3600' : '2048'; input.step = key==='duration'?'0.001':'1';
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
  const device=el('select')
  device.ariaLabel=L('设备画幅','Preview device')
  device.add(new Option(L('选择设备画幅','Device aspect'),''))
  for(const [label,value] of [['Phone 9:20','864×1920'],['Tablet 4:3','1360×1020'],['Desktop 16:9','1920×1080']] as const)device.add(new Option(label,value))
  device.onchange=()=>{if(!device.value)return
   const [w,h]=device.value.split('×')
   inputs[0]!.value=w!;inputs[1]!.value=h!;ratio=Number(w)/Number(h);preset.selectedIndex=0
   estimate();device.selectedIndex=0;preview.click()
  }
  const cadence=el('p','','muted')
  let ratio=+inputs[0]!.value/+inputs[1]!.value;
  lock.onchange=()=>{ratio=+inputs[0]!.value/+inputs[1]!.value||1;};
  preset.onchange=()=>{if(preset.selectedIndex){const [w,h]=preset.value.split('×');inputs[0]!.value=w!;inputs[1]!.value=h!;ratio=Number(w)/Number(h);}};
  inputs.slice(0,2).forEach((field,i)=>field.oninput=()=>{preset.selectedIndex=0;if(lock.checked&&field.valueAsNumber>0)inputs[1-i]!.value=String(Math.max(1,Math.round(field.valueAsNumber*(i?ratio:1/ratio))));});
  let player:AbortController|undefined;
  const cover=el('canvas'), saveCover=el('button',L('下载首帧 PNG','Download cover PNG'),'secondary'),
   batch=el('button',L('批量导出 ZIP','Export sizes as ZIP'),'secondary'), sizes=input(L('批量尺寸（最多 8 个）','Batch sizes (up to 8)'),'512x512, 1024x1024, 2048x2048'),
   comparison=el('p','','muted'), budget=el('p','','muted');
  saveCover.disabled=true;
  saveCover.onclick=()=>cover.toBlob(blob=>{if(blob&&view.root.isConnected)p.download(blob,'HYA-cover.png','image/png');});
  batch.onclick=()=>generate(false,true);
  const budgetTarget=input('目标显存预算（MiB）','64','number')
  const compare=input('同步渲染工作台与 HYA · 差异热图','','checkbox'),pair=el('div')
  const checks=el('details'),status=el('pre'),replay=input('使用本作品鼠标与陀螺仪录制','','checkbox');
  checks.append(el('summary','导出兼容性检查'),status);
  checks.open=true;
  replay.field.disabled=!p.runtime()?.input.track.length;
  const disk=diskOption(),delivery=deliveryOptions(p.app.snapshot());
  const variants=input('批量包含全部参数预设','','checkbox')
  const movie=action('下载 3 秒预览视频',async()=>{
    if(!player||player.signal.aborted)throw Error('请先预览 HYA')
    await (await import('./delivery.js')).previewMovie(canvas,p,player.signal)
  })
  const stop=()=>{pair.replaceChildren();player?.abort();cadence.textContent="";canvas.hidden=true;saveCover.disabled=true;comparison.textContent='';};
  const project=p.app.state.project;
  const sourceBytes=project.passes.filter(v=>v.enabled).reduce((n,v)=>n+v.code.length+project.common.length,0);
  const used=new Set(project.passes.filter(v=>v.enabled).flatMap(v=>v.channels.map(c=>'assetId' in c?c.assetId:'')));
  const textures=project.assets.filter(a=>used.has(a.id)).reduce((sum,a)=>sum+('faces' in a?Object.values(a.faces):[a.dataUrl]).reduce((n,uri)=>n+uri.length*.75,0),0);
  const visual=project.passes.filter(v=>v.enabled);
  const code=[sourceOf(project,'common'),...visual.map(v=>sourceOf(project,v.id))].join('\n').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,'');
  const notes:string[]=[];
  if(/\biGyro\b/.test(code))notes.push(L('陀螺仪需要播放器传入 readGyro，未提供时为零。','Gyroscope needs player readGyro, otherwise zero.'));
  if(/\b(iAudio\w*|audioFFT|audioWave|iGesture|iOrientation|iAccelerometer)\b/.test(code))notes.push(L('音频、双指手势、加速度与姿态仅限工作台，导出值为零。','Audio, acceleration and orientation are studio only and export as zero.'));
  if(hya)settings.append(budget,...notes.map(n=>el('p',n,'muted')));
  let projectBytes:number|undefined;
  const preflight=(issues:string[])=>{status.textContent=compatibility(p.app.state.project,issues,notes,Number(inputs[0]!.value),Number(inputs[1]!.value),p.runtime()?.status().bufferFormat).join('\n')};
  const estimate=()=>{
    stop();
    if(hya)preflight(engineExportMessages(p.app.state.project,'haiyue'));
    const mib=2*Number(inputs[0]!.value)*Number(inputs[1]!.value)*(4+visual.filter(v=>v.id!=='image').length*8)/1048576;
    budget.textContent=visual.length+' Pass · '+L('双缓冲约 ','Render targets ≈ ')+mib.toFixed(1)+' MiB · '+L('源码循环处数 ','Loop sites ')+(code.match(/\b(for|while|loop)\b/g)?.length??0)+' · '+L('纹理调用处数 ','Texture call sites ')+(code.match(/\btexture\w*\s*\(/g)?.length??0);
    if(mib>budgetTarget.field.valueAsNumber&&budgetTarget.field.valueAsNumber>0){
      const scale=Math.sqrt(budgetTarget.field.valueAsNumber/mib)
      budget.textContent+=' · 建议分辨率 '+Math.max(1,Math.floor(+inputs[0]!.value*scale))+'×'+Math.max(1,Math.floor(+inputs[1]!.value*scale))
    }
    const bytes=sourceBytes+textures+(include.checked?(projectBytes??=new TextEncoder().encode(JSON.stringify(project)).length):0);
    stats.textContent=L('引用纹理约 ','Textures ≈ ')+(textures/1024).toFixed(1)+' KiB · '+L('文件预估 ','File ≈ ')+(bytes/1024).toFixed(1)+' KiB · '+L('预览后显示准确大小','Preview for exact file size');
  };
  settings.prepend(preset,checkbox(lock,L('锁定宽高比','Lock aspect ratio')));
  settings.append(offset.row);
  const interval=p.runtime()?.loop;
  if(hya&&interval){
    const use=el('button',L('使用时间轴区间','Use timeline range'),'secondary');
    use.onclick=()=>{if(exporting)return;if(interval.end-interval.start<1){view.error.textContent=L('HYA 有限循环至少需要 1 秒，请延长选区。','HYA loops require at least one second.');return;}offset.field.value=String(interval.start);inputs[2]!.value=String(interval.end-interval.start);unlimited.checked=false;loop.checked=true;syncPlayback();estimate();};
    settings.append(use);
  }
  settings.append(checkbox(include,L('附带完整工程（含未使用的素材及源码）','Include project, unused assets and sources')),stats);
  if(hya)settings.append(el('p',L('文件始终包含实时 WGSL。起点偏移仅作用于 iTime，反馈从空白开始。','Includes WGSL. Offset shifts iTime. Feedback starts empty.'),'muted'));
  if(p.app.state.project.passes.some(v=>v.enabled&&v.sampling?.some(Boolean)))settings.append(el('p',L('HYA 保留 2D 基础层的过滤和寻址。立方贴图使用默认采样，不包含 mip 链。','HYA preserves base-level 2D filtering and addressing. Cubemaps use default sampling. No mip chain.'),'muted'));
  if(hya){
    settings.append(compare.row,variants.row,budgetTarget.row)
    if(project.passes.some(v=>v.enabled&&v.target))settings.append(el('p','HYA v1 所有 Buffer 使用素材尺寸和播放器默认精度，建议开启差异热图检查。'))
  }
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
   if(hya)preflight(issues);
   view.error.dataset.state = 'message';
   view.error.textContent = issues.join('\n');
   preview.disabled=button.disabled = issues.length > 0;
  }
  select.onchange = update;
  button.onclick = () => generate(false);
  preview.onclick = () => generate(true);
  async function generate(play:boolean,multiple=false,mode?:'check'|'pack') {
   if (exporting || button.disabled) return;
   p.flush();
   update();
   if (button.disabled) return;
   const target = currentTarget();
   const startTime=offset.field.valueAsNumber;
   stop();offset.field.disabled=preview.disabled=include.disabled=lock.disabled=preset.disabled=select.disabled=button.disabled=true;
   exporting = true;batch.disabled=sizes.field.disabled=true; for (const input of [...inputs, loop, unlimited]) input.disabled = true;
   view.error.textContent = t('正在编译并打包…');
   try {
    const {snapshot,matches:current}=p.app.renderingSnapshot();
    const archive=new BatchZip();
    if(multiple&&disk.field.checked)await archive.openFolder('ShaderLab-HYA');
    const matches=()=>current()&&view.root.isConnected;
    const options = hya ? hyaExportOptions({width:Number(inputs[0]!.value),height:Number(inputs[1]!.value),duration:Number(inputs[2]!.value),loop:loop.checked,unlimited:unlimited.checked}) : undefined;
    if(!hya && p.app.state.compile.acceptedRevision!==p.app.state.revision)await p.compile();
    if (!matches()) throw Error(t('作品已修改，已取消导出'));
    if (!hya && p.app.state.compile.status !== 'ready') throw Error(t('请先修复编译错误'));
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
     const policy=await delivery.read(options!.duration,options!.unlimited===true,!!mode);
     if(!matches())return;
     if(multiple){
      const list=sizes.field.value.trim().split(/[,，;\n]+/).map(item=>{
        const m=/^\s*(\d+)\s*[x×X]\s*(\d+)\s*$/.exec(item);
        if(!m)throw Error(L('尺寸格式示例 512x512, 1024x1024','Use 512x512, 1024x1024'));
        return hyaExportOptions({...options,width:Number(m[1]),height:Number(m[2])});
      });
      if(list.length>8||new Set(list.map(v=>v.width+'x'+v.height)).size!==list.length)throw Error(L('请填写 1–8 个不同的尺寸','Enter 1–8 distinct sizes'));
      const presets=variants.field.checked?manifest.presets:[]
      for(const [i,variant] of [undefined,...presets].entries())for(const size of list){
        if(!matches())return;
        const parameters=manifest.parameters.map(v=>({...v,value:variant?.values[v.slot]??v.value}))
        const item=createHyaAsset({...snapshot,parameters},{...manifest,parameters},size,include.checked,policy.metadata);
        await archive.append((variant?'preset-'+i+'-':'')+size.width+'x'+size.height+'-'+item.filename,item.bytes);
        await new Promise(resolve=>setTimeout(resolve,0));
      }
      if(matches()){await archive.save(view.body,p.download,'ShaderLab-HYA');view.error.textContent=L('已导出 ','Exported ')+list.length*(1+presets.length)+' HYA';}
      return;
     }
     const asset = createHyaAsset(snapshot, manifest, options, include.checked,policy.metadata);
     stats.textContent='HYA · '+(asset.bytes.byteLength/1024).toFixed(1)+' KiB';
     try{localStorage.setItem(key,JSON.stringify({...options,startTime,lock:lock.checked,include:include.checked}));}catch{}
     if(mode){
       const {verify}=await import('./hyaVerify.js');
       if(!matches())return;
       player=new AbortController();
       await verify(p,snapshot,asset,options!,startTime,replay.field.checked,mode==='pack',player,pair,matches,policy);
       view.error.textContent='检测完成';return;
     }
     if(play){const {previewHya}=await import('./hyaPreview.js');if(!matches())return;player=new AbortController();canvas.hidden=false;const signal=player.signal;
      comparison.textContent=options?.loop?L('首轮播放结束后计算首尾帧差异…','Checking loop at end of first playback…'):'';
      const runtime=p.runtime()!;
      const compareFrame=compare.field.checked?await (await import('./delivery.js')).reference(snapshot,canvas,options!,startTime,signal,pair):undefined
      if(signal.aborted)return
      await previewHya(canvas,runtime.engine.device,asset.bytes,signal,()=>runtime.input.motion(runtime.gyro),cover,
        value=>comparison.textContent=L('首尾帧平均 RGBA 差异 ','Mean RGBA loop difference ')+value.toFixed(2)+'% (64×64)'+(value>4?L(' · 尝试将时长设为周期的整数倍，或平滑混合首尾。',' · Match the motion period or blend the ends.'):''),
        fps=>cadence.textContent=fps.toFixed(1)+' FPS · '+(1000/fps).toFixed(1)+' ms / frame'+(fps<30?L(' · 可尝试降低输出分辨率',' · Try reducing resolution'):''),compareFrame);
      if(!signal.aborted)saveCover.disabled=false;view.error.textContent='';return;}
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
    stop();view.error.dataset.state = 'error';
    view.error.textContent = t(String(error instanceof Error ? error.message : error));
   } finally {
    offset.field.disabled=preview.disabled=include.disabled=lock.disabled=preset.disabled=select.disabled=false;
    batch.disabled=sizes.field.disabled=exporting = false; for (const input of [...inputs, loop, unlimited]) input.disabled = false;
    syncPlayback();
    preview.disabled=button.disabled = engineExportMessages(p.app.state.project, target).length > 0;
   }
  };
  const field = el('label', t('目标引擎'));
  field.htmlFor = select.id;
  field.hidden = select.hidden = hya;
  if(hya){
    preview.id='hya-preview'
    movie.classList.add('hya-video')
    const check=action('多时间点检测 · JSON',()=>generate(false,false,'check')),pack=action('导出素材交付包',()=>generate(false,false,'pack'));
    check.id='hya-check';pack.id='hya-delivery';
    view.body.append(preview,button,comparison,saveCover,movie,canvas,pair,cadence,description,settings,checks,delivery.panel,replay.row,el('small','默认按 30 FPS 重放前 3 秒，比较 5 帧。交付包包含 HYA、封面、WebM、参数与报告。'),check,pack,device,sizes.row,disk.row,batch)
  }
  else view.body.append(field,select,description,button);
  update();
  syncPlayback();
  return view;
 }
 return{show,engineExport};
}
