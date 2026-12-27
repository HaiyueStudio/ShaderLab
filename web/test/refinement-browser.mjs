import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runEditorBrowserScenario } from '../../scripts/editor-e2e/browserDriver.mjs';
import { courses, courseProject } from '../dist/guidedProjects.js';
import { stage } from '../dist/courseStages.js';
import { unpackBackup } from '../dist/backupRestore.js';
const root = resolve(import.meta.dirname, '../..'),
  out = resolve(root, 'artifacts/refinement', String(Date.now()));
mkdirSync(out, { recursive: true });
await runEditorBrowserScenario({
  root,
  route: 'web/app-dist/index.html#editor',
  downloadDirectory: out,
  timeoutMs: 45000,
  failureScreenshotPath: resolve(out, 'failure.png'),
  readinessExpression: 'window.shaderEditor?.getStatus()?.ready',
  scenario: async ({ evaluate, waitFor, nextPaint, assertNoBrowserErrors, cdp }) => {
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
    p.name = 'Refinement';
    p.passes[4].code =
      'fn mainImage(p:vec2f)->vec4f{\nlet uv=p/iResolution.xy;\nreturn vec4f(uv.x*2.0-0.5,0.5+iMouse.x/iResolution.x*0.25+iGyro.y*0.1,1.,step(0.5,uv.y));}';
    await evaluate(
      `(async()=>{const {studioExtra}=await import('/web/dist/studioExtras.js');await studioExtra('input:${p.id}',[0,.5].map(t=>({t,mouse:[.2+t,.4,0,0],gyro:[0,t,.2],acc:[0,0,0],rotation:[0,0,0],keys:[],keyboard:new Uint8Array(768)})))})()`,
    );
    await open(p);
    await nextPaint();
    const pos = await evaluate(`(()=>{
 const cm=document.querySelector('#code-editor .cm-content');
 const walk=document.createTreeWalker(cm,NodeFilter.SHOW_TEXT);
 while(walk.nextNode()){const n=walk.currentNode,i=n.data.indexOf('uv');if(i<0)continue;
 const range=document.createRange();range.setStart(n,i);range.setEnd(n,i+2);const b=range.getBoundingClientRect();return {x:b.x+b.width*.55,y:b.y+b.height*.5}}
 })()`);
    assert.ok(pos);
    for (const type of ['mousePressed', 'mouseReleased'])
      await cdp.call('Input.dispatchMouseEvent', { type, ...pos, button: 'right', clickCount: 1 });
    await until('!!document.querySelector("hy-context-menu.shader-code-menu[open]")', 'context menu');
    await nextPaint();
    await evaluate(
      `Array.from(document.querySelector('hy-context-menu.shader-code-menu[open]').shadowRoot.querySelectorAll('[role=menuitem]')).find(x=>x.textContent.includes('可视化变量')).click()`,
    );
    await until('!!document.querySelector(".inspection-image[data-ready]")', 'debug initial');
    assert.equal(
      await evaluate(`document.querySelector('#inspection-dialog input[aria-label*="expression"]').value`),
      'uv',
    );
    await until(
      `!!document.querySelector('.inspection-image[data-expression="uv"]')||!!document.querySelector('#inspection-dialog .recovery-error')?.textContent`,
      'inferred vec2 preview',
    );
    assert.equal(await evaluate(`document.querySelector('#inspection-dialog .recovery-error').textContent`), '');
    assert.equal(
      await evaluate(
        `[...document.querySelectorAll('#inspection-dialog select')].find(s=>s.querySelector('option[value="vec2f"]')).value`,
      ),
      'vec2f',
    );
    console.log('Context-menu variable visualization and vector type inference OK');
    await close();
    await tap('product-menu');
    await tap('inspect-button');
    await until('!!document.querySelector(".inspection-image[data-ready]")', 'inspection');
    await evaluate(
      `(()=>{const c=document.querySelector('.inspection-image'),b=c.getBoundingClientRect();for(const x of [.2,.7])c.dispatchEvent(new MouseEvent('click',{clientX:b.left+b.width*x,clientY:b.top+b.height/2}));})()`,
    );
    await until(
      "document.querySelectorAll('.probe-pins span').length===2 && !!document.querySelector('#inspection-dialog canvas[height=\"104\"]')",
      'two pinned probes',
    );
    await press('清空采样点');
    await press('保存本次数据');
    await press('保存本次数据');
    await until(
      `document.querySelector('#inspection-dialog').textContent.includes('末次 − 首次')`,
      'regression history',
    );
    await evaluate(
      `(()=>{const s=document.querySelector('#inspection-dialog select[aria-label*="模拟分辨率"]');s.selectedIndex=1;s.dispatchEvent(new Event('change'))})()`,
    );
    await until(
      "document.querySelector('.inspection-image').width===390 && document.querySelector('.inspection-image').height===844",
      'portrait device',
    );
    await evaluate(
      `(()=>{const v=document.querySelector('#inspection-dialog select:nth-of-type(1)');const s=document.querySelectorAll('#inspection-dialog select')[1];s.value='异常总览';s.dispatchEvent(new Event('change'))})()`,
    );
    await until(
      `/蓝色 < 0 [1-9]\\d*.*红色 > 1 [1-9]/.test(document.querySelector('#inspection-dialog').innerText)`,
      'pre-clamp negative and excess',
    );
    await press('适应全部节点');
    assert.ok(await evaluate('!!document.querySelector(".pass-mini")'));
    await close();
    console.log('Floating Image replay and pass minimap OK');
    await exportMenu('hya');
    await evaluate(
      `(()=>{for(const key of ['width','height'])document.querySelector('#hya-export-'+key).value='96';document.querySelector('#hya-export-duration').value='1';document.querySelector('#hya-export-unlimited').checked=false})()`,
    );
    assert.equal(
      await evaluate(`document.querySelector('#hya-export input[aria-label*="鼠标与陀螺仪"]').disabled`),
      false,
    );
    await evaluate(`document.querySelector('#hya-export input[aria-label*="鼠标与陀螺仪"]').checked=true`);
    await tap('hya-delivery');
    const zip = await waitFor(() => readdirSync(out).find((n) => n.endsWith('.zip')), 'delivery ZIP');
    const parts = unpackBackup(readFileSync(resolve(out, zip)));
    for (const key of ['parameters.json', 'preview.webm', 'cover.png', 'performance.json', 'README.md'])
      assert.ok(parts.has(key), key);
    const report = JSON.parse(parts.get('performance.json').toString());
    assert.equal(report.results.length, 5);
    assert.equal(report.replay, true);
    assert.ok(
      report.results.every((s) => s.mae < 1),
      JSON.stringify(report),
    );
    await close();
    console.log('HYA delivery bundle and five fixed-time GPU comparisons OK');
    await exportMenu('media');
    await until(`!document.querySelector('#sharing-dialog input[aria-label*="透明 WebM"]').disabled`, 'alpha support');
    await evaluate(
      `(()=>{const d=document.getElementById('sharing-dialog');d.querySelector('input[type=number]').value='0.2';d.querySelectorAll('select')[1].value='15';d.querySelectorAll('select')[2].value='SD';d.querySelector('#export-filename').value='alpha-{index}';d.querySelector('input[aria-label*="透明 WebM"]').checked=true})()`,
    );
    await press('+ WebM');
    await press('+ PNG ZIP');
    await press('上移');
    await until(`document.querySelector('#sharing-dialog li')?.textContent.startsWith('frames')`, 'queue reordered');
    await press('删除');
    await press('编辑');
    await press('保存修改');
    await close();
    await exportMenu('media');
    await until(`document.querySelector('#sharing-dialog li')?.textContent.startsWith('video')`, 'queue restored');
    await press('依次导出队列');
    const file = await waitFor(() => readdirSync(out).find((n) => n.endsWith('.webm')), 'transparent video');
    assert.equal(file, 'alpha-1.webm');
    const bytes = readFileSync(resolve(out, file));
    assert.ok(bytes.includes(Buffer.from([0x53, 0xc0, 0x81, 1])));
    const alpha = await evaluate(
      `(async()=>{const v=document.createElement('video');v.src='data:video/webm;base64,${bytes.toString('base64')}';await new Promise((ok,no)=>{v.onloadeddata=ok;v.onerror=no});await new Promise(ok=>{v.onseeked=ok;v.currentTime=0.08});const c=document.createElement('canvas'),g=c.getContext('2d');c.width=v.videoWidth;c.height=v.videoHeight;g.drawImage(v,0,0);return [g.getImageData(70,20,1,1).data[3],g.getImageData(70,300,1,1).data[3],v.videoWidth,v.videoHeight,...g.getImageData(70,20,1,1).data]})()`,
    );
    assert.ok(Math.max(alpha[0], alpha[1]) >= 253 && Math.min(alpha[0], alpha[1]) <= 2, JSON.stringify(alpha));
    await close();
    console.log('Queue changes, persistence and decoded WebM alpha OK', alpha);
    for (const i of courses.keys())
      for (const j of [0, 1, 2]) {
        const { project, starter, pass } = stage(i, j);
        await open(project);
        project.passes.find((p) => p.id === pass).code = starter;
        await open(project);
      }
    console.log('All 27 pairs of standalone examples and starters compiled on WebGPU');
    await evaluate("location.hash='tutorial/color'");
    await until('!!document.querySelector(".lesson-projects")', 'tutorial projects');
    await evaluate(
      `(()=>{const guide=document.querySelector('.lesson-projects');guide.open=true;guide.querySelector('details').open=true;})()`,
    );
    await until('!!document.querySelector(".course-stages details")', 'tutorial stages');
    await evaluate(
      `(()=>{const guide=document.querySelector('.lesson-projects');guide.open=true;guide.querySelector('details').open=true;const step=guide.querySelector('.course-stages details');step.open=true;step.querySelector('button').click()})()`,
    );
    await until(`!!document.querySelector('.course-stages canvas')`, 'starter comparison');
    assert.ok(await evaluate(`document.querySelector('.course-stages').innerText.includes('继续调整')`));
    await evaluate(
      `(()=>{const step=document.querySelector('.course-stages details');step.querySelector('textarea').value=${JSON.stringify(stage(0, 0).reference)};step.querySelector('button').click()})()`,
    );
    await until(`document.querySelector('.course-stages').innerText.includes('本阶段通过')`, 'target comparison');
    console.log('Stage mismatch heatmap and automatic acceptance OK');
    await evaluate(`document.querySelector('.lesson-projects button').click()`);
    await until('!!document.getElementById("function-lab")', 'function lab');
    await evaluate(
      `(()=>{const cell=document.querySelector('#function-lab input[aria-label*="自定义表达式"]');cell.value='sin(x * 3.14) * k';cell.dispatchEvent(new Event('input'));})()`,
    );
    await until(`document.querySelector('#function-lab pre').textContent.includes('3.14')`, 'custom expression');
    await press('叠加当前曲线');
    await evaluate(`document.querySelector('#function-lab input[type=checkbox]').click()`);
    await until(`document.querySelector('#function-lab').innerText.includes('导数 ±')`, 'derivative');
    await close();
    await evaluate(
      `[...document.querySelectorAll('.lesson-notebook button')].find(b=>b.textContent==='收藏当前实验代码').click()`,
    );
    await until(`!!document.querySelector('.lesson-notebook details[open] pre')`, 'notebook');
    await evaluate(
      `[...document.querySelectorAll('.lesson-notebook button')].find(b=>b.textContent==='导出 Markdown').click()`,
    );
    await waitFor(() => readdirSync(out).includes('ShaderLab-notes.md'), 'notes export');
    assert.match(readFileSync(resolve(out, 'ShaderLab-notes.md'), 'utf8'), /fn mainImage/);
    console.log('Custom expressions, overlays, numerical derivative and notes export OK');
    assertNoBrowserErrors();
  },
});
