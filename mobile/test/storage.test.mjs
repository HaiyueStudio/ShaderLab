import {pathToFileURL} from 'node:url';
import {test,after} from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,readdirSync,rmSync,existsSync,copyFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {resolve,sep} from 'node:path';import {build} from 'esbuild';
const dir=mkdtempSync(resolve(tmpdir(),'shaderlab-storage-')),out=resolve(import.meta.dirname,'../artifacts/storage-tests.mjs');mkdirSync(resolve(import.meta.dirname,'../artifacts'),{recursive:true});
await build({entryPoints:[resolve(import.meta.dirname,'../src/storage.ts')],outfile:out,bundle:true,format:'esm',platform:'node',plugins:[{name:'native-files-test-port',setup(b){b.onResolve({filter:/^@nativescript\/core$/},()=>({path:'files',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({loader:'js',contents:
'import fs from "node:fs";import p from "node:path";export const isAndroid=true;export const getFileAccess=()=>({readBufferAsync:async path=>Uint8Array.from(fs.readFileSync(path)).buffer,writeBufferAsync:async(path,data)=>fs.writeFileSync(path,new Uint8Array(data))});export const path={join:p.join};export const knownFolders={documents:()=>({path:'+JSON.stringify(dir)+'})};export class File{get size(){return fs.statSync(this.path).size}constructor(path){this.path=path;this.name=p.basename(path);}static fromPath(path){return new File(path);}static exists(path){return fs.existsSync(path);}async readText(){return fs.readFileSync(this.path,"utf8");}async writeText(value){fs.writeFileSync(this.path,value);}async remove(){if(globalThis.lockedArchiveFile===this.path)throw Error("busy");fs.rmSync(this.path);}async copy(to){fs.copyFileSync(this.path,to);}}export class Folder{constructor(path){this.path=path;fs.mkdirSync(path,{recursive:true});}static fromPath(path){return new Folder(path);}getFolder(name){return new Folder(p.join(this.path,name));}getFile(name){return new File(p.join(this.path,name));}async getEntities(){return fs.readdirSync(this.path).filter(n=>fs.statSync(p.join(this.path,n)).isFile()).map(n=>new File(p.join(this.path,n)));}}'}));}}]});
const {MobileProjects}=await import(pathToFileURL(out).href),{createProject}=await import('../src/project.ts');
let failRename=false,failAt=0;
globalThis.java={io:{File:class{constructor(path){this.path=path;}renameTo(to){if(failRename||(failAt>0&&--failAt===0)){failRename=false;return false;}try{const fs=globalThis.p0Files;fs.renameSync(this.path,to.path);return true;}catch{return false;}}}}};
globalThis.p0Files=await import('node:fs');
after(()=>{if(!dir.startsWith(resolve(tmpdir())+sep))throw Error('Unexpected test directory');rmSync(dir,{recursive:true,force:true});delete globalThis.java;delete globalThis.p0Files;});
test('native atomic files separate drafts, saved works, versions and trash across store restart',async()=>{
 const store=new MobileProjects(),a=createProject('A'),b=createProject('B');a.id='x'.repeat(79)+'A';b.id='x'.repeat(79)+'B';a.preview.scale=0.75;
 await store.draft(a,'image');assert.deepEqual(await store.list(),[]);await Promise.all([store.save(a),store.save(b)]);assert.equal((await store.list()).length,2);assert.equal(await store.restoreDraft(a.id),null);
 assert.equal(JSON.parse(readFileSync(await store.export(a),'utf8')).preview.scale,0.75);
 a.name='A unsaved';await store.draft(a,'image');const restart=new MobileProjects();assert.equal((await restart.restoreDraft(a.id)).project.name,'A unsaved');assert.equal((await restart.list()).find(p=>p.id===a.id).name,'A');
 await restart.remove(a.id);assert.equal((await restart.list()).length,1);assert.equal(await restart.restoreDraft(a.id),null);await assert.rejects(restart.draft(a),/回收站/);
 await restart.archive.recover(a.id);assert.equal((await restart.restoreDraft(a.id)).project.name,'A unsaved');assert.equal((await restart.archive.history(a.id)).length,1);
});
test('native legacy files and backup/draft migrate once without destroying originals',async()=>{
 const base=resolve(dir,'legacy'),works=resolve(base,'works');mkdirSync(works,{recursive:true});const a=createProject('Legacy'),draft=structuredClone(a);draft.name='Legacy unsaved';writeFileSync(resolve(works,'a.hyshader'),'damaged');writeFileSync(resolve(works,'a.hyshader.backup'),JSON.stringify(a));writeFileSync(resolve(base,'draft.json'),JSON.stringify({project:draft,pass:'image'}));
 const store=new MobileProjects('legacy');assert.equal((await store.list())[0].name,'Legacy');assert.equal((await store.restoreDraft(a.id)).project.name,'Legacy unsaved');assert.equal(readFileSync(resolve(works,'a.hyshader'),'utf8'),'damaged');
 a.name='New archive save';await store.save(a);const restarted=new MobileProjects('legacy');assert.equal((await restarted.list())[0].name,'New archive save');
});
test('failed atomic replacement retains the complete previous draft after restarting',async()=>{
 const store=new MobileProjects('failure'),a=createProject('old');await store.draft(a);a.name='new';failRename=true;await assert.rejects(store.draft(a),/原子保存/);
 const restarted=new MobileProjects('failure');assert.equal((await restarted.restoreDraft(a.id)).project.name,'old');await restarted.draft(a);assert.equal((await new MobileProjects('failure').restoreDraft(a.id)).project.name,'new');
});
test('saved preview images survive restart and do not replace a recovery draft',async()=>{
 const store=new MobileProjects('previews'),project=createProject('Preview work'),thumbnail='data:image/png;base64,iVBORw0KGgo=';await store.save(project,thumbnail);
 const restarted=new MobileProjects('previews');assert.equal((await restarted.listWorks())[0].thumbnail,thumbnail);
 const draft=structuredClone(project);draft.name='Unsaved draft';await restarted.draft(draft,'image');assert.equal(await restarted.updateThumbnail(project,'rendered'),true);
 assert.equal((await new MobileProjects('previews').listWorks())[0].thumbnail,'rendered');assert.equal((await restarted.restoreDraft(project.id)).project.name,'Unsaved draft');assert.equal((await restarted.archive.history(project.id)).length,1);
});

test('multiple keys become visible together after restart, including legacy migration and failed index replacement',async()=>{
  const root=resolve(dir,'batch','archive');
  mkdirSync(root,{recursive:true});
  writeFileSync(resolve(root,'old.json'),'"legacy"');
  const open=()=>new MobileProjects('batch').backend;
  const batch=tx=>Promise.all([tx.set('new-key',1),tx.set('old','new'),tx.remove('removed')]);
  const read=()=>open().run(async tx=>[await tx.get('new-key'),await tx.get('old'),await tx.get('removed')]);
  failAt=2;
  await assert.rejects(open().run(batch),/原子保存/);
  assert.deepEqual(await read(),[undefined,'legacy',undefined]);
  await open().run(tx=>tx.set('removed',123));
  failAt=3;
  await assert.rejects(open().run(batch),/原子保存/);
  assert.deepEqual(await read(),[undefined,'legacy',123]);
  writeFileSync(resolve(root,'old.slot'),'"unpublished"');
  assert.deepEqual(await read(),[undefined,'legacy',123]);
  assert.equal(existsSync(resolve(root,'old.slot')),false);
  await open().run(batch);
  assert.deepEqual(await read(),[1,'new',undefined]);
  await Promise.all([open().run(tx=>tx.set('old','newer')),open().run(tx=>tx.set('removed',456))]);
  assert.deepEqual(await read(),[1,'newer',456]);
});

test('invalid native JSON is reported and preserved during unrelated writes',async()=>{
  const root=resolve(dir,'corrupt','archive');
  mkdirSync(root,{recursive:true});
  const file=resolve(root,encodeURIComponent('creation:item:broken')+'.json');
  writeFileSync(file,'{');
  const store=new MobileProjects('corrupt');
  await store.ready();
  assert.deepEqual((await store.creations.inspect()).unreadable,['broken']);
  assert.equal(readFileSync(file,'utf8'),'{');
});

test('a locked obsolete file cannot undo publication and is reclaimed after restart',async()=>{
  const old=resolve(dir,'cleanup','archive','key.slot');
  const open=()=>new MobileProjects('cleanup').backend;
  await open().run(tx=>tx.set('key','old'));
  globalThis.lockedArchiveFile=old;
  try {
    await open().run(tx=>Promise.all([tx.set('key','new'),tx.set('second',true)]));
    assert.equal(existsSync(old),true);
    assert.deepEqual(await open().run(tx=>Promise.all([tx.get('key'),tx.get('second')])),['new',true]);
  } finally {
    delete globalThis.lockedArchiveFile;
  }
  assert.equal(await open().run(tx=>tx.get('key')),'new');
  assert.equal(existsSync(old),false);
});

test('native versions and drafts keep isolated binary attachments after restart',async()=>{
 const p=createProject('Files'),a=new MobileProjects('files');await a.ready()
 const first={saved:{theta:1},model:Uint8Array.of(0,255,1).buffer}
 await a.archive.saveChecked(p,null,undefined,'a',false,first)
 const version=(await a.archive.history(p.id))[0]
 await a.archive.draft(p,'image','a',undefined,false,{saved:{theta:2},model:Uint8Array.of(2,3).buffer})
 const b=new MobileProjects('files');await b.ready()
 assert.deepEqual(await b.archive.versionFiles(p.id,version.id),first)
 assert.equal((await b.archive.versionFiles(p.id,undefined,true)).saved.theta,2)
 assert.deepEqual(Array.from(new Uint8Array((await b.archive.versionFiles(p.id,undefined,true)).model)),[2,3])
 const before=await b.archive.sceneEntry(p.id)
 const saved=await b.archive.saveChecked(p,before.base,undefined,'b',false,{...first,saved:{theta:3}})
 assert.notEqual(saved,before.base)
 await assert.rejects(a.archive.saveChecked(p,before.base),/另一个窗口/)
 await b.remove(p.id)
 const selection=(await b.archive.maintenance()).items
 assert.equal(await b.archive.cleanup(selection,'trash'),1)
 assert.deepEqual(await b.archive.versionFiles(p.id),{})
})

test('saving a recovered draft consumes exactly that attachment revision across native sessions',async()=>{
 const p=createProject('Resume'),a=new MobileProjects('resume');await a.ready();
 const base=await a.archive.saveChecked(p,null,undefined,'a',false,{saved:{theta:1}});
 const files={saved:{theta:2},model:Uint8Array.of(1,2,3).buffer};
 await a.archive.draft(p,'image','a',base,false,files);
 const b=new MobileProjects('resume');await b.ready();
 const d=await b.archive.restoreDraft(p.id);
 const entry=await b.archive.sceneEntry(p.id,undefined,true,d.identity);
 const next=await b.archive.saveChecked(d.project,entry.base,undefined,'b',false,entry.files,d.identity);
 assert.ok(!await b.archive.restoreDraft(p.id));
 await b.archive.draft(p,'image','c',next,false,{saved:{theta:3}});
 const stale=await b.archive.restoreDraft(p.id);
 await b.archive.draft(p,'image','c',next,false,{saved:{theta:4}});
 await assert.rejects(b.archive.sceneEntry(p.id,undefined,true,stale.identity),/草稿已更新/);
 await b.archive.saveChecked(p,next,undefined,'b',false,entry.files,stale.identity);
 assert.equal((await b.archive.sceneEntry(p.id,undefined,true)).files.saved.theta,4);
});
