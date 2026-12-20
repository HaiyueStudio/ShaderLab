import { icon, withIcon } from './icons.js';
import {localizeText} from '../../shared/dist/views/i18n.js';
import type {ShaderApplication} from '../../shared/dist/application/application.js';
import {nextParameter,type ShaderParameter,type ParameterValue} from '../../shared/dist/domain/parameters.js';
import {encodeShare,exportSpec,FrameArchive,type ExportShape} from '../../shared/dist/domain/sharing.js';
import {inspectPixel,passDependencies} from '../../shared/dist/domain/inspection.js';
import {filterLibrary,duplicateProject,type LibraryFilter,type LibraryProject} from '../../shared/dist/domain/library.js';
import {getLocale,onLocaleChange,t} from '../../shared/dist/views/i18n.js';
import {createExampleContribution,EXAMPLE_CATALOG_LIMITS,OFFICIAL_EXAMPLE_FOLDER,OFFICIAL_EXAMPLE_REPOSITORY_URL} from '../../shared/dist/domain/exampleCatalog.js';
import {ShaderRuntime} from './runtime.js';
import type {ShaderProject,PassId} from './model.js';
const L=localizeText;
export function productElement<K extends keyof HTMLElementTagNameMap>(tag:K,text='',cls=''){const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;}
export function productDialog(title:string){const root=productElement('dialog','','product-drawer'),head=productElement('header'),body=productElement('div','','product-body'),error=productElement('p','','recovery-error'),close=withIcon(productElement('button','','icon-button'),'close');close.ariaLabel=L('关闭','Close');close.onclick=()=>root.close();head.append(productElement('h2',title),close);root.append(head,body,error);root.addEventListener('click',e=>{if(e.target===root){const r=root.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)root.close();}});root.addEventListener('close',()=>root.remove(),{once:true});document.body.append(root);root.showModal();return{root,body,error};}
function action(text:string,fn:()=>unknown){const b=productElement('button',text,'secondary');b.type='button';b.onclick=()=>{if(b.disabled)return;b.disabled=true;void Promise.resolve().then(fn).catch(error=>{const target=b.closest('dialog')?.querySelector('.recovery-error');if(target)target.textContent=String(error);else window.dispatchEvent(new CustomEvent('shaderlab-recovery-error',{detail:String(error)}));}).finally(()=>{b.disabled=false;});};return b;}
function input(label:string,value:string,type='text'){const row=productElement('label','','product-field'),name=productElement('span',label),field=productElement('input');field.type=type;field.value=value;field.ariaLabel=label;row.append(name,field);return{row,field};}
function select<T extends string>(label:string,items:readonly T[],value:T){const row=productElement('label','','product-field'),field=productElement('select');field.ariaLabel=label;for(const value of items){const o=productElement('option',value);o.value=value;field.append(o);}field.value=value;row.append(productElement('span',label),field);return{row,field};}
export interface ProductPorts{app:ShaderApplication;runtime():ShaderRuntime|undefined;compile():Promise<unknown>;changed():void;flush():void;download(bytes:BlobPart,name:string,type:string):void;open(project:ShaderProject):Promise<void>;creations?():unknown;engineExport?():unknown;hyaExport?():unknown}
export function installProductTools(p:ProductPorts){
 const actions=productElement('div','','product-actions');document.querySelector('.project-bar')!.append(actions);
 const menu=action('',()=>{const view=productDialog(L('创作工具','Creative tools'));for(const item of choices){const [id,zh,en,fn]=item;const b=action(L(zh,en),()=>{view.root.close();return fn();});b.id=id;view.body.append(b);}});menu.append(icon('more-horizontal',20));menu.id='product-menu';menu.ariaLabel=L('创作工具','Creative tools');menu.title=menu.ariaLabel;actions.append(menu);const localeOff=onLocaleChange(()=>{menu.ariaLabel=menu.title=L('创作工具','Creative tools');});
 const choices=[
  ['parameters-button','参数','Parameters',()=>parameters()],['creation-button','素材库','Creation library',()=>p.creations?.()],['engine-export-button','导出到引擎','Export to engine',()=>p.engineExport?.()],['library-button','整理','Organize',()=>metadata()],['inspect-button','调试','Inspect',()=>inspection()],['share-button','分享','Share',()=>sharing()],
  ['hya-export-button','导出 HYA 素材','Export HYA asset',()=>p.hyaExport?.()],
  ['contribute-example','投稿官方示例','Contribute an official example',()=>{p.flush();showExampleContribution(p.app.snapshot(),p.download);}],
 ] as const;
 const session=()=>p.app.state.session;
 function parameters(){p.flush();const owner=session(),view=productDialog(L('参数与预设','Parameters & presets'));view.root.id='parameters-dialog';
  const assert=()=>{if(owner!==session())throw Error(L('作品已切换，请重新打开面板。','Project changed. Reopen the panel.'));};
  const update=(values:ShaderParameter[],presets=p.app.state.project.parameterPresets??[])=>{try{assert();p.app.configureParameters(values,presets);p.runtime()?.setParameters(values);p.changed();view.error.textContent='';}catch(e){view.error.textContent=String(e);}};
  const draw=()=>{view.body.replaceChildren(productElement('p',L('在代码中用 iParams[槽位].x 读取数值和开关，.rgb 读取颜色。调整立即生效，无需重新编译。','Read iParams[slot].x for numbers and switches, .rgb for colors. Adjustments update without compilation.'),'muted'));
   for(const param of p.app.state.project.parameters??[]){const card=productElement('section','','parameter-card'),title=input(L('名称','Name'),param.name);title.field.maxLength=60;title.field.onchange=()=>{update((p.app.state.project.parameters??[]).map(v=>v.slot===param.slot?{...v,name:title.field.value}:v));};card.append(title.row,productElement('code',`iParams[${param.slot}]${param.kind==='color'?'.rgb':'.x'}`));
    const value=input(L('值','Value'),String(param.value),param.kind==='float'?'range':param.kind==='color'?'color':'checkbox');value.field.dataset.slot=String(param.slot);value.field.checked=param.value===true;if(param.kind==='float'){value.field.min=String(param.min);value.field.max=String(param.max);value.field.step=String(param.step);}const output=productElement('output',String(param.value));value.row.append(output);value.field.oninput=()=>{const next:ParameterValue=param.kind==='float'?Number(value.field.value):param.kind==='bool'?value.field.checked:value.field.value;update((p.app.state.project.parameters??[]).map(v=>v.slot===param.slot?{...v,value:next}:v));output.textContent=String(next);};card.append(value.row);
    if(param.kind==='float'){const range=productElement('div','','product-row');for(const key of ['min','max','step'] as const){const f=input(key,String(param[key]),'number');f.field.onchange=()=>{const n=Number(f.field.value),next={...param,[key]:n};next.value=Math.max(next.min!,Math.min(next.max!,Number(next.value)));next.initial=Math.max(next.min!,Math.min(next.max!,Number(next.initial)));const presets=(p.app.state.project.parameterPresets??[]).map(v=>({...v,values:{...v.values,...(Object.hasOwn(v.values,String(param.slot))?{[param.slot]:Math.max(next.min!,Math.min(next.max!,Number(v.values[String(param.slot)])))}:{})}}));update((p.app.state.project.parameters??[]).map(v=>v.slot===param.slot?next:v),presets);draw();};range.append(f.row);}card.append(range);}
    card.append(action(L('设为默认','Set as default'),()=>{update((p.app.state.project.parameters??[]).map(v=>v.slot===param.slot?{...v,initial:v.value}:v));draw();}),action(L('重置','Reset'),()=>{update((p.app.state.project.parameters??[]).map(v=>v.slot===param.slot?{...v,value:v.initial}:v));draw();}),action(L('移除','Remove'),()=>{const presets=(p.app.state.project.parameterPresets??[]).map(v=>({...v,values:Object.fromEntries(Object.entries(v.values).filter(([slot])=>slot!==String(param.slot)))}));update((p.app.state.project.parameters??[]).filter(v=>v.slot!==param.slot),presets);draw();}));view.body.append(card);
   }
   const add=productElement('div','','product-row');for(const kind of ['float','color','bool'] as const)add.append(withIcon(action(L({float:'滑块',color:'颜色',bool:'开关'}[kind],{float:'Slider',color:'Color',bool:'Switch'}[kind]),()=>{const values=[...p.app.state.project.parameters??[]];values.push(nextParameter(values,kind));update(values);draw();}),'plus'));view.body.append(add,productElement('h3',L('预设','Presets')));
   const name=input(L('预设名称','Preset name'),'');name.field.maxLength=60;view.body.append(name.row,action(L('保存当前参数','Save current values'),()=>{const nameValue=name.field.value.trim();if(!nameValue)throw Error(L('请输入名称','Enter a name'));const preset={name:nameValue,values:Object.fromEntries((p.app.state.project.parameters??[]).map(v=>[String(v.slot),v.value]))};update([...(p.app.state.project.parameters??[])],[...(p.app.state.project.parameterPresets??[]).filter(v=>v.name!==nameValue),preset]);draw();}));
   for(const preset of p.app.state.project.parameterPresets??[]){const row=productElement('div','','product-row');row.append(action(preset.name,()=>{update((p.app.state.project.parameters??[]).map(v=>Object.hasOwn(preset.values,String(v.slot))?{...v,value:preset.values[String(v.slot)]!}:v));draw();}),action(L('删除预设','Delete preset'),()=>{update([...(p.app.state.project.parameters??[])],(p.app.state.project.parameterPresets??[]).filter(v=>v.name!==preset.name));draw();}));view.body.append(row);}
  };draw();
 }
 function metadata(){p.flush();const owner=session(),view=productDialog(L('整理作品','Organize project')),lib=p.app.state.project.library,folder=input(L('文件夹','Folder'),lib?.folder??''),tags=input(L('标签（逗号分隔）','Tags (comma separated)'),lib?.tags.join(', ')??''),favorite=input(L('收藏','Favorite'),'','checkbox');folder.field.maxLength=60;favorite.field.checked=lib?.favorite??false;view.body.append(folder.row,tags.row,favorite.row,action(L('应用','Apply'),()=>{if(owner!==session())throw Error('Project changed');p.app.change(project=>{project.library={folder:folder.field.value.trim(),tags:[...new Set(tags.field.value.split(/[,，]/).map(v=>v.trim()).filter(Boolean))],favorite:favorite.field.checked};});p.changed();view.root.close();}));}
 async function inspection(){const r=p.runtime();if(!r)throw Error(L('请先运行作品','Run the project first'));const owner=session(),view=productDialog(L('画面与 Pass 调试','Pixels & passes'));view.root.id='inspection-dialog';const pass=select(L('单独查看','Isolate pass'),p.app.state.project.passes.filter(v=>v.enabled).map(v=>v.id),r.viewed),image=productElement('canvas'),info=productElement('pre'),timing=productElement('pre'),graph=productElement('pre');image.className='inspection-image';image.width=image.height=0;
  const update=async()=>{if(owner!==session())return;const pixels=await r.readImage(pass.field.value as PassId);if(!view.root.isConnected)return;image.width=pixels.width;image.height=pixels.height;image.dataset.ready='true';image.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels.pixels),pixels.width,pixels.height),0,0);image.onclick=event=>{const rect=image.getBoundingClientRect();info.textContent=JSON.stringify(inspectPixel(pixels,(event.clientX-rect.left)/rect.width,(event.clientY-rect.top)/rect.height),null,2);};};
  pass.field.onchange=()=>{r.viewed=pass.field.value as PassId;void update().catch(e=>view.error.textContent=String(e));};r.profiler.enabled=true;graph.textContent=passDependencies(p.app.state.project).map(v=>v.id+'\n'+v.channels.map(c=>`  iChannel${c.index} ← ${c.source}${c.timing?' · '+L(c.timing==='current'?'当前帧':'上一帧',c.timing+' frame'):''}`).join('\n')).join('\n\n');
  const tick=()=>{timing.textContent=(r.profiler.timings.length?r.profiler.timings.map(v=>v.pass+': '+v.milliseconds.toFixed(3)+' ms '+(v.kind==='gpu'?'GPU':L('CPU 编码','CPU encoding'))).join('\n'):L('计时采样中…','Sampling timings…'))+(r.profiler.supported?'':'\n'+L('设备未启用 GPU 时间戳，仅显示 CPU 命令编码耗时。','GPU timestamps are unavailable. Showing CPU command encoding time.'));};const timer=setInterval(tick,500);view.root.addEventListener('close',()=>{clearInterval(timer);r.profiler.enabled=false;r.viewed='image';},{once:true});view.body.append(pass.row,action(L('刷新画面','Refresh pixels'),update),productElement('p',L('点击图像查看左下角坐标、UV 与颜色。浮点 Buffer 预览会限制到 0–1。','Click to inspect bottom-left coordinates, UV and color. Float Buffer previews are clamped to 0–1.'),'muted'),image,info,productElement('h3',L('Pass 耗时','Pass timings')),timing,productElement('h3',L('通道依赖','Channel dependencies')),graph);tick();await update();
 }
 function sharing(){p.flush();const view=productDialog(L('分享与展示','Share & showcase'));view.root.id='sharing-dialog';view.body.append(action(L('复制只读链接','Copy read-only link'),async()=>{const payload=encodeShare(p.app.snapshot());await navigator.clipboard.writeText(location.href.split('#')[0]+'#view/'+payload);view.error.textContent=L('链接已复制。链接包含作品内容，请分享给可信的人。','Link copied. The link contains the project.');}),action(L('全屏播放','Fullscreen playback'),()=>{view.root.close();void document.getElementById('viewport')!.requestFullscreen();}));
  const shape=select<ExportShape>(L('画幅','Aspect'),['landscape','portrait','square'],'landscape'),seconds=input(L('时长（秒）','Seconds'),'3','number'),fps=select(L('帧率','FPS'),['15','30'],'30'),progress=productElement('p','','muted');seconds.field.min='1';seconds.field.max='10';view.body.append(shape.row,seconds.row,fps.row,productElement('p',L('导出从时间 0 开始的 Image 画面，不含音轨；相机和视频作品请使用系统录屏。','Export Image from time 0 without audio. Use screen recording for live camera/video projects.'),'muted'));
  let cancelled=false,busy=false;view.root.addEventListener('close',()=>{cancelled=true;},{once:true});
  const exportMedia=async(kind:'frames'|'video')=>{if(busy)return;p.flush();const snapshot=p.app.snapshot();if(snapshot.passes.some(v=>v.enabled&&v.channels.some(c=>c.kind==='camera'||c.kind==='video')))throw Error(L('实时相机与视频输入请使用系统录屏。','Use screen recording for live camera and video inputs.'));const spec=exportSpec(shape.field.value as ExportShape,Number(seconds.field.value),Number(fps.field.value));busy=true;const canvas=productElement('canvas','','export-surface'),output=productElement('canvas');canvas.style.width=spec.width+'px';canvas.style.height=spec.height+'px';output.width=spec.width;output.height=spec.height;document.body.append(canvas);const runtime=new ShaderRuntime(canvas);let recorder:MediaRecorder|undefined,stream:MediaStream|undefined;try{await runtime.initialize();runtime.setVisible(false);runtime.setExportSize(spec);snapshot.preview.scale=1;snapshot.preview.mode='canvas';snapshot.sound.enabled=false;runtime.commit(await runtime.prepare(snapshot));runtime.setPlaying(false);const archive=new FrameArchive(),chunks:BlobPart[]=[];let stopped:Promise<void>|undefined;
    if(kind==='video'){const mime=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/mp4'].find(v=>typeof MediaRecorder!=='undefined'&&MediaRecorder.isTypeSupported(v));if(!mime)throw Error(L('当前浏览器不支持视频编码，请导出序列帧。','Video encoding is unavailable. Export frames instead.'));runtime.renderExportFrame(0,spec.fps);const first=await runtime.readImage();output.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(first.pixels),first.width,first.height),0,0);stream=output.captureStream(spec.fps);recorder=new MediaRecorder(stream,{mimeType:mime});recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};stopped=new Promise((resolve,reject)=>{recorder!.onstop=()=>resolve();recorder!.onerror=()=>reject(Error('Video encoding failed'));});void stopped.catch(()=>{});recorder.start();}
    for(let i=0;i<spec.frames;i++){if(cancelled)throw Error(L('已取消导出','Export cancelled'));runtime.renderExportFrame(i,spec.fps);const pixels=await runtime.readImage();output.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels.pixels),pixels.width,pixels.height),0,0);if(kind==='frames'){const blob=await new Promise<Blob>((resolve,reject)=>output.toBlob(b=>b?resolve(b):reject(Error('PNG encoding failed')),'image/png'));archive.add(`frame-${String(i).padStart(4,'0')}.png`,new Uint8Array(await blob.arrayBuffer()));}else await new Promise(resolve=>setTimeout(resolve,1000/spec.fps));progress.textContent=`${i+1} / ${spec.frames}`;}
    const safe=snapshot.name.replace(/[^\w\u4e00-\u9fff-]/g,'_');if(recorder){recorder.stop();await stopped;p.download(new Blob(chunks),safe+(recorder.mimeType.startsWith('video/mp4')?'.mp4':'.webm'),recorder.mimeType);}else{archive.add('manifest.json',new TextEncoder().encode(JSON.stringify({...spec,origin:'top-left',source:'Image',audio:false})));p.download(archive.finish(),safe+'-frames.zip','application/zip');}progress.textContent=L('导出完成','Export complete');
   }finally{if(recorder&&recorder.state!=='inactive')recorder.stop();stream?.getTracks().forEach(v=>v.stop());await runtime.dispose();canvas.remove();busy=false;}};
  view.body.append(action(L('导出 PNG 序列 ZIP','Export PNG sequence ZIP'),()=>exportMedia('frames')),action(L('导出短视频','Export short video'),()=>exportMedia('video')),progress);
 }
 return{parameters,metadata,inspection,sharing,dispose:localeOff};
}
export function installLibraryFilters(refresh:()=>void){const filter:LibraryFilter={sort:'updated'},bar=productElement('div','','library-filters'),folder=input(L('文件夹','Folder'),''),tag=input(L('标签','Tag'),''),sort=select(L('排序','Sort'),['updated','name','oldest'],'updated'),favorite=input(L('只看收藏','Favorites only'),'','checkbox');bar.append(folder.row,tag.row,sort.row,favorite.row);document.querySelector('.my-work .section-heading')!.after(bar);for(const field of [folder.field,tag.field,sort.field,favorite.field])field.oninput=()=>{filter.folder=folder.field.value;filter.tag=tag.field.value;filter.sort=sort.field.value as NonNullable<LibraryFilter['sort']>;filter.favorites=favorite.field.checked;refresh();};const localize=()=>{for(const[row,zh,en]of [[folder.row,'文件夹','Folder'],[tag.row,'标签','Tag'],[sort.row,'排序','Sort'],[favorite.row,'只看收藏','Favorites only']]as const){row.querySelector('span')!.textContent=L(zh,en);row.querySelector('input,select')!.setAttribute('aria-label',L(zh,en));}};const localeOff=onLocaleChange(localize);return{filter,select:filterLibrary,dispose:localeOff};}
export function showExampleContribution(project:ShaderProject,download:ProductPorts['download']) {
 const view=productDialog(t('投稿官方示例'));
 view.root.id='example-contribution-dialog';
 const author=input(t('作者名称'),''),category=input(t('示例分类（可选）'),'');
 author.field.id='contribution-author';author.field.maxLength=EXAMPLE_CATALOG_LIMITS.authorLength;
 category.field.maxLength=EXAMPLE_CATALOG_LIMITS.categoryLength;
 const date=new Date().toISOString().slice(0,10),status=productElement('p','','muted'),links=productElement('div','','product-row');
 status.id='contribution-status';status.setAttribute('role','status');
 const save=action(t('下载投稿文件'),()=>{
   view.error.textContent='';status.textContent='';
   const file=createExampleContribution(project,{author:author.field.value,category:category.field.value,updatedAt:date});
   download(file.text,file.filename,'application/json');
   status.textContent=t('请在 GitHub Fork 的 {folder} 中添加 {file}，再创建 Pull Request。',{folder:OFFICIAL_EXAMPLE_FOLDER,file:file.filename});
 });
 save.id='download-contribution';
 for(const [label,path] of [['Fork 官方仓库','/fork'],['打开 GitHub PR 页面','/compare']] as const){
   const link=productElement('a',t(label),'secondary');link.href=OFFICIAL_EXAMPLE_REPOSITORY_URL+path;
   link.target='_blank';link.rel='noopener noreferrer';links.append(link);
 }
 view.body.append(productElement('p',project.name),author.row,category.row,productElement('p',t('更新于 {date}',{date}),'muted'),
  productElement('p',t('投稿文件包含源码与素材，请确认可以公开发布。'),'muted'),save,status,links);
 author.field.focus();
}
export function libraryCardActions(element: HTMLElement, summary: LibraryProject, options: {
  load(): Promise<ShaderProject>;
  onOpen(): void;
  save(project: ShaderProject): Promise<void>;
  contribute(project: ShaderProject): void;
  remove(): Promise<void>;
}) {
  const trigger = productElement('button', '', 'card-more');
  trigger.type = 'button';
  trigger.append(icon('more-horizontal', 22));
  trigger.title = t('更多操作');
  trigger.ariaLabel = trigger.title + ' · ' + summary.name;
  trigger.setAttribute('aria-expanded', 'false');
  const menu = productElement('div', '', 'card-menu workbench-popover');
  menu.popover = 'auto';
  menu.setAttribute('role', 'group');
  menu.ariaLabel = trigger.ariaLabel;
  trigger.popoverTargetElement = menu;

  const item = (id: string, label: string, name: Parameters<typeof icon>[0], run: () => unknown) => {
    const button = action(t(label), () => { menu.hidePopover(); return run(); });
    button.className = 'card-action';
    button.dataset.action = id;
    button.prepend(icon(name));
    menu.append(button);
    return button;
  };
  const favorite = !!summary.library?.favorite;
  const star = item('favorite', favorite ? '取消收藏' : '收藏',
    'star', async () => {
      const project = await options.load();
      await options.save({...project, library: {tags: [], folder: '', ...project.library, favorite: !project.library?.favorite}});
    });
  star.classList.toggle('is-favorite', favorite);
  star.autofocus = true;
  item('copy', '复制', 'copy', async () => {
    await options.save(duplicateProject(await options.load(), crypto.randomUUID(), new Date().toISOString()));
  });
  const submit = item('contribute', '投稿', 'upload', async () => options.contribute(await options.load()));
  submit.ariaLabel = t('投稿官方示例');
  submit.dataset.contribute = summary.id;
  item('delete', '删除', 'trash', options.remove);

  // Native popovers handle outside clicks, Escape and focus restoration.
  const close = () => menu.hidePopover();
  menu.addEventListener('beforetoggle', event => {
    const opening = (event as ToggleEvent).newState === 'open';
    trigger.setAttribute('aria-expanded', String(opening));
    if (!opening) {
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close);
      return;
    }
    options.onOpen();
    const rect = trigger.getBoundingClientRect();
    const above = innerHeight - rect.bottom < 190 && rect.top > innerHeight - rect.bottom;
    menu.style.left = Math.max(8, rect.right - 160) + 'px';
    menu.style.top = above ? 'auto' : rect.bottom + 6 + 'px';
    menu.style.bottom = above ? innerHeight - rect.top + 6 + 'px' : 'auto';
    menu.style.maxHeight = Math.max(48, (above ? rect.top : innerHeight - rect.bottom) - 14) + 'px';
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close);
  });
  element.append(trigger, menu);
}
