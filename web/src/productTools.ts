import {dock,addControls,transition,widget} from './controlWidgets.js';
import {resources} from './resources.js';
import {inputPanel} from './inputPanel.js';
import {materialPanel} from './materialPanel.js';
import {sharing as showMedia} from './mediaExport.js';
import {inspection} from './inspectionPanel.js';
import {visible,sliderPosition,sliderValue,displayOptions} from './parameterDisplay.js';
import {parameterControls,timeline} from './timeline.js';
import { icon, withIcon } from './icons.js';
import {localizeText} from '../../shared/dist/views/i18n.js';
import {nextParameter,type ShaderParameter,type ParameterValue} from '../../shared/dist/domain/parameters.js';
import {filterLibrary,duplicateProject,type LibraryFilter,type LibraryProject} from '../../shared/dist/domain/library.js';
import {getLocale,onLocaleChange,t} from '../../shared/dist/views/i18n.js';
import {createExampleContribution,EXAMPLE_CATALOG_LIMITS,OFFICIAL_EXAMPLE_FOLDER,OFFICIAL_EXAMPLE_REPOSITORY_URL} from '../../shared/dist/domain/exampleCatalog.js';
import type {ShaderProject} from './model.js';
const L=localizeText;
import {productElement,productDialog,action,input,select,type ProductPorts} from './toolDialog.js';
export {productElement,productDialog,type ProductPorts} from './toolDialog.js';
export function installProductTools(p:ProductPorts){
 const actions=productElement('div','','product-actions');document.querySelector('.project-bar')!.append(actions);
 const menu=action('',()=>{const view=productDialog(L('创作工具','Creative tools'));for(const item of choices){const [id,zh,en,fn]=item;const b=action(L(zh,en),()=>{view.root.close();return fn();});b.id=id;view.body.append(b);}});menu.append(icon('more-horizontal',20));menu.id='product-menu';menu.ariaLabel=L('创作工具','Creative tools');menu.title=menu.ariaLabel;actions.append(menu);const localeOff=onLocaleChange(()=>{menu.ariaLabel=menu.title=L('创作工具','Creative tools');});
 const sharing=(target?:'frames'|'video'|'png'|'share')=>showMedia(p,target);
 const choices=[
  ['parameters-button','参数','Parameters',()=>parameters()],['creation-button','素材库','Creation library',()=>p.creations?.()],['engine-export-button','导出到引擎','Export to engine',()=>p.engineExport?.()],['library-button','整理','Organize',()=>metadata()],['inspect-button','调试','Inspect',()=>inspection(p)],['share-button','分享','Share',()=>sharing()],
  ['lan-button','手机局域网预览','LAN preview',async()=> (await import('./devicePreview.js')).hostPreview(p)],
  ['module-button','公共函数库','WGSL modules',async()=> (await import('./modules.js')).modules(p)],
  ['dependencies-button','工程依赖与健康检查','Dependencies & health',async()=> (await import('./dependencies.js')).dependencies(p)],
  ['layouts-button','个人工作区','Workspace layouts',()=>p.store?.showLayouts?.()],
  ['resources-button','工程资源','Project assets',()=>resources(p)],
  ['input-button','交互与音频','Input & audio',()=>inputPanel(p)],
  ['material-button','画面与材质','Canvas & material',()=>materialPanel(p)],
  ['timeline-button','时间轴与关键帧','Timeline & keys',()=>timeline(p)],
  ['search-project','跨 Pass 查找','Search passes',()=>p.find?.()],
  ['contribute-example','投稿官方示例','Contribute an official example',()=>{p.flush();showExampleContribution(p.app.snapshot(),p.download);}],
 ] as const;
 const session=()=>p.app.state.session;
 function parameters(){if(document.querySelector('#parameters-dialog'))return;p.flush();const owner=session(),view=productDialog(L('参数与预设','Parameters & presets'));view.root.id='parameters-dialog';dock(view.root,p);
  const assert=()=>{if(owner!==session())throw Error(L('作品已切换，请重新打开面板。','Project changed. Reopen the panel.'));};
  const update=(values:ShaderParameter[],presets=p.app.state.project.parameterPresets??[])=>{try{assert();
    const {recompile}=p.app.configureParameters(values,presets);
    if(recompile)void p.compile().catch(e=>view.error.textContent=String(e));
    else p.runtime()?.setParameters(values);
    p.changed();view.error.textContent='';}catch(e){view.error.textContent=String(e);}};
  const draw=()=>{view.body.replaceChildren(productElement('p',L('在代码中用 iParams[槽位].x 读取数值和开关，.rgb 读取颜色。调整立即生效，无需重新编译。','Read iParams[slot].x for numbers and switches, .rgb for colors. Adjustments update without compilation.'),'muted'));
   const current=p.app.state.project.parameters??[];
   const reveal=input('显示隐藏参数','','checkbox');
   if(current.some(v=>v.visibleIf)){
     reveal.field.checked=view.root.dataset.reveal==='yes';
     reveal.field.onchange=()=>{view.root.dataset.reveal=reveal.field.checked?'yes':'no';draw()};
     view.body.append(reveal.row);
   }
   const appendCard=parameterControls(view.body,p,values=>{update(values);draw();});
   for(const param of current){
     if(!reveal.field.checked&&!visible(param,current))continue;
     const card=productElement('section','','parameter-card'),title=input(L('名称','Name'),param.name);title.field.maxLength=60;title.field.onchange=()=>{update((p.app.state.project.parameters??[]).map(v=>v.slot===param.slot?{...v,name:title.field.value}:v));};card.append(title.row,productElement('code',`iParams[${param.slot}]${param.kind==='color'?'.rgb':'.x'}`));
    const value=input(L('值','Value'),String(param.value),param.kind==='float'?'range':param.kind==='color'?'color':'checkbox');value.field.dataset.slot=String(param.slot);value.field.checked=param.value===true;if(param.kind==='float'){value.field.min=String(param.mapping?0:param.min);
     value.field.max=String(param.mapping?10000:param.max);
     value.field.step=String(param.mapping?1:param.step);
     value.field.value=String(sliderPosition(param,Number(param.value)));}
     const format=(n:ParameterValue)=>String(n)+(param.unit?' '+param.unit:'');
     const output=productElement('output',format(param.value));value.row.append(output);value.field.oninput=()=>{const next:ParameterValue=param.kind==='float'?sliderValue(param,Number(value.field.value)):param.kind==='bool'?value.field.checked:value.field.value;update((p.app.state.project.parameters??[]).map(v=>v.slot===param.slot?{...v,value:next}:v));output.textContent=format(next);if(param.kind==='bool'&&current.some(v=>v.visibleIf?.slot===param.slot))draw();if(param.kind==='color')view.body.querySelector('[data-gradient="'+param.slot+'"]')?.dispatchEvent(new Event('palette'));};if(param.control?.type!=='enum')card.append(value.row);
    widget(card,param,p,update);
    displayOptions(card,param,current,next=>{
      update((p.app.state.project.parameters??[]).map(q=>q.slot===param.slot?{...next,name:q.name,value:q.value}:q));draw();
    });
    if(param.kind==='float'&&param.control?.type!=='enum'){const range=productElement('div','','product-row');for(const key of ['min','max','step'] as const){const f=input(key,String(param[key]),'number');f.field.onchange=()=>{const n=Number(f.field.value),next={...(p.app.state.project.parameters??[]).find(v=>v.slot===param.slot)!,[key]:n};next.value=Math.max(next.min!,Math.min(next.max!,Number(next.value)));next.initial=Math.max(next.min!,Math.min(next.max!,Number(next.initial)));const presets=(p.app.state.project.parameterPresets??[]).map(v=>({...v,values:{...v.values,...(Object.hasOwn(v.values,String(param.slot))?{[param.slot]:Math.max(next.min!,Math.min(next.max!,Number(v.values[String(param.slot)])))}:{})}}));update((p.app.state.project.parameters??[]).map(v=>v.slot===param.slot?next:v),presets);draw();};range.append(f.row);}card.append(range);}
    card.append(action(L('设为默认','Set as default'),()=>{update((p.app.state.project.parameters??[]).map(v=>v.slot===param.slot?{...v,initial:v.value}:v));draw();}),action(L('重置','Reset'),()=>{update((p.app.state.project.parameters??[]).map(v=>v.slot===param.slot?{...v,value:v.initial}:v));draw();}),action(L('移除','Remove'),()=>{const presets=(p.app.state.project.parameterPresets??[]).map(v=>({...v,values:Object.fromEntries(Object.entries(v.values).filter(([slot])=>slot!==String(param.slot)))}));update((p.app.state.project.parameters??[]).filter(v=>v.slot!==param.slot).map(v=>{if(v.visibleIf?.slot===param.slot||v.driver?.slot===param.slot){
       v={...v};if(v.visibleIf?.slot===param.slot)delete v.visibleIf;if(v.driver?.slot===param.slot)delete v.driver;
    }
    if(!v.control?.slots.includes(param.slot))return v;const {control,...rest}=v;return rest}),presets);draw();}));appendCard(card,param);
   }
   addControls(view.body,p,update,draw);
   const add=productElement('div','','product-row');for(const kind of ['float','color','bool'] as const)add.append(withIcon(action(L({float:'滑块',color:'颜色',bool:'开关'}[kind],{float:'Slider',color:'Color',bool:'Switch'}[kind]),()=>{const values=[...p.app.state.project.parameters??[]];values.push(nextParameter(values,kind));update(values);draw();}),'plus'));view.body.append(add,productElement('h3',L('预设','Presets')));
   const name=input(L('预设名称','Preset name'),'');name.field.maxLength=60;view.body.append(name.row,action(L('保存当前参数','Save current values'),()=>{const nameValue=name.field.value.trim();if(!nameValue)throw Error(L('请输入名称','Enter a name'));const preset={name:nameValue,values:Object.fromEntries((p.app.state.project.parameters??[]).map(v=>[String(v.slot),v.value]))};update([...(p.app.state.project.parameters??[])],[...(p.app.state.project.parameterPresets??[]).filter(v=>v.name!==nameValue),preset]);draw();}));
   const fade=transition(view.body,p,update,draw);
   for(const preset of p.app.state.project.parameterPresets??[]){const row=productElement('div','','product-row');row.append(action(preset.name,()=>fade(preset)),action(L('删除预设','Delete preset'),()=>{update([...(p.app.state.project.parameters??[])],(p.app.state.project.parameterPresets??[]).filter(v=>v.name!==preset.name));draw();}));view.body.append(row);}
  };draw();
 }
 function metadata(){p.flush();const owner=session(),view=productDialog(L('整理作品','Organize project')),lib=p.app.state.project.library,folder=input(L('文件夹','Folder'),lib?.folder??''),tags=input(L('标签（逗号分隔）','Tags (comma separated)'),lib?.tags.join(', ')??''),favorite=input(L('收藏','Favorite'),'','checkbox');folder.field.maxLength=60;favorite.field.checked=lib?.favorite??false;view.body.append(folder.row,tags.row,favorite.row,action(L('应用','Apply'),()=>{if(owner!==session())throw Error('Project changed');p.app.change(project=>{project.library={folder:folder.field.value.trim(),tags:[...new Set(tags.field.value.split(/[,，]/).map(v=>v.trim()).filter(Boolean))],favorite:favorite.field.checked};});p.changed();view.root.close();}));}
 return{launch:(id:string)=>choices.find(v=>v[0]===id)?.[3](),timeline:()=>timeline(p),parameters,metadata,inspection:()=>inspection(p),sharing,dispose:localeOff};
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
  favorite(value: boolean): Promise<void>;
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
    'star', () => options.favorite(!favorite));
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
