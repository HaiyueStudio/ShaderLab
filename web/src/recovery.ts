import {restorePart} from '../../shared/dist/domain/restore.js';
import {LANGUAGE_LABELS} from './model.js';
import type {GalleryStore} from './storage.js';
import type {ShaderApplication,LanguageConversion} from '../../shared/dist/application/application.js';
import {codeTabs,PASS_LABELS,type CodeId,type ShaderProject} from './model.js';
import {sourceOf,languageOf} from './sourceLanguage.js';
import {sourceDiff} from '../../shared/dist/domain/source-diff.js';
import {WgslPreview} from './codeEditor.js';
import {localizeText as L,t} from '../../shared/dist/views/i18n.js';
import type {ShaderRuntime} from './runtime.js';
interface Ports {runtime?:()=>ShaderRuntime|undefined;comparison?:()=>Promise<typeof import('./historyComparison.js')>;store:GalleryStore;app:ShaderApplication;flush():void;open(project:ShaderProject,pass:CodeId,base:string|null):Promise<void>;openSaved(project:ShaderProject,base:string|null):Promise<void>;refresh():Promise<void>;changed():void}
export function button(text:string,run:()=>unknown){const b=document.createElement('button');b.type='button';b.textContent=t(text);b.onclick=()=>{if(b.disabled)return;b.disabled=true;void Promise.resolve().then(run).catch(error=>{const message=String(error instanceof Error?error.message:error),target=b.closest('dialog')?.querySelector<HTMLElement>('.recovery-error');if(target)target.textContent=message;else window.dispatchEvent(new CustomEvent('shaderlab-recovery-error',{detail:message}));}).finally(()=>{b.disabled=false;});};return b;}
export function dialog(title:string){
  const root=document.createElement('dialog');root.className='recovery-dialog';root.setAttribute('aria-label',t(title));const header=document.createElement('header'),name=document.createElement('h2');name.textContent=t(title);const close=button('关闭',()=>root.close());header.append(name,close);
  const body=document.createElement('div');body.className='recovery-body';const error=document.createElement('p');error.className='recovery-error';error.setAttribute('role','alert');root.append(header,body,error);document.body.append(root);root.addEventListener('click',event=>{if(event.target===root){const r=root.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)root.close();}});root.addEventListener('close',()=>root.remove(),{once:true});root.showModal();return{root,body,error};
}
function comparison(host:HTMLElement,before:string,after:string,from:ReturnType<typeof languageOf>,to:ReturnType<typeof languageOf>){
  const diff=sourceDiff(before,after),summary=document.createElement('p');summary.textContent=`${from.toUpperCase()} → ${to.toUpperCase()} · +${diff.added} / −${diff.removed}`;host.append(summary);
  const panes=document.createElement('div');panes.className='source-comparison';host.append(panes);const views:WgslPreview[]=[];
  for(const[title,source,language]of [[t('当前代码'),before,from],[t('预览代码'),after,to]] as const){const pane=document.createElement('section'),heading=document.createElement('h3'),code=document.createElement('div');heading.textContent=title+' · '+LANGUAGE_LABELS[language];pane.append(heading,code);panes.append(pane);const view=new WgslPreview(code,heading.textContent,language);view.show(source);views.push(view);}
  const details=document.createElement('details'),label=document.createElement('summary'),pre=document.createElement('pre');label.textContent=t('查看逐行差异');for(const line of diff.lines.slice(0,2000)){const row=document.createElement('div');row.className='diff-'+line.kind;row.textContent=(line.kind==='added'?'+ ':line.kind==='removed'?'− ':'  ')+line.text;pre.append(row);}details.append(label,pre);host.append(details);return()=>views.forEach(view=>view.destroy());
}
export function createRecoveryUI(ports:Ports){
  const {store,app}=ports;
  let opening=false;
  function recoveryList(title:string, id:string, unreadable:string[], empty:string) {
    const view = dialog(title);
    view.root.id = id;
    if (unreadable.length) view.error.textContent = t('有 {count} 个作品暂时无法读取，原始数据已保留。', {count:unreadable.length});
    if (empty) view.body.textContent = t(empty);
    return view;
  }
  async function drafts() {
    await store.ready();
    const {items, unreadable} = await store.archive.listDrafts();
    const view = recoveryList('恢复草稿', 'drafts-dialog', unreadable, items.length ? '' : '暂无可恢复草稿');
    for (const item of items) {
      const row = document.createElement('article'), text = document.createElement('p');
      row.className = 'recovery-entry';
      text.textContent = item.name+' · '+new Date(item.modifiedAt).toLocaleString()+' · '+PASS_LABELS[item.pass];
      row.append(text, button('恢复到编辑器', async () => {
        ports.flush();
        if (app.state.revision !== app.state.savedRevision) await app.saveDraft();
        const draft = await store.archive.restoreDraft(item.id);
        if (!draft) throw Error(t('草稿不存在。'));
        view.root.close();
        await ports.open(draft.project, draft.pass, draft.base);
      }));
      view.body.append(row);
    }
  }
  async function trash() {
    await store.ready();
    const {items, unreadable} = await store.archive.listTrash();
    const view = recoveryList('回收站', 'trash-dialog', unreadable, items.length ? '' : '回收站为空');
    for (const item of items) {
      const row = document.createElement('article'), text = document.createElement('p');
      row.className = 'recovery-entry';
      text.textContent = item.name+' · '+new Date(item.deletedAt).toLocaleString();
      row.append(text, button('恢复作品', async () => {
        await store.archive.recover(item.id);
        row.remove();
        await ports.refresh();
      }));
      view.body.append(row);
    }
  }
  function compareProject(preview:HTMLElement,current:Readonly<ShaderProject>,project:ShaderProject,conflict=false){
    let destroy=()=>{},first:CodeId|undefined;
      const list=document.createElement('select'),host=document.createElement('div'),details=document.createElement('p');
      list.ariaLabel=L('比较页签','Compare pass');
      for(const id of new Set([...codeTabs(current),...codeTabs(project)])){
        const changed=sourceOf(current,id)!==sourceOf(project,id)||languageOf(current,id)!==languageOf(project,id);
        if(changed)first??=id;
        list.add(new Option((changed?'● ':'')+PASS_LABELS[id],id));
      }
      const diff:string[]=[];
      for(const key of ['parameters','parameterPresets','assets','preview','library','name','description'] as const)if(JSON.stringify(current[key])!==JSON.stringify(project[key]))diff.push(key);
      for(const pass of [...current.passes,current.sound]){
        const before=[...project.passes,project.sound].find(v=>v.id===pass.id)!;
        if(pass.enabled!==before.enabled||JSON.stringify(pass.channels)!==JSON.stringify(before.channels))diff.push(PASS_LABELS[pass.id]+' · '+L('通道 / 启用','Channels / enabled'));
      }
      details.textContent=(conflict?L('左侧为当前编辑，右侧为最新保存。关闭会保留编辑。','Current edits on the left, latest save on the right. Close to keep editing. '):L('整版恢复会覆盖工程，也可单独恢复。● 标记代码变更。','Restore replaces the whole project. ● marks changed code. '))+diff.join(', ');
      preview.append(details,list,host);
      list.value=conflict&&first?first:app.state.activePass;
      const render=()=>{destroy();host.replaceChildren();const pass=list.value as CodeId;destroy=comparison(host,sourceOf(current,pass),sourceOf(project,pass),languageOf(current,pass),languageOf(project,pass));};
      list.onchange=render;render();
    return {list,dispose:()=>destroy()};
  }
  async function history(){ports.flush();const owner={id:app.state.project.id,session:app.state.session};await store.ready();const view=dialog('版本历史');view.root.id='history-dialog';const note=document.createElement('p');note.textContent=t('保留置顶版本和最近 30 个普通版本。恢复后需手动保存。');view.body.append(note);const entries=await store.archive.history(owner.id),list=document.createElement('div'),preview=document.createElement('div');view.body.append(list,preview);if(!entries.length)list.textContent=t('保存作品或应用语言转换后，这里会出现版本。');let destroy=()=>{};view.root.addEventListener('close',()=>destroy(),{once:true});
    let selection=0;
    if(entries.length>=2&&ports.comparison){
      const {historyComparison}=await ports.comparison();
      if(!view.root.open)return;
      view.body.append(historyComparison(entries,id=>store.archive.loadVersion(owner.id,id),view.root,id=>store.archive.versionFiles(owner.id,id)));
    }
    for(const entry of entries){const labels={saved:'手动保存','before-conversion':'转换前检查点','before-restore':'恢复前检查点','draft-checkpoint':'草稿接续检查点'};const choice=button((entry.pinned?'★ ':'')+(entry.label??'')+' '+(entry.tags??[]).map(x=>'#'+x).join(' ')+' '+new Date(entry.createdAt).toLocaleString()+' · '+t(labels[entry.reason]),async()=>{
      const selected=++selection,project=await store.archive.loadVersion(owner.id,entry.id);
      const files=await store.archive.versionFiles(owner.id,entry.id);
      const scene=files.saved?{saved:files.saved,model:files.model,sky:files.sky} as ReturnType<ShaderRuntime['sceneSnapshot']>:undefined;
      const track=files.track as ShaderRuntime['input']['track']|undefined;
      const applyFiles=async(mode:string)=>{
        const r=ports.runtime?.();
        if(!r||r.projectId!==owner.id)return;
        if(scene&&mode!=='input'){
          const state=r.sceneSnapshot();
          if(mode==='material'){
            const {maps,uv,output,checker}=scene.saved;
            Object.assign(state.saved,{maps,uv,output,checker});
          }
          r.copyScene(mode==='material'?state:scene);r.sceneEdited();
        }
        if(track&&(mode==='input'||mode==='all')){
          r.input.recording=r.input.replay=false;
          r.input.track=structuredClone(track);r.input.reset();r.invalidateInput();await r.saveInput();
        }
      };
      if(!view.root.isConnected||selected!==selection)return;destroy();preview.replaceChildren();const current=app.state.project;
      const {list,dispose}=compareProject(preview,current,project);
      destroy=dispose;
      const name=document.createElement('input'),tags=document.createElement('input'),pin=document.createElement('input'),label=document.createElement('label')
      name.value=entry.label??'';name.placeholder='版本名';tags.value=(entry.tags??[]).join(',');tags.placeholder='版本标签，用逗号分隔';pin.type='checkbox';pin.checked=!!entry.pinned
      label.append(pin,'置顶')
      preview.append(name,tags,label,button('保存版本信息',async()=>{
        await store.archive.labelVersion(owner.id,entry.id,{label:name.value,tags:tags.value.split(/[,，]/).map(v=>v.trim()).filter(Boolean),pinned:pin.checked})
        if(view.root.open){view.root.close();await history()}
      }),button('从此版本创建分支',async()=>{
        const copy={...project,id:crypto.randomUUID(),name:(project.name+' · '+(entry.label||'分支')).slice(0,60),updatedAt:new Date().toISOString()}
        await store.copyWork(owner.id,copy,undefined,scene,track);await ports.refresh();view.root.close()
      }))
      for(const [mode,title] of [['scene','仅恢复场景'],['material','仅恢复材质'],['input','仅恢复输入录制']] as const){
        if(mode==='input'?!track:!scene)continue;
        preview.append(button(title,async()=>{
          ports.flush();
          const revision=app.state.revision;
          if(owner.session!==app.state.session)throw Error('Project changed');
          await store.checkpoint(app.snapshot(),'before-restore',app.state.activePass);
          if(owner.session!==app.state.session||revision!==app.state.revision||selected!==selection)throw Error('Project changed');
          await applyFiles(mode);await app.saveDraft();ports.changed();view.root.close();
        }));
      }
      for(const [scope,title] of [['timeline','仅恢复时间轴与标记'],['pass',L('仅恢复此页','Restore pass')],['parameters',L('仅恢复参数与预设','Restore parameters')],['channels',L('仅恢复此页通道','Restore channels')]] as const){
        preview.append(button(title,async()=>{
          ports.flush();
          if(owner.session!==app.state.session||selected!==selection)throw Error('Project changed');
          const id=list.value as CodeId;
          if(id==='common'&&scope==='channels')throw Error('Common 没有纹理通道');
          const revision=app.state.revision, before=app.snapshot(),next=restorePart(before,project,id,scope);
          await store.checkpoint(before,'before-restore',app.state.activePass);
          if(owner.session!==app.state.session||revision!==app.state.revision||selected!==selection)throw Error('Project changed');
          app.restoreSnapshot(next); await app.saveDraft(); ports.changed(); view.root.close();
        }));
      }
      preview.append(button('恢复此版本',async()=>{if(owner.session!==app.state.session)throw Error(t('作品已切换，请重新打开版本历史。'));ports.flush();const revision=app.state.revision;await store.checkpoint(app.snapshot(),'before-restore',app.state.activePass);if(owner.session!==app.state.session||revision!==app.state.revision)throw Error(t('作品已修改，请重新选择历史版本。'));project.updatedAt=new Date().toISOString();app.restoreSnapshot(project);await applyFiles('all');if(!codeTabs(project).includes(app.state.activePass))app.dispatch({type:'pass.select',pass:'image'});await app.saveDraft();ports.changed();view.root.close();}));
    });choice.dataset.version=entry.id;list.append(choice);}
  }
  async function review(plan:LanguageConversion):Promise<boolean>{
    const view=dialog('预览语言转换');view.root.id='conversion-dialog';const destroy=comparison(view.body,plan.before,plan.after,plan.from,plan.to);const note=document.createElement('p');note.textContent=t('应用前自动创建检查点，可使用撤销恢复原代码与语言。');view.body.append(note);
    return new Promise(resolve=>{let accepted=false;const apply=button('应用转换',async()=>{apply.disabled=true;try{accepted=await app.applyLanguageConversion(plan);if(accepted){ports.changed();view.root.close();}else view.error.textContent=t('转换预览已失效，请重新转换。');}finally{apply.disabled=false;}});apply.id='conversion-apply';view.body.append(apply,button('取消',()=>view.root.close()));view.root.addEventListener('close',()=>{destroy();if(!accepted)app.cancelLanguageConversion(plan);resolve(accepted);},{once:true});});
  }
  async function openWork(id:string){if(opening)return;opening=true;try{
    const openSaved=async()=>{const saved=await store.loadWork(id);if(!saved)throw Error(t('作品不存在。'));await ports.openSaved(saved.project,saved.base);};
    const draft=await store.archive.restoreDraft(id);
    if(!draft){await openSaved();return;}
    const view=dialog('此作品有未保存草稿');view.body.textContent=t('恢复草稿不会覆盖已保存版本。');
    view.body.append(button('恢复草稿',async()=>{view.root.close();await ports.open(draft.project,draft.pass,draft.base);}),button('打开已保存版本',async()=>{view.root.close();await openSaved();}));
  }finally{opening=false;}}
  function conflict(current:ShaderProject,latest:ShaderProject,signal:import('../../shared/dist/ports/services.js').ShaderCancelSignal) {
    const view=dialog(L('作品已在其他窗口更新','Project changed in another window'));
    view.root.id='save-conflict';
    const {dispose}=compareProject(view.body,current,latest,true);
    const copy=button(L('另存副本','Save a copy'),()=>view.root.close('copy'));
    copy.id='conflict-copy';
    const overwrite=button(L('覆盖已保存版本','Overwrite saved version'),()=>view.root.close('overwrite'));
    overwrite.id='conflict-overwrite';
    view.body.append(copy,overwrite);
    return new Promise<string>(resolve=>{
      const cancel=()=>view.root.close();
      const unsubscribe=signal.onAbort(cancel);
      view.root.addEventListener('close',()=>{
        unsubscribe();
        dispose();
        resolve(view.root.returnValue);
      },{once:true});
      if(signal.aborted)cancel();
    });
  }
  return {drafts,trash,history,review,openWork,conflict};
}
