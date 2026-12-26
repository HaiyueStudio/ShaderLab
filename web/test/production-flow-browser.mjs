import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { runEditorBrowserScenario } from '../../scripts/editor-e2e/browserDriver.mjs';
import { courses, courseProject } from '../dist/guidedProjects.js';
const root = resolve(import.meta.dirname, '../..'),
  out = resolve(root, 'artifacts/production', String(Date.now()));
mkdirSync(out, { recursive: true });
await runEditorBrowserScenario({
  root,
  route: 'web/app-dist/index.html#editor',
  downloadDirectory: out,
  failureScreenshotPath: resolve(out, 'failure.png'),
  timeoutMs: 65000,
  readinessExpression: 'window.shaderEditor?.getStatus()?.ready',
  scenario: async ({ evaluate, waitFor, nextPaint, assertNoBrowserErrors }) => {
    const tap = (id) => evaluate('document.getElementById(' + JSON.stringify(id) + ').click()');
    const until = (code, name) => waitFor(() => evaluate(code), name);
    const open = async (doc) => {
      await evaluate('shaderEditor.open(' + JSON.stringify(doc) + ')');
      const result = await evaluate('shaderEditor.getApplicationState().compile');
      assert.equal(result.status, 'ready', doc.name + ' · ' + JSON.stringify(result).slice(0, 500));
    };
    const close = async () => {
      await evaluate('document.querySelector("dialog[open]").close()');
      await nextPaint();
    };
    for (const i of courses.keys()) await open(courseProject(i));
    console.log('Nine guided shaders compiled');
    const doc = courseProject(6);
    doc.passes[0].target = { width: 91, height: 53, format: 'rgba16float' };
    doc.parameters = courseProject(8).parameters;
    const key = doc.parameters[0];
    key.repeat = 'mirror';
    key.keys = [
      { value: 0.15, time: 0 },
      { value: 0.35, time: 1 },
    ];
    doc.parameters.push({ ...key, slot: 1, name: 'Driven', driver: { slot: 0, gain: 1, bias: -0.1 } });
    await open(doc);
    await tap('product-menu');
    await tap('inspect-button');
    await until('!!document.querySelector(".inspection-image[data-ready]")', 'GPU readback');
    await evaluate(
      "(()=>{const s=document.querySelector('#inspection-dialog select');s.value='buffer-a';s.dispatchEvent(new Event('change'))})()",
    );
    await until(
      'document.querySelector(".inspection-image").width===91&&document.querySelector(".inspection-image").height===53',
      'independent target',
    );
    await close();
    console.log('Buffer, animated driver and readback OK');
    await tap('product-menu');
    await tap('timeline-button');
    await until("!!document.querySelector('#timeline-dialog')", 'timeline');
    await evaluate(`(()=>{
    const root=document.querySelector('#timeline-dialog')
    const fps=root.querySelector('[aria-label=FPS]')
    fps.value='120';fps.dispatchEvent(new Event('change'))
    const field=root.querySelector('input[type=range]');field.value='.125';field.dispatchEvent(new Event('change'))
  })()`);
    await until('Math.abs(shaderEditor.getStatus().time-.125)<.001', '120 FPS seek');
    await close();
    const sphere = courseProject(0);
    sphere.preview.mode = 'scene';
    sphere.preview.mesh = 'sphere';
    sphere.passes[4].code = 'fn mainImage(p:vec2f)->vec4f{return vec4f(1.,0.,0.,1.);}';
    await open(sphere);
    await tap('quick-export');
    await tap('quick-export-image');
    await until('!!document.querySelector("#sharing-dialog")', 'PNG dialog');
    await evaluate(`(()=>{
    const v=document.querySelector('#sharing-dialog')
    const s=[...v.querySelectorAll('select')].find(x=>[...x.options].some(o=>o.value==='3D'))
    s.value='3D'
    for(const x of v.querySelectorAll('input[type=number]'))if(x.valueAsNumber>500)x.value=192
    const old=HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob=function(...args){
      const a=this.getContext('2d')?.getImageData(0,0,this.width,this.height)?.data
      window.sceneColors=a?[a[0],a[(Math.floor(this.height/2)*this.width+Math.floor(this.width/2))*4]]:[]
      return old.apply(this,args)
    }
    v.querySelector('.product-body button').click()
  })()`);
    await until(
      "Array.isArray(window.sceneColors)||!!document.querySelector('#sharing-dialog .recovery-error')?.textContent",
      'scene export',
    );
    const scene = await evaluate(
      "[window.sceneColors,document.querySelector('#sharing-dialog .recovery-error')?.textContent]",
    );
    assert.ok(scene[0]?.[1] > 200 && scene[0][0] < 150, JSON.stringify(scene));
    await evaluate('document.querySelector("dialog[open]")?.close()');
    console.log('Scene color levels', scene[0]);
    await nextPaint();
    const water = courseProject(2);
    water.passes[4].sampling = [{ filter: 'linear', wrap: 'mirror-repeat', lod: 0 }, null, null, null];
    await open(water);
    await tap('quick-export');
    await tap('quick-export-hya');
    await evaluate(`(()=>{
    const v=document.querySelector('#hya-export')
    v.querySelector('input[aria-label*="同步渲染"]').checked=true
    v.querySelector('.product-body button').click()
  })()`);
    await until(
      "document.querySelector('#hya-export').textContent.includes('MAE')||document.querySelector('#hya-export .recovery-error').dataset.state==='error'",
      'HYA sampler',
    );
    assert.ok(
      await evaluate("document.querySelector('#hya-export').textContent.includes('MAE')"),
      await evaluate("document.querySelector('#hya-export .recovery-error').textContent"),
    );
    await close();
    console.log('HYA compare OK');
    await evaluate("window.dispatchEvent(new CustomEvent('shaderlab-functions',{detail:'mix'}))");
    await until("!!document.querySelector('#function-lab pre')", 'function lab');
    assert.ok(await evaluate("document.querySelector('#function-lab pre').textContent.includes('mix')"));
    await close();
    await assertNoBrowserErrors();
  },
});
