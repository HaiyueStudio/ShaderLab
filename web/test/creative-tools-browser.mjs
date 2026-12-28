import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { runEditorBrowserScenario } from '../../scripts/editor-e2e/browserDriver.mjs';
import { courseProject } from '../dist/guidedProjects.js';

const root = resolve(import.meta.dirname, '../..'),
  out = resolve(root, 'artifacts/creative-tools', String(Date.now()));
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
    const p = courseProject(8);
    p.name = 'Checks';
    p.passes[4].code = 'fn mainImage(p:vec2f)->vec4f{let uv=p/iResolution.xy;return vec4f(uv,0.,1.);}';
    await open(p);
    async function tool(id) {
      await tap('product-menu');
      await tap(id);
      await nextPaint();
    }
    await tool('layouts-button');
    await press('保存当前布局');
    assert.equal(await evaluate("document.querySelector('dialog[open] .recovery-error').textContent"), '');
    assert.equal(await evaluate("JSON.parse(localStorage.getItem('shaderlab.layouts.v1')).length"), 1);
    await close();
    await tool('timeline-button');
    await press('添加时间标记');
    assert.equal(await evaluate('shaderEditor.getProject().markers?.length'), 1);
    await close();
    console.log('Named layout and portable timeline markers OK');
    await tool('inspect-button');
    await until("!!document.querySelector('input[aria-label*=连续监视]')", 'watch');
    await evaluate("document.querySelector('input[aria-label*=连续监视]').click()");
    await until(
      "document.querySelector('#inspection-dialog').textContent.includes('uv.x = ')||!document.querySelector('input[aria-label*=连续监视]').checked",
      'live value',
    );
    const label = await evaluate(
      "Array.from(document.querySelectorAll('#inspection-dialog output')).map(v=>v.textContent).join(' ')",
    );
    assert.match(label, /uv\.x = 0\.5/);
    await close();
    console.log('Continuous scalar pair at centre OK');
    assert.equal(await evaluate('shaderEditor.save()'), true);
    await evaluate(`(async()=>{
      const {GalleryStore}=await import('/web/dist/storage.js')
      const store=new GalleryStore();await store.ready()
      const project=shaderEditor.getProject(),files=await store.archive.versionFiles(project.id)
      project.passes[4].code='fn mainImage(p:vec2f)->vec4f{return vec4f(1.,0.,0.,1.);}'
      await store.archive.saveChecked(project,undefined,undefined,undefined,false,files)
      await store.close()
    })()`);
    await tap('project-history');
    await until("!!document.querySelector('#history-dialog details summary')", 'history panel');
    await evaluate(`(()=>{
      const d=document.querySelector('#history-dialog details')
      d.open=true;d.querySelector('input[aria-label*="多时间点"]').value='0,0.25'
      d.querySelector('input[aria-label*="历史场景"]').checked=true
      d.querySelector('input[aria-label*="历史输入"]').checked=true
      d.querySelector('button').click()
    })()`);
    await until(
      "document.querySelectorAll('#history-dialog .history-pair canvas').length===2||!!document.querySelector('#history-dialog .recovery-error')?.textContent",
      'scene wipe',
    );
    assert.equal(await evaluate("document.querySelectorAll('#history-dialog .history-pair canvas').length"), 2);
    await close();
    console.log('Historical scene rendering at two time points OK');
    await tap('nav-practice');
    await until("!!document.querySelector('#practice .practice-bottom-actions')", 'practice');
    await evaluate(
      "[...document.querySelectorAll('#practice button')].find(b=>b.textContent.includes('综合挑战')).click()",
    );
    await until("!!document.querySelector('textarea[aria-label*=练习代码]')", 'custom lesson');
    await evaluate(
      "document.querySelector('textarea[aria-label*=练习代码]').value=document.querySelector('textarea[aria-label*=参考答案]').value",
    );
    await press('运行与验收');
    await until(
      "document.querySelector('dialog[open] output')?.textContent.includes('通过')||!!document.querySelector('dialog[open] .recovery-error')?.textContent",
      'lesson score',
    );
    assert.equal(await evaluate("document.querySelector('dialog[open] .recovery-error').textContent"), '');
    await close();
    console.log('Custom exercise accepted at both resolutions');
    assertNoBrowserErrors();
  },
});
