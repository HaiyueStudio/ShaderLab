import { crc32 } from 'node:zlib';
import { parseProject } from '../../shared/dist/domain/model.js';
import { parseCreationBundle } from '../../shared/dist/domain/creationLibrary.js';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runEditorBrowserScenario } from '../../scripts/editor-e2e/browserDriver.mjs';

const root = resolve(import.meta.dirname, '../..');
const out = resolve(root, 'web/artifacts/continuity', String(Date.now()));
mkdirSync(out, { recursive: true });
await runEditorBrowserScenario({
  root,
  route: 'web/app-dist/index.html#tutorial/circle',
  downloadDirectory: out,
  readinessExpression: '!!document.querySelector("#lesson-slider")',
  failureScreenshotPath: resolve(out, 'failure.png'),
  timeoutMs: 20000,
  scenario: async ({ evaluate, waitFor, cdp, nextPaint, assertNoBrowserErrors }) => {
    const click = (id) => evaluate('document.getElementById(' + JSON.stringify(id) + ').click()');
    const until = (query, name) => waitFor(() => evaluate(query), name);
    await click('lesson-target');
    const bookAction = (name) =>
      evaluate(
        `[...document.querySelectorAll('.lesson-notebook button')].find(b=>b.textContent.includes(${JSON.stringify(name)})).click()`,
      );
    await bookAction('检查当前代码');
    await until(
      "(()=>{const text=document.querySelector('.lesson-notebook [role=status]').textContent;return text.includes('已匹配')&&text.includes('MAE')})()",
      'chapter objective',
    );
    await bookAction('保存实验快照');
    await bookAction('收藏本章');
    await evaluate(
      "(()=>{const note=document.querySelector('.lesson-notebook textarea');note.value='circle note';note.dispatchEvent(new Event('input'))})()",
    );
    await evaluate('document.querySelector(".lesson-key").click()');
    await cdp.call('Input.insertText', { text: 'let edited = ;' });
    await nextPaint();
    await click('lesson-edit');
    const go = async (id) => {
      await evaluate('document.querySelector(\'#tutorial-outline a[href="#tutorial/' + id + '"]\').click()');
      await until('location.hash==="#tutorial/' + id + '"', 'chapter ' + id);
    };
    await go('color');
    await go('circle');
    await until(
      'document.querySelector("#lesson-editor")?.textContent.includes("let edited = ;")',
      'restored unsaved source',
    );
    assert.equal(await evaluate('document.querySelector("#lesson-slider").value'), '0.7');
    assert.equal(await evaluate("document.querySelector('.lesson-notebook textarea').value"), 'circle note');
    await until("document.querySelector('.lesson-notebook').textContent.includes('恢复 ·')", 'snapshot kept');
    await until("document.querySelector('.lesson-notebook').textContent.includes('取消收藏')", 'star kept');
    assert.equal(await evaluate('document.querySelector("#lesson-editing").hidden'), true);
    const initial = await evaluate('performance.timeOrigin');
    await cdp.call('Page.addScriptToEvaluateOnNewDocument', {
      source: `
      const configure=GPUCanvasContext.prototype.configure;
      GPUCanvasContext.prototype.configure=function(config){
        if(this.canvas.id==='shader-canvas')window.testDevice=config.device;
        return configure.call(this,config);
      };
    `,
    });
    await cdp.call('Page.reload', { ignoreCache: true });
    await until(
      'performance.timeOrigin!==' +
        initial +
        ' && document.querySelector("#lesson-editor")?.textContent.includes("let edited = ;")',
      'lesson reload',
    );
    await click('lesson-reset');
    await go('color');
    await go('circle');
    assert.equal(await evaluate('document.querySelector("#lesson-slider").value'), '0.5');
    assert.equal(await evaluate('document.querySelector("#lesson-slider").disabled'), false);
    console.log('Chapter recovery and reset OK');
    await evaluate('shaderEditor.create()');
    await until('!!window.testDevice && shaderEditor.getStatus()?.ready', 'WebGPU preview');
    assert.equal(await evaluate('shaderEditor.save()'), true);
    const original = await evaluate('shaderEditor.getProject()');
    const code = 'fn mainImage(p:vec2f)->vec4f {return vec4f(0.1,0.5,0.7,1.0);}';
    const api = (op, params) =>
      evaluate(`(async()=>{
      const d=haiyueEditor.listDocuments().documents[0];
      const r=await haiyueEditor.execute({apiVersion:'1',requestId:crypto.randomUUID(),documentId:d.identity.id,expectedRevision:d.revision,operation:${JSON.stringify(op)},params:${JSON.stringify(params)}});
      if(r.status!=='completed')throw Error(JSON.stringify(r));
      return true;
    })()`);
    await api('shader.playback.set', { playing: false });
    await api('shader.source.set', { pass: 'image', language: 'wgsl', code });
    const material = async () => {
      await click('product-menu');
      await click('material-button');
      await until("!!document.querySelector('#material-panel')", 'material drawer');
    };
    const sceneControls = () =>
      evaluate(`(()=>{const d=document.querySelector('#material-panel');return [
      d.querySelector('select').value, d.querySelectorAll('select')[1].value,
      [...d.querySelectorAll('select')].find(s=>s.querySelector('option[value=Ice]')).value,
      d.querySelector('input[aria-label="FOV °"]').value,d.querySelector('input[type=color]').value,
      d.querySelector('input[type=checkbox]').checked]})()`);
    await material();
    await evaluate(
      `[...document.querySelectorAll('#material-panel button')].find(b=>b.textContent.includes('在本机记住')).click()`,
    );
    await until(
      "document.querySelector('#material-panel .recovery-error').textContent.includes('已在本机')",
      'save original scene',
    );
    await evaluate(`(()=>{
      const d=document.querySelector('#material-panel')
      for(const v of ['compare','Ice','PBR Roughness']){
        const s=[...d.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.value===v));
        s.value=v;s.dispatchEvent(new Event('change'))
      }
      const f=d.querySelector('input[aria-label="FOV °"]');f.value=69;f.dispatchEvent(new Event('change'))
      const color=d.querySelector('input[type=color]');color.value='#cbb289';color.dispatchEvent(new Event('input'))
      d.querySelector('input[type=checkbox]').click()
    })()`);
    const unsaved = await sceneControls();
    assert.deepEqual(unsaved, ['compare', 'PBR Roughness', 'Ice', '69', '#cbb289', true]);
    await evaluate("document.querySelector('#material-panel').close()");
    await nextPaint();
    await api('shader.playback.set', { playing: false });
    const time = await evaluate('performance.timeOrigin');
    await evaluate('window.oldDevice=window.testDevice;window.oldDevice.destroy()');
    await until(
      'window.testDevice!==window.oldDevice&&shaderEditor.getStatus()?.ready && document.getElementById("gpu-overlay").hidden',
      'GPU recovery',
    );
    assert.equal(await evaluate('performance.timeOrigin'), time);
    await material();
    assert.deepEqual(await sceneControls(), unsaved, 'memory scene wins over saved scene');
    await evaluate("document.querySelector('#material-panel').close()");
    await nextPaint();
    assert.equal(await evaluate('shaderEditor.getStatus().playing'), false);
    assert.equal(await evaluate('shaderEditor.getProject().passes[4].code'), code);
    await evaluate('shaderEditor.compile()');
    await until('shaderEditor.getStatus()?.ready', 'compile after device loss');
    console.log('WebGPU device recovery OK');
    await evaluate(`(async()=>{
      window.other=new (await import('/web/dist/storage.js')).GalleryStore();
      await other.ready();
      const remote=(await other.loadWork(shaderEditor.getProject().id)).project;
      remote.name='Saved elsewhere';
      await other.save(remote);
    })()`);
    const save = async () => {
      await evaluate('window.pendingSave=shaderEditor.save();true');
      await until('document.getElementById("save-conflict")?.open', 'conflict comparison');
    };
    await save();
    await evaluate('document.getElementById("save-conflict").close()');
    assert.equal(await evaluate('window.pendingSave'), false);
    await save();
    await evaluate(`(async()=>{
      window.firstConflict=document.getElementById('save-conflict');
      const remote=(await other.loadWork(shaderEditor.getProject().id)).project;
      remote.description='A newer save during review';
      await other.save(remote);
    })()`);
    await click('conflict-overwrite');
    await until(
      'document.getElementById("save-conflict")?.open && document.getElementById("save-conflict")!==window.firstConflict',
      're-check base after comparing versions',
    );
    await click('conflict-copy');
    await until('shaderEditor.getProject().id!=="' + original.id + '"', 'copy published');
    await evaluate('window.pendingSave');
    assert.equal(
      await evaluate('(async()=> (await other.loadWork("' + original.id + '")).project.name)()'),
      'Saved elsewhere',
    );
    assert.equal(await evaluate('shaderEditor.getProject().passes[4].code'), code);
    await until(
      `(async()=>{const draft=await other.archive.restoreDraft("${original.id}");
      return !!draft && draft.base!==(await other.loadWork("${original.id}")).base})()`,
      'draft preserves original base',
    );
    console.log('Conflicting database save and copy OK');
    await click('nav-gallery');
    await evaluate('document.querySelector(".recovery-actions button:last-child").click()');
    await until('!!document.getElementById("storage-backup")', 'storage panel');
    await evaluate(`(async()=>{
      const {studioExtra}=await import('/web/dist/studioExtras.js')
      window.studio=studioExtra
      const id='${original.id}'
      await studio('input:'+id,[{t:1}])
      const get=IDBObjectStore.prototype.get
      IDBObjectStore.prototype.get=function(key){
        if(this.name==='items'&&key==='scene:'+id){IDBObjectStore.prototype.get=get;throw Error('Simulated scene read failure')}
        return get.call(this,key)
      }
    })()`);
    await click('storage-backup');
    await waitFor(() => readdirSync(out).some((file) => file.endsWith('.zip')), 'ZIP download');
    const zip = readFileSync(
      resolve(
        out,
        readdirSync(out).find((file) => file.endsWith('.zip')),
      ),
    );
    await until(
      `document.querySelector('#storage-panel .recovery-error').textContent.includes("scene:${original.id}")`,
      'skipped scene warning',
    );
    assert.ok(zip.includes('input.json'), 'independent input survived a scene read error');
    const projects = [];
    let library = false,
      learning = false;
    for (let i = 0; zip.readUInt32LE(i) === 0x04034b50;) {
      const nameEnd = i + 30 + zip.readUInt16LE(i + 26);
      const name = zip.toString('utf8', i + 30, nameEnd);
      const start = nameEnd + zip.readUInt16LE(i + 28);
      const end = start + zip.readUInt32LE(i + 18);
      assert.equal(zip.readUInt16LE(i + 6) & 0x800, 0x800);
      assert.equal(crc32(zip.subarray(start, end)), zip.readUInt32LE(i + 14));
      const text = zip.toString('utf8', start, end);
      if (name.endsWith('.hyshader')) projects.push(parseProject(text));
      if (name === 'library.hylib') library = !!parseCreationBundle(text);
      if (name === 'learning.json') learning = !!JSON.parse(text);
      i = end;
    }
    assert.equal(zip.readUInt32LE(zip.length - 22), 0x06054b50);
    assert.ok(library && learning);
    assert.ok(projects.some((p) => p.name === 'Saved elsewhere'));
    assert.ok(projects.some((p) => p.passes[4].code === code));
    cdp.on('Page.javascriptDialogOpening', () => void cdp.call('Page.handleJavaScriptDialog', { accept: true }));
    await click('storage-history');
    await until('document.getElementById("storage-history")?.disabled', 'history cleared');
    assert.equal(await evaluate('(async()=> (await other.list()).length)()'), 2);
    console.log('Storage, confirmed history cleanup and ZIP backup OK');
    const cleanup = await evaluate(`(async()=>{
      const source=(await other.loadWork('${original.id}')).project
      const a={...source,id:crypto.randomUUID()},b={...source,id:crypto.randomUUID()}
      for(const p of [a,b]){
        await other.save(p);await other.delete(p.id)
        await studio('scene:'+p.id,{saved:'old'})
        await studio('input:'+p.id,[1])
      }
      const items=(await other.archive.maintenance()).items.filter(i=>i.id===a.id||i.id===b.id)
      const count=await other.archive.cleanup(items,'trash')
      const remove=IDBObjectStore.prototype.delete
      IDBObjectStore.prototype.delete=function(key){
        if(this.name==='items'&&key==='input:'+a.id)throw Error('Simulated failure after deleting scene')
        return remove.call(this,key)
      }
      await other.save(b)
      await studio('scene:'+b.id,{saved:'new'})
      let failed
      try{failed=await other.retryStudioCleanup()}finally{IDBObjectStore.prototype.delete=remove}
      const rollback=await studio('scene:'+a.id)
      await other.close()
      const reopened=new other.constructor()
      await reopened.ready()
      const result=[count,failed.length,failed[0]===a.id,rollback.saved,
        !await studio('scene:'+a.id),!await studio('input:'+a.id),(await studio('scene:'+b.id)).saved,
        (await reopened.retryStudioCleanup()).length]
      await reopened.close()
      return result
    })()`);
    assert.deepEqual(cleanup, [2, 1, true, 'old', true, true, 'new', 0]);
    console.log('Partial backup, interrupted cleanup, restart and same-ID replacement OK');
    const resumed = await evaluate(`(async()=>{
      const {restoreBackup}=await import('/web/dist/backupRestore.js')
      const {FrameArchive}=await import('/shared/dist/domain/sharing.js')
      const db=new other.constructor()
      await db.ready()
      const project=(await db.loadWork('${original.id}')).project
      const zip=new FrameArchive()
      const add=(key,value)=>zip.add(key,new TextEncoder().encode(JSON.stringify(value)))
      add('projects/1-work.hyshader',{...project,name:'Restored copy'})
      add('drafts/2-work.hyshader',{...project,name:'Restored draft',tabs:['image','buffer-a']})
      add('draft-meta/2.json',{pass:'buffer-a'})
      add('library.hylib',JSON.parse(await db.creations.export()))
      add('studio/1/input.json',{id:project.id,track:[]})
      const parts=[new File([zip.finish()],'restore.zip')]
      const put=IDBObjectStore.prototype.put
      let failure=''
      IDBObjectStore.prototype.put=function(value,key){
        if(key==='restore:last')throw Error('simulated crash')
        return put.apply(this,arguments)
      }
      try{await restoreBackup(db,parts)}catch(e){failure=String(e)}finally{IDBObjectStore.prototype.put=put}
      const copies=async store=>(await store.list()).map(w=>w.project).filter(p=>p.name==='Restored copy')
      if(!failure.includes('simulated crash'))throw Error('Unexpected restore failure '+failure)
      const id=(await copies(db))[0].id
      const track=await studio('input:'+id)
      await studio('input:'+id,['newer'])
      await db.close()
      const reopened=new other.constructor()
      await reopened.ready()
      const count=await restoreBackup(reopened,parts)
      const current=await copies(reopened)
      const result=[failure.includes('simulated crash'),track.length,count,current.length,current[0].id===id,
        (await reopened.archive.restoreDraft(id)).pass,(await studio('input:'+id))[0]]
      await reopened.close()
      return result
    })()`);
    assert.deepEqual(resumed,[true,0,1,1,true,'buffer-a','newer']);
    console.log('Reopened interrupted ZIP restore without duplicating works or replacing edited attachments');
    assertNoBrowserErrors();
  },
});
