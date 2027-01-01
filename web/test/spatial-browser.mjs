import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runEditorBrowserScenario } from '../../scripts/editor-e2e/browserDriver.mjs';
import { createProject, passOf } from '../dist/model.js';

const root = resolve(import.meta.dirname, '../..'),
  out = resolve(root, 'artifacts/spatial');
mkdirSync(out, { recursive: true });
const project = createProject('Surface UV');
project.preview = { ...project.preview, mode: 'scene', mesh: 'sphere', scale: 0.5 };
const obj = 'v -1 -1 0\nv 1 -1 0\nv 0 1 0\nf 1 2 3';
writeFileSync(resolve(out, 'demo.obj'), obj);
passOf(project, 'image').code = `// @shaderlab surface
fn mainImage(p:vec2f) -> vec4f {
 return vec4f(iHover,iHitUV.x, length(iHitPosition)*dot(iHitNormal,iHitPosition),1.);
}`;
const report = await runEditorBrowserScenario({
  root,
  route: 'web/app-dist/index.html#editor',
  downloadDirectory: out,
  timeoutMs: 30000,
  failureScreenshotPath: resolve(out, 'failure.png'),
  readinessExpression: 'window.shaderEditor?.getStatus()?.ready',
  scenario: async ({ evaluate, cdp, setFileInputFiles, nextPaint, waitFor, assertNoBrowserErrors }) => {
    const call = async (operation, params = {}) => {
      const response = await evaluate(`(async()=>{
        const d=haiyueEditor.listDocuments().documents[0];
        return haiyueEditor.execute({apiVersion:'1',requestId:crypto.randomUUID(),documentId:d.identity.id,
          expectedRevision:d.revision,operation:${JSON.stringify(operation)},params:${JSON.stringify(params)}});
      })()`);
      assert.equal(response.status, 'completed', JSON.stringify(response));
      return response.value;
    };
    const status = () => evaluate('shaderEditor.getStatus()');
    const mode = () => evaluate("document.querySelector('#preview-mode').value");
    const select = async (value) =>
      evaluate(
        `(()=>{const el=document.querySelector('#preview-mode');el.value='${value}';el.dispatchEvent(new CustomEvent('value-change'))})()`,
      );
    const center = async () => {
      const { resourceId, width, height } = await call('shader.image.read');
      return evaluate(`(()=>{const id='${resourceId}',bytes=haiyueEditor.readResource(id);
 const offset=4*(Math.floor(${height}/2)*${width}+Math.floor(${width}/2));
 const values=Array.from(bytes.slice(offset,offset+4));haiyueEditor.releaseResource(id);return values;})()`);
    };
    await evaluate(`shaderEditor.open(${JSON.stringify(project)})`);
    await waitFor(
      () => evaluate('shaderEditor.getStatus()?.mode==="scene" && shaderEditor.getStatus().frame>2'),
      'surface ready',
    );
    const hover = async (x) => {
      const r = await evaluate("document.querySelector('#shader-canvas').getBoundingClientRect().toJSON()");
      await cdp.call('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: r.x + r.width / 2 + x * r.height,
        y: r.y + r.height / 2,
      });
      await nextPaint();
      await nextPaint();
      return center();
    };
    const a = await hover(-0.1),
      b = await hover(0.1),
      c = await hover(0.62);
    assert.ok(a[0] === 255 && a[2] > 230 && b[1] > a[1] && c[0] === 0, JSON.stringify({ a, b, c }));
    await select('upload');
    await setFileInputFiles('#model-input', [resolve(out, 'demo.obj')]);
    await waitFor(async () => (await mode()) === 'model', 'model from menu');
    await evaluate("document.querySelector('#product-menu').click()");
    await waitFor(() => evaluate("!!document.querySelector('#material-button')"), 'material menu');
    await evaluate("document.querySelector('#material-button').click()");
    await waitFor(() => evaluate("!!document.querySelector('#material-panel select')"), 'material panel');
    const detail =
      "Array.from(document.querySelectorAll('#material-panel select')).find(el=>el.options[1]?.textContent.includes('75%'))";
    await evaluate(
      `(()=>{const el=${detail};el.selectedIndex=1;el.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    await waitFor(() => evaluate(`!(${detail}).hasAttribute('aria-busy')`), 'mesh worker');
    assert.equal(await evaluate(`(${detail}).selectedIndex`), 1);
    assert.equal(await evaluate("document.querySelector('#material-panel .recovery-error').textContent"), '');
    await evaluate("document.querySelector('#material-panel').close()");
    await select('box');
    assert.equal(await mode(), 'box');
    assert.equal(await evaluate('shaderEditor.save()'), true);
    const saved = await evaluate('shaderEditor.getProject()');
    const card = '#saved-projects button[data-project="' + saved.id + '"]';
    await evaluate("document.querySelector('#back-gallery').click()");
    await waitFor(() => evaluate(`!!document.querySelector('${card}')`), 'saved model card');
    await evaluate('window.beforeModelReload=true');
    await cdp.call('Page.reload');
    await waitFor(
      () => evaluate(`!window.beforeModelReload&&!!document.querySelector('${card}')`).catch(() => false),
      'gallery after reload',
    );
    await evaluate(`document.querySelector('${card}').click()`);
    await waitFor(
      () =>
        evaluate(
          `document.querySelector('#preview-mode').options.some(o=>o.value==='model') && document.querySelector('#preview-mode').value==='box' && shaderEditor.getStatus()?.frame>2`,
        ),
      'inactive model survives reopening',
    );
    await select('model');
    assert.equal(await mode(), 'model');
    const shade = async (space) => {
      await evaluate(
        `(()=>{const el=document.querySelector('#shader-space');el.value='${space}';el.dispatchEvent(new CustomEvent('value-change'))})()`,
      );
      await waitFor(
        () => evaluate(`document.querySelector('#shader-space').value==='${space}'&&shaderEditor.getStatus().frame>2`),
        'update shader mode',
      );
      await nextPaint();
      await nextPaint();
      assert.equal(await mode(), 'model');
    };
    await shade('volume');
    await shade('surface');
    await select('canvas');
    await evaluate(
      `(()=>{const dataTransfer=new DataTransfer();dataTransfer.items.add(new File([${JSON.stringify(obj)}],'drop.obj'));document.querySelector('#shader-canvas').dispatchEvent(new DragEvent('drop',{dataTransfer,bubbles:true,cancelable:true}))})()`,
    );
    await waitFor(async () => (await mode()) === 'model', 'model from drop');
    await nextPaint();
    assert.equal(
      await evaluate('Promise.race([shaderEditor.save(),new Promise(ok=>setTimeout(()=>ok(false),5000))])'),
      true,
    );
    await evaluate("document.querySelector('#back-gallery').click()");
    await waitFor(
      () =>
        evaluate(
          'document.querySelector("#geometry-examples button") && document.querySelector("#examples").getAttribute("aria-busy")==="false"',
        ),
      'spatial gallery',
    );
    await waitFor(() => evaluate(`!!document.querySelector('${card}')`), 'saved model card');
    await evaluate(`(()=>{
      window.modelLoads=0;
      const post=Worker.prototype.postMessage;
      window.restoreModelWorker=()=>Worker.prototype.postMessage=post;
      Worker.prototype.postMessage=function(input,...args){
        if(input instanceof ArrayBuffer&&input.byteLength>=4&&new DataView(input).getUint32(0,true)===0x46546c67)window.modelLoads++;
        return post.call(this,input,...args);
      };
      document.querySelector('${card}').dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'}))
    })()`);
    await waitFor(
      () => evaluate(`window.modelLoads>0&&!!document.querySelector('${card} canvas.ready')`),
      'hover renders the saved model',
    );
    await evaluate(
      `window.restoreModelWorker();document.querySelector('${card}').dispatchEvent(new PointerEvent('pointerleave'))`,
    );
    const gallery = await evaluate("document.querySelectorAll('#geometry-examples img').length");
    assert.equal(gallery, 24);
    await evaluate("document.querySelector('#geometry-examples [data-poster=space-plasma] button').click()");
    await waitFor(
      () => evaluate('document.querySelector("#shader-space").value==="volume" && shaderEditor.getStatus().frame>2'),
      'plasma volume',
    );
    const plasma = await hover(0.08);
    assert.ok(plasma[2] > 90, JSON.stringify(plasma));
    await nextPaint();
    assertNoBrowserErrors();
    return { a, b, c, imported: true };
  },
});
console.log(report);
