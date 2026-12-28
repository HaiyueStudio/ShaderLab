import test from 'node:test';import assert from 'node:assert/strict';
import {ProjectArchive} from '../../shared/dist/application/project-archive.js';
import {createProject} from '../../shared/dist/domain/model.js';
function fixture(limit=30){let id=0,time=0;const environment={ids:{next:()=>String(++id)},clock:{nowISO:()=>new Date(1792742400000+(++time)*1000).toISOString()}},values=new Map();let pending=Promise.resolve(),fail=false;
 const backend={run(operation){const task=pending.then(async()=>{const copy=structuredClone(values),tx={get:async key=>copy.get(key),set:async(key,value)=>copy.set(key,structuredClone(value)),remove:async key=>copy.delete(key),keys:async()=>[...copy.keys()]};const result=await operation(tx);if(fail){fail=false;throw Error('quota');}values.clear();for(const[k,v]of copy)values.set(k,v);return result;});pending=task.catch(()=>{});return task;}};
 return{archive:new ProjectArchive(backend,environment,limit),project:()=>createProject('work',environment),values,fail(){fail=true;}};
}
test('preview updates preserve drafts/history and reject stale or deleted work',async()=>{
 const f=fixture(),project=f.project();await f.archive.save(project,'first');const history=await f.archive.history(project.id);
 const unsaved=structuredClone(project);unsaved.name='Unsaved';await f.archive.draft(unsaved);
 assert.equal(await f.archive.updateThumbnail(project,'rendered'),true);assert.equal((await f.archive.list())[0].thumbnail,'rendered');assert.equal((await f.archive.restoreDraft(project.id)).project.name,'Unsaved');assert.deepEqual(await f.archive.history(project.id),history);
 const newer=structuredClone(project);newer.name='Renamed';await f.archive.save(newer);assert.equal((await f.archive.list())[0].thumbnail,'rendered','metadata saves retain the preview');
 assert.equal(await f.archive.updateThumbnail(project,'stale'),false);await f.archive.remove(project.id);assert.equal(await f.archive.updateThumbnail(newer,'deleted'),false);
});
test('independent recovery drafts do not create or overwrite saved works',async()=>{const f=fixture(),a=f.project(),b=f.project();await f.archive.save(a);a.passes[4].code+='\n// unsaved A';await f.archive.draft(a,'image');await f.archive.draft(b,'image');assert.equal((await f.archive.list()).length,1);assert.equal((await f.archive.drafts()).length,2);assert.match((await f.archive.restoreDraft(a.id)).project.passes[4].code,/unsaved A/);assert.doesNotMatch((await f.archive.list())[0].project.passes[4].code,/unsaved A/);await f.archive.save(a);assert.deepEqual((await f.archive.drafts()).map(d=>d.id),[b.id]);});
test('saved versions and conversion checkpoints retain language, graph and original materials',async()=>{const f=fixture(),p=f.project();await f.archive.save(p);const original=structuredClone(p);p.editorLanguages={image:'glsl'};p.passes[4].glsl='void mainImage(out vec4 c,in vec2 p){c=vec4(.2);}';await f.archive.checkpoint(p,'before-conversion','image');const history=await f.archive.history(p.id);assert.equal(history[0].reason,'before-conversion');assert.deepEqual(await f.archive.loadVersion(p.id,history[1].id),original);const restored=await f.archive.loadVersion(p.id,history[0].id);assert.equal(restored.editorLanguages.image,'glsl');assert.equal(restored.passes[4].glsl,p.passes[4].glsl);});
test('revisions reuse immutable asset blobs; pruning bounds history and only releases unused blobs',async()=>{const f=fixture(3),p=f.project();p.assets=[{id:'asset',name:'image',dataUrl:'data:image/png;base64,iVBORw0KGgo='}];for(let i=0;i<8;i++){p.name='v'+i;await f.archive.save(p);}assert.equal((await f.archive.history(p.id)).length,3);assert.equal([...f.values.keys()].filter(k=>k.startsWith('blob:')).length,1);const version=(await f.archive.history(p.id)).at(-1);assert.equal((await f.archive.loadVersion(p.id,version.id)).assets[0].dataUrl,p.assets[0].dataUrl);});
test('trash preserves works, drafts and history and rejects late autosaves',async()=>{const f=fixture(),p=f.project();await f.archive.save(p);p.name='draft';await f.archive.draft(p);const history=await f.archive.history(p.id);await f.archive.remove(p.id);assert.deepEqual(await f.archive.list(),[]);assert.deepEqual(await f.archive.drafts(),[]);await assert.rejects(f.archive.draft(p),/回收站/);assert.equal((await f.archive.trash())[0].id,p.id);await f.archive.recover(p.id);assert.equal((await f.archive.list()).length,1);assert.equal((await f.archive.restoreDraft(p.id)).project.name,'draft');assert.deepEqual(await f.archive.history(p.id),history);});
test('failed commits retain the last complete draft and saved work',async()=>{const f=fixture(),p=f.project();await f.archive.save(p);p.name='old draft';await f.archive.draft(p);p.name='new draft';f.fail();await assert.rejects(f.archive.draft(p),/quota/);assert.equal((await f.archive.restoreDraft(p.id)).project.name,'old draft');assert.equal((await f.archive.list())[0].project.name,'work');});
test('older or different editor sessions retain both recoverable drafts',async()=>{
 const f=fixture(),p=f.project();await f.archive.save(p);
 p.name='first session';p.updatedAt='2026-10-23T10:00:00.000Z';await f.archive.draft(p,'image','A');
 p.name='newer session';p.updatedAt='2026-10-23T11:00:00.000Z';await f.archive.draft(p,'image','B');
 let history=await f.archive.history(p.id);assert.equal((await f.archive.loadVersion(p.id,history[0].id)).name,'first session');
 p.name='late older session';p.updatedAt='2026-10-23T10:30:00.000Z';await f.archive.draft(p,'image','A');
 assert.equal((await f.archive.restoreDraft(p.id)).project.name,'newer session');history=await f.archive.history(p.id);
 assert.equal((await f.archive.loadVersion(p.id,history[0].id)).name,'late older session');
});
test('asset revisions restore original bytes and reserved ids remain ordinary data',async()=>{
 const f=fixture(),p=f.project();p.assets=[{id:'__proto__',name:'first',dataUrl:'data:image/png;base64,iVBORw0KGgo='}];await f.archive.save(p);
 const first=(await f.archive.history(p.id))[0];p.assets[0].dataUrl='data:image/png;base64,AQID';p.assets[0].name='second';await f.archive.save(p);
 assert.equal((await f.archive.loadVersion(p.id,first.id)).assets[0].name,'first');assert.equal((await f.archive.list())[0].project.assets[0].name,'second');
});
test('undoing to a clean state cannot discard another window recovery draft',async()=>{const f=fixture(),p=f.project();await f.archive.save(p);const original=structuredClone(p);p.name='other window';await f.archive.draft(p,'image','B');await f.archive.discardDraft(p.id,'A');assert.equal((await f.archive.restoreDraft(p.id)).project.name,'other window');await f.archive.draft(original,'image','A');assert.equal((await f.archive.restoreDraft(p.id)).project.name,'other window');});

