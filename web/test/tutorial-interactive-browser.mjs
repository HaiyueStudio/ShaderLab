import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runEditorBrowserScenario } from '../../scripts/editor-e2e/browserDriver.mjs';
const root = resolve(import.meta.dirname, '../..'),
  output = resolve(root, 'web/artifacts/tutorial-interactive');
mkdirSync(output, { recursive: true });
await runEditorBrowserScenario({
  root,
  route: 'web/app-dist/index.html#tutorial/circle',
  downloadDirectory: output,
  timeoutMs: 45000,
  failureScreenshotPath: resolve(output, 'failure.png'),
  readinessExpression:
    'document.querySelector("#app")?.getAttribute("aria-busy")==="false" && !!document.querySelector("#lesson-slider")',
  scenario: async (driver) => {
    const { evaluate, waitFor, nextPaint, cdp } = driver;
    const shot = async (name) => {
      await nextPaint();
      const s = await cdp.call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      writeFileSync(resolve(output, name + '.png'), Buffer.from(s.result.data, 'base64'));
    };
    const click = (id) => evaluate('document.getElementById(' + JSON.stringify(id) + ').click()');
    const ready = async () => {
      await waitFor(
        () =>
          evaluate(
            'document.querySelector(".lesson-status").textContent!=="准备预览…" && !!document.querySelector(".lesson-live.ready,.lesson-status.error")',
          ),
        'tutorial rendered',
      );
      assert.equal(await evaluate('document.querySelector(".lesson-status").textContent'), '');
      await nextPaint();
    };
    await waitFor(() => evaluate('document.querySelector(".lesson img")?.naturalWidth===640'), 'lesson cover');
    await shot('desktop');
    await evaluate(
      'document.querySelector(".lesson-frame").dispatchEvent(new PointerEvent("pointerenter",{pointerType:"mouse"}))',
    );
    if (await evaluate('matchMedia("(hover: hover) and (prefers-reduced-motion: no-preference)").matches')) {
      await ready();
      await evaluate(
        'document.querySelector(".lesson-frame").dispatchEvent(new PointerEvent("pointerleave",{pointerType:"mouse"}))',
      );
      assert.equal(await evaluate('document.getElementById("lesson-play").getAttribute("aria-pressed")'), 'false');
    }
    await click('lesson-target');
    await ready();
    assert.equal(await evaluate('document.querySelector("#lesson-slider").value'), '0.7');
    await click('lesson-compare');
    await evaluate(
      'document.querySelector(".lesson-divider input").value=35;document.querySelector(".lesson-divider input").dispatchEvent(new Event("input"))',
    );
    assert.equal(await evaluate('document.querySelector(".lesson-before").style.clipPath.includes("65%")'), true);
    // The original circle has radius 0.5 at 16:9. Test both sides of its edge.
    assert.ok(
      await evaluate(`(()=>{
 const c=document.querySelector('.lesson-before'),g=c.getContext('2d');
 const pixel=x=>g.getImageData(x,180,1,1).data;
 return pixel(215)[1]<40&&pixel(245)[1]>90&&pixel(320)[3]===255&&pixel(639)[3]===255;
 })()`),
      'full-size reference image and centered circle',
    );
    await shot('compare');
    await click('lesson-compare');
    await evaluate('document.querySelector(".lesson-key").click()');
    await ready();
    assert.ok(await evaluate('document.querySelector("#lesson-editor").textContent.includes("length(p)-0.7")'));
    await shot('editing');
    await cdp.call('Input.insertText', { text: 'let d = ;' });
    await nextPaint();
    await click('lesson-run');
    await waitFor(() => evaluate('!!document.querySelector(".lesson-status.error")'), 'compilation error');
    await click('lesson-reset');
    await ready();
    assert.equal(await evaluate('document.querySelector("#lesson-slider").value'), '0.5');
    await evaluate('document.querySelector(".tutorial-steps button").click()');
    await ready();
    assert.equal(await evaluate('document.querySelector(".lesson-step code").textContent.includes("0.5+d")'), true);
    await click('tutorial-learned');
    assert.match(await evaluate('document.querySelector("#tutorial-percent").textContent'), /1 \/ 87/);
    await evaluate('window.scrollTo(0,760)');
    await nextPaint();
    await click('nav-gallery');
    await click('nav-tutorial');
    assert.equal(await evaluate('scrollY'), 760);
    await evaluate('window.scrollTo(0,0)');
    // Navigate without hovering the frame, so there is no reason to start a player or create a project.
    await evaluate(`window.progressReads=0;window.projectIds=0;
      const read=Storage.prototype.getItem,uuid=crypto.randomUUID;
      Storage.prototype.getItem=function(k){if(k==='shaderlab.learning.v1')window.progressReads++;return read.call(this,k)};
      crypto.randomUUID=function(){window.projectIds++;return uuid.call(this)};
      document.querySelector('#tutorial-outline a[href="#tutorial/param-vector"]').click();
      const field=document.querySelector('#tutorial-search');
      for(const word of ['iGyro','channel0','iParams','']){field.value=word;field.dispatchEvent(new Event('input'))}
      Storage.prototype.getItem=read;crypto.randomUUID=uuid;`);
    assert.deepEqual(await evaluate('[window.progressReads,window.projectIds]'), [1, 0]);
    assert.equal(await evaluate('document.querySelector(".tutorial-diff pre").childElementCount'), 0);
    await click('lesson-target');
    await ready();
    await shot('vector');
    await evaluate(`document.querySelector('#tutorial-outline a[href="#tutorial/workflow-passes"]').click()`);
    assert.equal(await evaluate('document.querySelectorAll(".tutorial-pass-tabs button").length'), 2);
    await evaluate('document.querySelector(".tutorial-steps button").click()');
    await ready();
    await evaluate('window.scrollTo(0,0)');
    await cdp.call('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await nextPaint();
    await click('tutorial-menu');
    await shot('drawer');
    assert.equal(await evaluate('document.querySelector("#tutorial-drawer").open'), true);
    await evaluate(`document.querySelector('#tutorial-outline a[href="#tutorial/keyboard-movement"]').click()`);
    await nextPaint();
    await shot('mobile');
    assert.equal(
      await evaluate(
        'document.documentElement.scrollWidth<=innerWidth+1 && !document.querySelector("#tutorial-drawer").open && document.querySelector(".lesson-frame").getBoundingClientRect().top<450',
      ),
      true,
    );
    await click('tutorial-practice');
    await ready();
    assert.equal(await evaluate('location.hash'), '#tutorial/keyboard-movement');
    assert.equal(await evaluate('document.querySelector("#lesson-editor").textContent.includes("iTimeDelta")'), true);
    assert.equal(await evaluate('shaderEditor.getStatus()'), null);
    await cdp.call('Input.insertText', { text: 'position += keyDirection()*1.1*iTimeDelta;' });
    await nextPaint();
    await click('lesson-run');
    await ready();
    await click('lesson-draft');
    await waitFor(() => evaluate('location.hash==="#editor" && shaderEditor.getStatus()?.ready'), 'edited draft');
    assert.ok(
      await evaluate('shaderEditor.getProject().passes.find(p=>p.id==="buffer-a").code.includes("1.1*iTimeDelta")'),
    );
    await evaluate(
      'Object.defineProperty(navigator,"gpu",{value:undefined,configurable:true});location.hash="#tutorial/functions"',
    );
    await waitFor(
      () =>
        evaluate(
          '!!document.querySelector(".lesson-plot input") && !!document.querySelector("#tutorial-code .cm-line")',
        ),
      'read without WebGPU',
    );
    await click('lesson-play');
    await waitFor(
      () => evaluate('document.querySelector(".lesson-status").textContent.includes("WebGPU")'),
      'fallback',
    );
    assert.ok(
      await evaluate(
        'document.querySelector(".lesson img").naturalWidth>0 && !document.querySelector(".lesson-live.ready")',
      ),
    );
    await evaluate(
      'const range=document.querySelector(".lesson-plot input");range.value=0;range.dispatchEvent(new Event("input"))',
    );
    assert.match(await evaluate('document.querySelector(".lesson-plot figcaption").textContent'), /0\.005/);
    driver.assertNoBrowserErrors();
    return { status: 'passed' };
  },
});
