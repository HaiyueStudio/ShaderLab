import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runEditorBrowserScenario } from '../../scripts/editor-e2e/browserDriver.mjs';
import { courseProject } from '../dist/guidedProjects.js';
import { unpackBackup } from '../dist/backupRestore.js';
const root = resolve(import.meta.dirname, '../..'),
  out = resolve(root, 'artifacts/workspace-authoring', String(Date.now()));
mkdirSync(out, { recursive: true });
await runEditorBrowserScenario({
  root,
  route: 'web/app-dist/index.html#editor',
  downloadDirectory: out,
  timeoutMs: 35000,
  failureScreenshotPath: resolve(out, 'failure.png'),
  readinessExpression: 'window.shaderEditor?.getStatus()?.ready',
  scenario: async ({ evaluate, waitFor, cdp, nextPaint, assertNoBrowserErrors }) => {
    const tap = (id) => evaluate('document.getElementById(' + JSON.stringify(id) + ').click()');
    const until = (expr, label) => waitFor(() => evaluate(expr), label);
    const open = (p) => evaluate('shaderEditor.open(' + JSON.stringify(p) + ')');
    const a = courseProject(8),
      b = courseProject(0);
    a.preview.mode = 'scene';
    a.name = 'workspace-A';
    b.name = 'workspace-B';
    b.passes[4].code = 'fn mainImage(p:vec2f)->vec4f {\n  let amount = 0.25;\n  return vec4f(amount,0.5,0.1,1.);\n}';
    await open(a);
    await nextPaint();
    await tap('product-menu');
    await tap('material-button');
    const change = async (n) =>
      evaluate(`(()=>{
    const x=document.querySelector('#material-panel input[aria-label="UV × X"]');
    x.value='${n}';x.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
    await change(2);
    await evaluate('document.querySelector("#material-panel").close()');
    assert.equal(await evaluate('shaderEditor.save()'), true);
    await evaluate(
      `(async()=>{window.studio=(await import('/web/dist/studioExtras.js')).studioExtra;window.store=new (await import('/web/dist/storage.js')).GalleryStore();await store.ready()})()`,
    );
    const scene = (key) => `studio('${key}:${a.id}').then(s=>s?.saved?.uv?.x)`;
    assert.equal(await evaluate(scene('scene')), 2);
    await until("!document.querySelector('dialog[open]')&&!document.getElementById('material-button')", 'panel closed');
    await tap('product-menu');
    await tap('material-button');
    await change(3);
    await evaluate('document.querySelector("#material-panel").close()');
    await until(scene('scene-draft') + '.then(v=>v===3)', 'separate scene draft');
    assert.equal(await evaluate(scene('scene')), 2);
    const copied = await evaluate(`(async()=>{const p=(await store.loadWork('${a.id}')).project;
   await studio('input:'+p.id,[]);
   const id=crypto.randomUUID();await store.copyWork(p.id,{...p,id});
   return [(await studio('scene:'+id)).saved.uv.x,(await studio('input:'+id)).length]})()`);
    assert.deepEqual(copied, [2, 0]);
    await tap('quick-export');
    await tap('quick-export-full');
    const file = await waitFor(() => readdirSync(out).find((f) => f.endsWith('.zip')), 'full archive');
    const data = unpackBackup(readFileSync(resolve(out, file)));
    assert.equal(JSON.parse(data.get('studio/1/scene.json').toString()).settings.uv.x, 3);
    console.log('Scene save, isolated scene draft, copy and full ZIP OK');
    await open(b);
    assert.equal(await evaluate('shaderEditor.save()'), true);
    await evaluate(`document.querySelector('.work-tabs [data-work="${a.id}"]').previousElementSibling.click()`);
    await nextPaint();
    const point = await evaluate(`(()=>{
    const line=document.querySelectorAll('#code-editor .cm-line')[1],walker=document.createTreeWalker(line,NodeFilter.SHOW_TEXT);
    for(let node;node=walker.nextNode();){
      const i=node.data.indexOf('0.25');if(i<0)continue;
      const r=document.createRange();r.setStart(node,i);r.setEnd(node,i+4);
      const rect=r.getBoundingClientRect();return {x:rect.x+rect.width/2,y:rect.y+rect.height/2};
    }
  })()`);
    assert.ok(point);
    await until(
      `document.elementFromPoint(${point.x},${point.y})?.closest('#code-editor')!==null`,
      'editor ready for mouse',
    );
    const drag = (type, dx) =>
      cdp.call('Input.dispatchMouseEvent', {
        ...point,
        x: point.x + dx,
        type,
        modifiers: 1,
        button: 'left',
        buttons: type === 'mouseReleased' ? 0 : 1,
        clickCount: 1,
      });
    await drag('mousePressed', 0);
    await drag('mouseMoved', 20);
    await drag('mouseMoved', 40);
    await drag('mouseReleased', 40);
    await nextPaint();
    const code = () => evaluate('shaderEditor.getProject().passes[4].code');
    assert.match(await code(), /0\.26;/);
    await tap('undo-source');
    await nextPaint();
    assert.equal(await code(), b.passes[4].code);
    console.log('Alt drag and one project undo OK');
    await evaluate('store.close()');
    let loaded = false;
    const stop = cdp.on('Page.loadEventFired', () => { loaded = true; });
    await cdp.call('Page.reload', { ignoreCache: true });
    await waitFor(() => loaded, 'page reload');
    stop();
    await until(
      `window.shaderEditor?.getStatus()?.ready&&shaderEditor.getProject().id==='${b.id}'&&!window.studio`,
      'restored active tab',
    );
    assert.equal(
      await evaluate(
        `document.querySelector('.work-tabs [data-work="${a.id}"]').previousElementSibling.getAttribute('aria-pressed')`,
      ),
      'true',
    );
    await evaluate(`document.querySelector('.work-tabs [data-work="${a.id}"]').click()`);
    await until(
      `shaderEditor.getProject().id==='${a.id}'&&shaderEditor.getApplicationState().compile.status==='ready'`,
      'restored pinned tab',
    );
    await nextPaint();
    await tap('product-menu');
    await tap('material-button');
    assert.equal(await evaluate(`document.querySelector('#material-panel input[aria-label="UV × X"]').value`), '3');
    console.log('Reopened active and pinned tabs with independent draft OK');
    await evaluate("document.querySelector('#material-panel').close()");
    await nextPaint();
    cdp.on('Page.javascriptDialogOpening', () => void cdp.call('Page.handleJavaScriptDialog', { accept: true }));
    const payload = readFileSync(resolve(out, file)).toString('base64');
    await evaluate(`(()=>{
    const f=document.getElementById('project-input'),transfer=new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(atob('${payload}'),x=>x.charCodeAt(0))],'scene.zip',{type:'application/zip'}));
    f.files=transfer.files;f.dispatchEvent(new Event('change'));
  })()`);
    await until(
      `shaderEditor.getProject().name==='workspace-A'&&shaderEditor.getProject().id!=='${a.id}'&&shaderEditor.getApplicationState().compile.status==='ready'`,
      'opened restored copy',
    );
    assert.equal(
      await evaluate(
        `(async()=>{const {studioExtra}=await import('/web/dist/studioExtras.js');return (await studioExtra('scene:'+shaderEditor.getProject().id)).saved.uv.x})()`,
      ),
      3,
    );
    console.log('Full ZIP restores as a separate project with current scene OK');
    const q = courseProject(8);
    q.parameters.push({ slot: 1, name: 'Enabled', kind: 'bool', value: false, initial: false });
    Object.assign(q.parameters[0], {
      visibleIf: { slot: 1, value: true },
      mapping: 'square',
      unit: 'px',
      group: 'Light',
    });
    await open(q);
    await nextPaint();
    await tap('product-menu');
    await tap('parameters-button');
    const field = (n) => `document.querySelector('dialog[open] input[data-slot="${n}"]')`;
    await until('!!' + field(1), 'parameter editor');
    assert.equal(await evaluate('!!' + field(0)), false);
    await evaluate(field(1) + '.click()');
    await until('!!' + field(0), 'conditional slider');
    const display = await evaluate(
      `(()=>{const s=${field(0)};s.value='5000';s.dispatchEvent(new Event('input'));return s.closest('.parameter-card').querySelector('output').textContent})()`,
    );
    assert.equal(display, '0.14 px');
    assert.equal(await evaluate('shaderEditor.getProject().parameters[0].value'), 0.14);
    console.log('Conditional visibility, square response and unit display OK');
    await evaluate("document.querySelector('dialog[open]').close()");
    const sample = courseProject(8);
    sample.passes[4].code =
      'fn radius()->f32 {return iParams[0].x;}\nfn mainImage(p:vec2f)->vec4f {\nlet v=radius();\nreturn vec4f(v);\n}';
    await open(sample);
    await nextPaint();
    const menu = async (name) => {
      await evaluate(`(()=>{
        document.querySelector('#code-editor .cm-content').focus();
        const line=document.querySelectorAll('#code-editor .cm-line')[2];
        const range=document.createRange();range.selectNodeContents(line);
        const sel=getSelection();sel.removeAllRanges();sel.addRange(range);
      })()`);
      await nextPaint();
      await nextPaint();
      for (const type of ['keyDown', 'keyUp'])
        await cdp.call('Input.dispatchKeyEvent', {
          type,
          key: 'F10',
          code: 'F10',
          modifiers: 8,
          windowsVirtualKeyCode: 121,
        });
      await until('!!document.querySelector("hy-context-menu.shader-code-menu[open]")', 'context menu');
      await nextPaint();
      await evaluate(
        `Array.from(document.querySelector('hy-context-menu.shader-code-menu[open]').shadowRoot.querySelectorAll('[role=menuitem]')).find(x=>x.textContent.includes('${name}')).click()`,
      );
    };
    await menu('收藏代码片段');
    await until('!!document.getElementById("creation-source")', 'snippet');
    assert.equal(await evaluate('document.getElementById("creation-source").value.trim()'), 'let v=radius();');
    assert.match(await evaluate('document.getElementById("creation-library").innerText'), /iParams\[0\] · Radius/);
    await evaluate('document.getElementById("creation-name").value="Radius snippet"');
    await tap('creation-save');
    await until(
      `[...document.querySelectorAll('.creation-card h3')].some(x=>x.textContent==='Radius snippet')`,
      'saved snippet',
    );
    await evaluate("document.getElementById('creation-library').close()");
    await nextPaint();
    const fix = courseProject(8);
    fix.passes[4].code = sample.passes[4].code.replace('let v=radius();', 'let v=radius()');
    await open(fix);
    await nextPaint();
    await menu('预览快速修复');
    await until(`!!document.querySelector('dialog[open] pre.diff-added')`, 'fix preview');
    assert.equal(
      await evaluate("document.querySelector('dialog[open] pre.diff-added').textContent"),
      '+ let v=radius();',
    );
    await evaluate(`[...document.querySelectorAll('dialog[open] button')].find(x=>x.textContent==='应用修复').click()`);
    await until(`shaderEditor.getProject().passes[4].code.includes('let v=radius();')`, 'applied fix');
    console.log('Selected snippet dependencies and quick fix preview OK');
    assertNoBrowserErrors();
  },
});
