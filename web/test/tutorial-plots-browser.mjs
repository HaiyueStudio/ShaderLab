import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runEditorBrowserScenario } from '../../scripts/editor-e2e/browserDriver.mjs';

const root = resolve(import.meta.dirname, '../..');
const output = resolve(root, 'web/artifacts/tutorial-interactive');
mkdirSync(output, { recursive: true });

await runEditorBrowserScenario({
  root,
  route: 'web/app-dist/index.html#tutorial/pixels',
  downloadDirectory: output,
  failureScreenshotPath: resolve(output, 'plots-failure.png'),
  readinessExpression: '!!document.querySelector(".lesson-plot input")',
  scenario: async ({ evaluate, cdp, assertNoBrowserErrors, nextPaint }) => {
    await cdp.call('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await evaluate('Object.defineProperty(navigator, "gpu", {value:undefined,configurable:true})');
    const ids = await evaluate('Array.from(document.querySelectorAll("#tutorial-outline a"), a=>a.hash)');
    assert.equal(ids.length, 87);
    for (let i = 0; i < ids.length; i += 12) {
      const batch = ids.slice(i, i + 12);
      const report = await evaluate(`(()=>{
        const gallery=document.createElement('canvas');
        gallery.width=960; gallery.height=720;
        const g=gallery.getContext('2d');
        g.fillStyle='#0a131e';g.fillRect(0,0,960,720);g.font='16px monospace';g.fillStyle='#abc';
        const failures=[];
        for(const [index,id] of ${JSON.stringify(batch)}.entries()){
          Array.from(document.querySelectorAll('#tutorial-outline a')).find(a=>a.hash===id).click();
          const figure=document.querySelector('.lesson-plot');
          const slider=figure.querySelector('input'),canvas=figure.querySelector('canvas');
          const caption=figure.querySelector('figcaption');
          const x=(index%3)*320,y=Math.floor(index/3)*180;
          g.fillText(id.slice(10),x+8,y+17);
          g.drawImage(canvas,x,y+20,318,318*canvas.height/canvas.width);
          const formula=document.querySelector('.tutorial-formula');
          if(formula.scrollWidth>formula.clientWidth+1)failures.push([id,'formula overflow']);
          if(figure.scrollWidth>figure.clientWidth+1||!slider.labels.length||!caption.textContent)failures.push([id,'layout']);
          const frames=new Set();
          const samples=new Set();
          for(const v of [slider.value,slider.min,slider.max]){
            slider.value=v;slider.dispatchEvent(new Event('input'));
            const text=caption.textContent;
            if(!text||/NaN|undefined|Infinity/.test(text)||figure.querySelector('output').value!==v)failures.push([id,'value',text]);
            samples.add(text);
            frames.add(canvas.toDataURL());
          }
          if(frames.size<2||samples.size<2)failures.push([id,'static']);
        }
        return {failures,preview:gallery.toDataURL().split(',')[1]};
      })()`);
      writeFileSync(resolve(output, 'plots-' + i + '.png'), Buffer.from(report.preview, 'base64'));
      assert.deepEqual(report.failures, []);
      await nextPaint();
    }
    await evaluate(`document.querySelector('#tutorial-outline a[href="#tutorial/volume-march"]').click();
      document.querySelector('.lesson-plot').scrollIntoView({block:'center'})`);
    await nextPaint();
    const shot = await cdp.call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    writeFileSync(resolve(output, 'plot-mobile.png'), Buffer.from(shot.result.data, 'base64'));
    assertNoBrowserErrors();
    return { chapters: ids.length };
  },
});
