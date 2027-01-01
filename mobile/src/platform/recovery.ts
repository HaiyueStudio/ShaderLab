import {warmDetail} from './model-job';
import {restorePart} from '../../../shared/dist/domain/restore.js';
import {Image,TextField,Switch} from '@nativescript/core';
import type {NativeStudio} from '../studio';
import type {NativeShaderRuntime} from '../gpu-runtime';
import {previewSource} from './studio-ui';
import {LANGUAGE_LABELS} from '../project';
import {StackLayout,GridLayout,TextView,Label,type Page,type View} from '@nativescript/core';
import {hyShowNativeOverlay} from '@haiyue/native/ui';
import {HYNativeButton} from './presentation';
import {shaderTheme} from '../../../shared/dist/views/presentation.js';
import {t,getLocale} from '../../../shared/dist/views/i18n.js';
import {sourceDiff} from '../../../shared/dist/domain/source-diff.js';
import {sourceOf,languageOf} from '../../../shared/dist/domain/sourceLanguage.js';
import {codeTabs,PASS_LABELS,type ShaderProject,type CodeId,type ShaderLanguage} from '../../../shared/dist/domain/model.js';
import type {ShaderApplication,LanguageConversion} from '../../../shared/dist/application/application.js';
import type {MobileProjects} from '../storage';
import {bindShaderHighlight} from '../highlight';

