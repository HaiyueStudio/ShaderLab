import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runEditorBrowserScenario } from '../../scripts/editor-e2e/browserDriver.mjs';
import { courseProject } from '../dist/guidedProjects.js';

import { unpackBackup } from '../dist/backupRestore.js';
const root = resolve(import.meta.dirname, '../..'),
  out = resolve(root, 'artifacts/authoring-extensions', String(Date.now()));
mkdirSync(out, { recursive: true });
await runEditorBrowserScenario({
  root,
  route: 'web/app-dist/index.html#editor',
  downloadDirectory: out,
  timeoutMs: 45000,
  failureScreenshotPath: resolve(out, 'failure.png'),
  readinessExpression: 'window.shaderEditor?.getStatus()?.ready',
  scenario: async ({ evaluate, waitFor, nextPaint, assertNoBrowserErrors }) => {
    const tap = (id) => evaluate('document.getElementById(' + JSON.stringify(id) + ').click()');
    const until = (code, label) => waitFor(() => evaluate(code), label);
    const press = async (name) => {
      await evaluate(
        `[...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent==='${name}').click()`,
      );
      await nextPaint();
    };
    const close = async () => {
      await evaluate('document.querySelector("dialog[open]").close()');
      await nextPaint();
    };
    const open = async (p) => {
      await evaluate('shaderEditor.open(' + JSON.stringify(p) + ')');
      const c = await evaluate('shaderEditor.getApplicationState().compile');
      assert.equal(c.status, 'ready', p.name + JSON.stringify(c).slice(0, 440));
    };
    const exportMenu = async (id) => {
      await tap('quick-export');
      await tap('quick-export-' + id);
      await nextPaint();
    };
    const p = courseProject(8);
    p.name = 'Revision';
    p.passes[4].code = 'fn mainImage(p:vec2f)->vec4f{return vec4f(1.,0.,0.,1.);}';
    await open(p);
    const queue = async (n) => {
      await exportMenu('image');
      await until("!!document.querySelector('#sharing-dialog input[type=number]')", 'PNG panel');
      await evaluate("document.querySelector('#sharing-dialog input[type=number]').value=" + n);
      await press('+ PNG');
      await until(
        `(async()=>{
        const {loadQueue}=await import('/web/dist/studioExtras.js'),id=shaderEditor.getProject().id
        return (await loadQueue(id,'png-queue:'+id)).jobs?.length===${n === 48 ? 1 : 2}
      })()`,
        'isolated sources persisted',
      );
    };
    await queue(48);
    await close();
    p.passes[4].code = 'fn mainImage(p:vec2f)->vec4f{return vec4f(0.,1.,0.,1.);}';
    await open(p);
    await queue(80);
    await press('依次导出队列');
    for (const width of [48, 80]) {
      const name = await waitFor(
        () => readdirSync(out).find((v) => v.includes('-' + width + 'x') && v.endsWith('.png')),
        'PNG ' + width,
      );
      const png = readFileSync(resolve(out, name)).toString('base64');
      const color = await evaluate(
        `(async()=>{const img=new Image();img.src='data:image/png;base64,${png}';await img.decode();const g=document.createElement('canvas').getContext('2d');g.drawImage(img,0,0);return Array.from(g.getImageData(1,1,1,1).data)})()`,
      );
      assert.deepEqual(color, width === 48 ? [255, 0, 0, 255] : [0, 255, 0, 255]);
    }
    await close();
    console.log('Mixed revision queue rendered the original red and current green frames');
    const sync = await evaluate(`(async()=>{
      const {GalleryStore}=await import('/web/dist/storage.js'),{studioExtra}=await import('/web/dist/studioExtras.js')
      const store=new GalleryStore();await store.ready()
      const project=shaderEditor.getProject();project.id=crypto.randomUUID()
      const id=project.id
      await store.archive.saveChecked(project,null,undefined,undefined,true,{saved:{uv:{x:4}},track:[]})
      const before=await studioExtra('scene:'+id)
      await store.close()
      const restart=new GalleryStore();await restart.ready()
      const after=await studioExtra('scene:'+id)
      const pending=await restart.restoreTransaction(tx=>tx.get('sync-scene:'+id))
      await restart.close();return [before===undefined,after?.saved.uv.x,pending===undefined]
    })()`);
    assert.deepEqual(sync, [true, 4, true]);
    console.log('Interrupted scene publish recovered on restart');
    await exportMenu('hya');
    await evaluate(
      `(()=>{const root=document.querySelector('#hya-export');for(const key of ['width','height'])root.querySelector('#hya-export-'+key).value='96';root.querySelector('input[aria-label^="均匀采样"]').value='7';root.querySelector('#hya-export-duration').value='1';root.querySelector('#hya-export-unlimited').checked=false;})()`,
    );
    await tap('hya-delivery');
    const zip = await waitFor(() => readdirSync(out).find((n) => n.endsWith('.zip')), 'delivery');
    const parts = unpackBackup(readFileSync(resolve(out, zip)));
    const report = JSON.parse(parts.get('performance.json').toString());
    assert.equal(report.status, 'pass');
    assert.equal(report.results.length, 7);
    for (const key of ['controls.mjs', 'metadata.json', 'example.html']) assert.ok(parts.has(key));
    await close();
    console.log('Custom 7-frame delivery and generated controls OK');
    for (const id of ['dependencies-button', 'layouts-button', 'module-button']) {
      await tap('product-menu');
      await tap(id);
      await until("!!document.querySelector('dialog[open]')", 'tool opens');
      await nextPaint();
      await close();
    }
    p.passes[4].code = 'fn mainImage(p:vec2f)->vec4f{return vec4f(iGesture,0.5);}';
    await open(p);
    await exportMenu('media');
    await evaluate(
      `(()=>{const d=document.getElementById('sharing-dialog');d.querySelector('input[type=number]').value='0.2';d.querySelectorAll('select')[1].value='15';d.querySelectorAll('select')[2].value='SD';d.querySelector('input[aria-label*="Sprite Sheet"]').checked=true})()`,
    );
    await press('导出 PNG 序列 ZIP');
    const atlas = await waitFor(() => readdirSync(out).find((n) => n.endsWith('-atlas.zip')), 'sprite sheet');
    const frames = unpackBackup(readFileSync(resolve(out, atlas)));
    assert.equal(JSON.parse(frames.get('manifest.json').toString()).rects.length, 3);
    const alpha = await evaluate(
      `(async()=>{const img=new Image();img.src='data:image/png;base64,${frames.get('atlas.png').toString('base64')}';await img.decode();const g=document.createElement('canvas').getContext('2d');g.drawImage(img,0,0);return g.getImageData(1,1,1,1).data[3]})()`,
    );
    assert.ok(alpha === 127 || alpha === 128);
    await close();
    console.log('iGesture and three-frame transparent atlas OK');
    assertNoBrowserErrors();
  },
});