test('gallery summaries survive a missing blob and a broken record',async()=>{
 const f=fixture(),broken=f.project(),healthy=f.project();
 broken.assets=[{id:'image',name:'missing',dataUrl:'data:image/png;base64,iVBORw0KGgo='}];
 await f.archive.save(broken);await f.archive.save(healthy,'preview');
 f.values.delete([...f.values.keys()].find(key=>key.startsWith('blob:')));
 f.values.set('record:corrupt',{format:0});
 const {works,unreadable}=await f.archive.listSummaries();
 assert.deepEqual(works.map(work=>work.project.id).sort(),[broken.id,healthy.id].sort());
 assert.deepEqual(unreadable,['corrupt']);
 await assert.rejects(f.archive.loadWork(broken.id),/素材缺失/);
 assert.equal((await f.archive.loadWork(healthy.id)).thumbnail,'preview');
});

test('discard reclaims draft-only media and preserves blobs used by saved versions',async()=>{
 const f=fixture(),saved=f.project();
 saved.assets=[{id:'image',name:'saved',dataUrl:'data:image/png;base64,iVBORw0KGgo='}];
 await f.archive.save(saved);
 const edited=structuredClone(saved);
 edited.assets[0].name='draft-only';
 await f.archive.draft(edited,'image','owner');
 assert.equal([...f.values.keys()].filter(key=>key.startsWith('blob:')).length,2);
 await f.archive.discardDraft(saved.id,'owner');
 assert.equal(await f.archive.restoreDraft(saved.id),null);
 assert.deepEqual((await f.archive.loadWork(saved.id)).project.assets,saved.assets);
 assert.equal([...f.values.keys()].filter(key=>key.startsWith('blob:')).length,1);
});