function body(){const view=new StackLayout();view.padding=16;return view;}
function text(value:string){const label=new Label();label.text=value;label.textWrap=true;label.marginBottom=10;return label;}
function action(title:string,run:()=>unknown,error:Label){const button=new HYNativeButton({text:t(title),variant:'secondary',size:'compact'},shaderTheme);button.on('tap',()=>{button.isEnabled=false;void Promise.resolve().then(run).catch(failure=>{error.text=String(failure instanceof Error?failure.message:failure);}).finally(()=>button.isEnabled=true);});return button;}
function overlay(page:Page,title:string,content:StackLayout,onClosed?:()=>void,footer?:View){const modal=hyShowNativeOverlay(page,{title:t(title),content,theme:shaderTheme,kind:'drawer',width:780,closeLabel:t('关闭'),...(onClosed?{onClosed}:{}),...(footer?{footer}:{})});const close=()=>modal.close();page.on('navigatingFrom',close);void modal.closed.finally(()=>page.off('navigatingFrom',close));return modal;}
function comparison(content:StackLayout,before:string,after:string,from:ShaderLanguage,to:ShaderLanguage){
  const diff=sourceDiff(before,after);content.addChild(text(`${from.toUpperCase()} → ${to.toUpperCase()} · +${diff.added} / −${diff.removed}`));const disposers:(()=>void)[]=[];
  for(const[label,source,language]of [[t('当前代码'),before,from],[t('预览代码'),after,to]] as const){content.addChild(text(label+' · '+LANGUAGE_LABELS[language]));const editor=new TextView();editor.text=source;editor.editable=false;editor.height=240;editor.className='editor-source';editor.padding=12;editor.fontFamily='monospace';editor.accessibilityLabel=label;const highlight=bindShaderHighlight(editor,()=>language);disposers.push(()=>highlight.dispose());content.addChild(editor);}
  content.addChild(text(t('逐行差异')+'\n'+diff.lines.filter(line=>line.kind!=='same').slice(0,400).map(line=>(line.kind==='added'?'+ ':'− ')+line.text).join('\n')));return()=>disposers.forEach(dispose=>dispose());
}
function recoveryList(unreadable:string[], empty:string) {
  const content = body(), error = text('');
  content.addChild(error);
  if (unreadable.length) error.text = t('有 {count} 个作品暂时无法读取，原始数据已保留。', {count:unreadable.length});
  if (empty) content.addChild(text(t(empty)));
  return {content, error};
}
export async function showNativeDrafts(page:Page,projects:MobileProjects,open:(project:ShaderProject,pass:CodeId,identity:string)=>void){
  await projects.ready();
  const {items, unreadable} = await projects.archive.listDrafts();
  const {content, error} = recoveryList(unreadable, items.length ? '' : '暂无可恢复草稿');
  const modal = overlay(page,'恢复草稿',content);
  for(const item of items){content.addChild(text(item.name+' · '+new Date(item.modifiedAt).toLocaleString(getLocale())+' · '+PASS_LABELS[item.pass]));const button=action('恢复到编辑器',async()=>{const draft=await projects.restoreDraft(item.id);if(!draft)throw Error(t('草稿不存在。'));modal.close();await modal.closed;open(draft.project,draft.pass,draft.identity);},error);button.accessibilityIdentifier='restore-draft-'+item.id;content.addChild(button);}
}
export async function showNativeTrash(page:Page,projects:MobileProjects,refresh:()=>Promise<void>){
  await projects.ready();
  const {items, unreadable} = await projects.archive.listTrash();
  const {content, error} = recoveryList(unreadable, items.length ? '' : '回收站为空');
  overlay(page,'回收站',content);
  for(const item of items){const row=body();row.addChild(text(item.name+' · '+new Date(item.deletedAt).toLocaleString(getLocale())));row.addChild(action('恢复作品',async()=>{await projects.archive.recover(item.id);content.removeChild(row);await refresh();},error));content.addChild(row);}
}
export async function reviewNativeConversion(page:Page,app:ShaderApplication,plan:LanguageConversion):Promise<boolean>{
  const content=body(),error=text(''),footer=new GridLayout();footer.columns='*,8,*';content.addChild(error);const dispose=comparison(content,plan.before,plan.after,plan.from,plan.to);content.addChild(text(t('应用前自动创建检查点，可使用撤销恢复原代码与语言。')));let applied=false;const modal=overlay(page,'预览语言转换',content,()=>{dispose();if(!applied)app.cancelLanguageConversion(plan);},footer);
  modal.page.accessibilityIdentifier='shader-conversion-preview';
  const apply=action('应用转换',async()=>{applied=await app.applyLanguageConversion(plan);if(applied)modal.close();else error.text=t('转换预览已失效，请重新转换。');},error);apply.id=apply.accessibilityIdentifier='conversion-apply';footer.addChild(apply);const cancel=action('取消',()=>modal.close(),error);GridLayout.setColumn(cancel,2);footer.addChild(cancel);await modal.closed;return applied;
}
export async function showNativeHistory(page:Page,projects:MobileProjects,app:ShaderApplication,changed:()=>void,runtime?:NativeShaderRuntime,
    studio:NativeStudio|undefined=runtime?.studio, live:()=>NativeShaderRuntime|undefined=()=>runtime){
  await projects.ready();const owner={id:app.state.project.id,session:app.state.session},content=body(),error=text('');content.addChild(error);content.addChild(text(t('保留最近 30 个保存或检查点版本；恢复后需手动保存。')));const entries=await projects.archive.history(owner.id);if(!entries.length)content.addChild(text(t('保存作品或应用语言转换后，这里会出现版本。')));const modal=overlay(page,'版本历史',content);
  for(const entry of entries){const labels={saved:'手动保存','before-conversion':'转换前检查点','before-restore':'恢复前检查点','draft-checkpoint':'草稿接续检查点'};
    const choice=action((entry.pinned?'★ ':'')+(entry.label??'')+' '+(entry.tags??[]).join(' ')+' '+new Date(entry.createdAt).toLocaleString(getLocale())+' · '+t(labels[entry.reason]),async()=>{
      const project=await projects.archive.loadVersion(owner.id,entry.id);if(!modal.page.isLoaded)return;if(app.state.session!==owner.session)throw Error(t('作品已切换，请重新打开版本历史。'));
      const preview=body(),failure=text(''),footer=new StackLayout();preview.addChild(failure);preview.addChild(text(t('恢复会还原此版本的全部代码、通道与素材。')));const pass=codeTabs(project).includes(app.state.activePass)?app.state.activePass:'image',dispose=comparison(preview,sourceOf(app.state.project,pass),sourceOf(project,pass),languageOf(app.state.project,pass),languageOf(project,pass));const detail=overlay(modal.page,'预览历史版本',preview,dispose,footer);detail.page.accessibilityIdentifier='shader-history-preview';
      const name=new TextField(),tags=new TextField(),pin=new Switch();
      name.hint='版本名称';name.text=entry.label??'';tags.hint='标签，用逗号分隔';tags.text=entry.tags?.join(',')??'';pin.checked=!!entry.pinned;
      for(const v of [name,tags,text('固定版本'),pin])preview.addChild(v);
      preview.addChild(action('更新版本信息',async()=>{
        const meta={label:name.text??'',tags:(tags.text??'').split(/[,，]/).map(s=>s.trim()).filter(Boolean),pinned:pin.checked};
        await projects.archive.labelVersion(owner.id,entry.id,meta);
        Object.assign(entry,meta);choice.text=(meta.pinned?'★ ':'')+meta.label+' '+meta.tags.join(' ')+' '+new Date(entry.createdAt).toLocaleString(getLocale());
        failure.text='已更新';
      },failure));
      if(runtime)preview.addChild(action('比较首帧 · 当前 / 历史',async()=>{
        for(const item of [app.snapshot(),project]){
          const img=new Image();img.height=160;
          img.imageSource=await runtime.isolated(item,async r=>{r.setExportSize({width:320,height:180});r.renderStill();return previewSource(r,await r.readImage())});
          preview.addChild(img);
        }
      },failure));
      const restoreScope=async(scope:'all'|'pass'|'channels'|'parameters'|'timeline'|'scene'|'material'|'input')=>{
        const revision=app.state.revision;
        if(owner.session!==app.state.session)throw Error('作品已切换');
        live()?.syncView();
        const before=app.snapshot(),previous=studio?.snapshot(),files=await projects.archive.versionFiles(owner.id,entry.id);
        if(!studio&&scope==='all'&&Object.keys(files).length)throw Error('场景尚未加载，请重新打开版本历史');
        const partial=scope==='scene'||scope==='material'||scope==='input';
        const next=scope==='all'?project:scope==='material'||scope==='input'?{...before}:restorePart(before,project,pass,scope);
        await projects.checkpoint(before,'before-restore',app.state.activePass,previous);
        if(owner.session!==app.state.session||revision!==app.state.revision||app.disposed)throw Error('作品已修改，请重新选择历史版本');
        if(studio&&(partial||scope==='all')){
          const renderer=live();
          if(files.model instanceof ArrayBuffer&&(scope==='scene'||scope==='all')){
              files.model=await (await import('./import-model')).warmModel(files.model,()=>owner.session===app.state.session&&revision===app.state.revision&&!app.disposed);
            }
          if(owner.session!==app.state.session||revision!==app.state.revision||app.disposed||renderer!==live())throw Error('作品已修改，请重新选择历史版本');
          try{
            studio.restore(files,scope);
            if(studio.model&&studio.view?.options.detail)await warmDetail(studio.model,studio.view.options.detail,()=>owner.session===app.state.session&&revision===app.state.revision);
            renderer?.applyStudio();
          }
          catch(e){studio.restore(previous!);renderer?.applyStudio();throw e}
        }
        next.updatedAt=new Date().toISOString();app.restoreSnapshot(next);
        if(!codeTabs(next).includes(app.state.activePass))app.dispatch({type:'pass.select',pass:'image'});
        if(partial)app.markModified();
        await app.saveDraft();changed();detail.close();await detail.closed;modal.close();
      };
      const scopes={pass:'当前页签',channels:'通道',parameters:'参数与预设',timeline:'时间轴',scene:'场景和相机',material:'UV',input:'交互录制'};
      for(const key of Object.keys(scopes) as (keyof typeof scopes)[]){
        if(key==='channels'&&pass==='common'||!studio&&['scene','material','input'].includes(key))continue;
        preview.addChild(action('仅恢复'+scopes[key],()=>restoreScope(key),failure));
      }
      const restore=action('恢复此版本',()=>restoreScope('all'),failure);restore.id=restore.accessibilityIdentifier='history-restore';footer.addChild(restore);
    },error);choice.id=choice.accessibilityIdentifier='history-version-'+entry.id;content.addChild(choice);
  }
  return modal;
}