test('damaged records are isolated from healthy drafts and trash without destructive repair', async () => {
  const f=fixture(), draft=f.project(), removed=f.project();
  await f.archive.draft(draft);
  await f.archive.save(removed);
  await f.archive.remove(removed.id);
  f.values.set('record:bad',{format:0});
  const broken=structuredClone(f.values.get('record:'+draft.id));
  broken.id='malformed';broken.draft.snapshot.project.id='malformed';broken.draft.at=null;
  f.values.set('record:malformed',broken);
  const drafts=await f.archive.listDrafts(),trash=await f.archive.listTrash();
  assert.deepEqual(drafts.items.map(item=>item.id),[draft.id]);
  assert.deepEqual(drafts.unreadable,['bad','malformed']);
  assert.deepEqual(trash.items.map(item=>item.id),[removed.id]);
  assert.deepEqual(trash.unreadable,['bad']);
  assert.equal((await f.archive.restoreDraft()).project.id,draft.id);
  await f.archive.recover(removed.id);
  assert.equal((await f.archive.loadWork(removed.id)).project.id,removed.id);
  assert.deepEqual(f.values.get('record:bad'),{format:0});
  assert.deepEqual(f.values.get('record:malformed'),broken);
  f.fail();
  await assert.rejects(f.archive.listDrafts(),/quota/);
});

test('favorite updates merge with saved and draft metadata, leaving history unchanged', async () => {
  const f=fixture(), p=f.project();
  await f.archive.save(p,'poster');
  const history=await f.archive.history(p.id);
  const draft={...p,name:'unsaved',library:{tags:['draft'],folder:'edits',favorite:false}};
  await f.archive.draft(draft);
  await f.archive.setFavorite(p.id,true);
  const work=await f.archive.loadWork(p.id);
  assert.equal(work.project.name,p.name);
  assert.equal(work.project.library.favorite,true);
  assert.equal(work.thumbnail,'poster');
  assert.deepEqual((await f.archive.restoreDraft(p.id)).project.library,{...draft.library,favorite:true});
  assert.deepEqual(await f.archive.history(p.id),history);
  assert.equal((await f.archive.loadVersion(p.id,history[0].id)).library,undefined);
  await f.archive.setFavorite(p.id,false);
  assert.equal((await f.archive.loadWork(p.id)).project.library.favorite,false);
  await f.archive.remove(p.id);
  await assert.rejects(f.archive.setFavorite(p.id,true));
});

test('organizing a gallery item merges changes without overwriting newer metadata or consuming a draft', async () => {
  const f=fixture(), p=f.project();
  await f.archive.save(p,'poster');
  const history=await f.archive.history(p.id);
  p.passes.find(pass=>pass.id==='buffer-a').enabled=true;
  await f.archive.draft({...p,name:'work in progress',library:{folder:'',favorite:false,tags:['draft']}},'buffer-a','owner');
  await f.archive.setFavorite(p.id,true);
  await f.archive.organize(p.id,p.library,{folder:'examples',tags:[],favorite:false});
  const saved=await f.archive.loadWork(p.id);
  assert.equal(saved.project.updatedAt,p.updatedAt);
  assert.equal(saved.thumbnail,'poster');
  assert.deepEqual(saved.project.library,{folder:'examples',favorite:true,tags:[]});
  await f.archive.discardDraft(p.id,'other');
  const draft=await f.archive.restoreDraft(p.id);
  assert.equal(draft.pass,'buffer-a');
  assert.equal(draft.project.name,'work in progress');
  assert.deepEqual(draft.project.library,{folder:'examples',favorite:true,tags:['draft']});
  assert.deepEqual(await f.archive.history(p.id),history);
  assert.equal((await f.archive.loadVersion(p.id,history[0].id)).library,undefined);
  assert.throws(()=>f.archive.organize(p.id,p.library,{folder:'',tags:[''],favorite:false}));
});

test('save tokens reject stale windows and drafts even with equal timestamps and intervening metadata edits',async()=>{
  const {archive,project}=fixture(), p=project();
  const base=await archive.saveChecked(p,null);
  await archive.draft({...p,name:'before second save'},'image','first',base);
  const next=await archive.saveChecked({...p,name:'second'},base,undefined,'second');
  assert.notEqual(next,base);
  const recovered=await archive.restoreDraft(p.id);
  assert.equal(recovered.base,base);
  await assert.rejects(archive.saveChecked(recovered.project,recovered.base),/另一个窗口/);
  assert.equal((await archive.loadWork(p.id)).project.name,'second');
  assert.equal((await archive.history(p.id)).length,2);
  await archive.setFavorite(p.id,true);
  await assert.rejects(archive.saveChecked(p,next),/另一个窗口/);
  const latest=await archive.loadWork(p.id);
  await archive.saveChecked({...latest.project,name:'resolved'},latest.base);
  assert.equal((await archive.loadWork(p.id)).project.name,'resolved');
});

test('cleanup uses the confirmed version IDs and trash entries and protects later changes and active drafts',async()=>{
  const {archive,project}=fixture(),a=project(),b=project(),c=project();
  await archive.save(a);
  await archive.save(b);
  await archive.save(c);
  await archive.draft({...a,name:'draft A'});
  await archive.remove(b.id);await archive.remove(c.id);
  const selection=(await archive.maintenance()).items;
  const files=[];
  assert.deepEqual(await archive.backup((group,p)=>files.push([group,p.name]),true),[]);
  assert.ok(files.some(([group,name])=>group==='drafts'&&name==='draft A'));
  assert.equal(files.filter(([group])=>group==='trash/projects').length,2);
  assert.equal(files.filter(([group])=>group==='history').length,1);
  await archive.recover(b.id);
  await archive.checkpoint({...a,name:'new checkpoint'},'before-restore');
  assert.equal(await archive.cleanup(selection,'history'),1);
  assert.equal(await archive.cleanup(selection,'trash'),1);
  assert.equal((await archive.loadWork(a.id)).project.id,a.id);
  assert.equal((await archive.restoreDraft(a.id)).project.name,'draft A');
  assert.equal((await archive.history(a.id))[0].name,'new checkpoint');
  assert.ok(await archive.loadWork(b.id));
  assert.equal((await archive.trash()).length,0);
  assert.equal((await archive.maintenance()).items.length,2);
});

test('malformed snapshot metadata cannot abort backup of another project',async()=>{
 const {archive,values,project}=fixture(),bad=project(),good=project()
 await archive.save(bad);await archive.save(good)
 const broken=values.get('record:'+bad.id)
 delete broken.saved.assets
 broken.versions.push(null)
 const files=[]
 const skipped=await archive.backup((group,p)=>files.push([group,p.id]),true)
 assert.ok(skipped.includes('projects/'+bad.id))
 assert.ok(files.some(([group,id])=>group==='projects'&&id===good.id))
})

test('pinned versions survive pruning, cleanup and backup metadata serialization',async()=>{
 const f=fixture(2),p=f.project()
 await f.archive.save(p)
 const first=(await f.archive.history(p.id))[0]
 await f.archive.labelVersion(p.id,first.id,{label:'anchor',pinned:true,tags:['gold']})
 for(let i=0;i<4;i++){p.name='work'+i;await f.archive.save(p)}
 const items=await f.archive.history(p.id)
 assert.equal(items.length,3)
 const meta=[]
 await f.archive.backup((g,p,m)=>{if(m)meta.push(m)},true)
 assert.equal(meta[0].label,'anchor')
 await f.archive.cleanup([{id:p.id,history:items.map(v=>v.id)}],'history')
 assert.deepEqual((await f.archive.history(p.id)).map(v=>v.label),['anchor'])
})

test('metadata-only native drafts reuse saved and draft-only binary attachments without IO',async()=>{
 let ids=0;const counters={reads:0,writes:0},values=new Map();
 const env={ids:{next:()=>String(++ids)},clock:{nowISO:()=>new Date().toISOString()}};
 const archive=new ProjectArchive({run:op=>op({
  get:async k=>{if(k.startsWith('binary:'))counters.reads++;return structuredClone(values.get(k));},
  set:async(k,v)=>{if(k.startsWith('binary:'))counters.writes++;values.set(k,structuredClone(v));},
  keys:async()=>Array.from(values.keys()),remove:async k=>values.delete(k)
 })},env,30,true);
 const p=createProject('Cache',env),track=new ArrayBuffer(144),model=new ArrayBuffer(4096);
 const base=await archive.saveChecked(p,null,undefined,'a',false,{saved:{theta:1},track});
 await archive.draft(p,'image','a',base,false,{saved:{theta:2},track,model});
 for(let i=0;i<5;i++){
   p.name='title'+i;
   await archive.draft(p,'image','a',base,false,{saved:{theta:2},track,model});
 }
 assert.deepEqual(counters,{reads:0,writes:2});
 await archive.saveChecked(p,base,undefined,'a',false,{saved:{theta:3},track,model},null);
 assert.ok(!await archive.restoreDraft(p.id));
});
