import assert from 'node:assert/strict';
import {cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runEditorBrowserScenario} from '../../scripts/editor-e2e/browserDriver.mjs';
import {createProject, passOf} from '../dist/model.js';

const root=resolve(import.meta.dirname,'../..');
const out=resolve(root,'artifacts/example-catalog');
mkdirSync(out,{recursive:true});
const testRoot=mkdtempSync(resolve(out,'site-'));
const site=resolve(testRoot,'shaderlab'),downloads=resolve(testRoot,'downloads');
cpSync(resolve(root,'web/app-dist'),site,{recursive:true});
mkdirSync(resolve(site,'examples'),{recursive:true});
mkdirSync(downloads);
const project=createProject('Repository waves');
project.id='repository-waves';
project.description='Editable example from the site catalog';
passOf(project,'image').code='fn mainImage(p:vec2f)->vec4f{return vec4f(p/iResolution.xy,.25,1.0);}';
const index={format:'shaderlab-examples',version:1,examples:[{id:'waves',path:'patterns/waves.hyshader',category:'Patterns',author:'Wave Artist',updatedAt:'2026-05-12'}]};
writeFileSync(resolve(site,'examples/index.json'),JSON.stringify(index));

try {
  const result=await runEditorBrowserScenario({
    root:testRoot, route:'shaderlab/index.html#gallery', downloadDirectory:downloads, timeoutMs:45000,
    failureScreenshotPath:resolve(out,'browser-failure.png'),
    readinessExpression:'window.shaderEditor && document.getElementById("retry-published-examples")?.hidden === false',
    scenario:async({evaluate,click,nextPaint,waitFor,getBrowserErrors})=>{
      assert.equal(await evaluate('document.querySelectorAll("#examples .shader-card").length'),8);
      // Suspend any active batch, then publish a new example while the tab is hidden.
      await evaluate(`(() => {
        Object.defineProperty(document,'hidden',{configurable:true,value:true});
        document.dispatchEvent(new Event('visibilitychange'));
      })()`);
      await waitFor(()=>evaluate('!document.querySelector(".thumb-render")'),'hidden gallery releases its thumbnail runtime');
      mkdirSync(resolve(site,'examples/patterns'),{recursive:true});
      writeFileSync(resolve(site,'examples/patterns/waves.hyshader'),JSON.stringify(project));
      const retry='document.getElementById("retry-published-examples")';
      await evaluate(retry+'.scrollIntoView({block:"center"})');
      await nextPaint();
      await click(retry);
      const card='document.querySelector("[data-example=waves] .card-open")';
      await waitFor(()=>evaluate('!!('+card+')'),'published example card');
      assert.ok(await evaluate(card+'.closest("shader-gallery-card:defined")!==null'));
      await nextPaint();
      assert.equal(await evaluate('!!document.querySelector(".thumb-render, [data-example=waves] img[src]")'),false);
      await evaluate(`(() => {
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      })()`);
      await waitFor(()=>evaluate('document.querySelector("[data-example=waves] img")?.naturalWidth > 0'),'visible gallery resumes missing posters');
      assert.match(await evaluate('('+card+').getAttribute("aria-description")'),/Wave Artist.*2026-05-12/);
      assert.equal(await evaluate('('+card+').querySelector(".card-tag").textContent'),'Patterns');
      await waitFor(()=>evaluate('('+card+').querySelector("img")?.naturalWidth>0'),'published shader poster');
      await evaluate(card+'.scrollIntoView({block:"center"})');
      await nextPaint();
      await click(card);
      await waitFor(()=>evaluate('shaderEditor.getProject().name === "Repository waves" && shaderEditor.getApplicationState().compile.status === "ready"'),'example copy compiled');
      assert.notEqual(await evaluate('shaderEditor.getProject().id'),project.id);
      assert.equal(await evaluate('shaderEditor.getProject().passes[4].code'),passOf(project,'image').code);
      assert.equal(await evaluate('document.getElementById("project-count").textContent'),'0');
      assert.deepEqual(getBrowserErrors().filter(error => !error.includes('404')), []);
      assert.equal(await evaluate('shaderEditor.getStatus().ready'),true);
      const paths=await evaluate('performance.getEntriesByType("resource").filter(r=>r.name.includes("shaderlab-examples=1")).map(r=>new URL(r.name).pathname)');
      assert.ok(paths.includes('/shaderlab/examples/index.json'));
      assert.ok(paths.includes('/shaderlab/examples/patterns/waves.hyshader'));
      assert.equal(await evaluate('shaderEditor.save()'),true);
      await evaluate('document.getElementById("nav-gallery").click()');
      const contribute='document.querySelector("#saved-projects [data-contribute]")';
      await waitFor(()=>evaluate('!!('+contribute+')'),'contribution action for saved project');
      const more='document.querySelector("#saved-projects .card-more")';
      await evaluate(more+'.scrollIntoView({block:"center"})');
      await nextPaint();await click(more);await click(contribute);
      await waitFor(()=>evaluate('!!document.getElementById("contribution-author")'),'author field');
      await evaluate('document.getElementById("contribution-author").value="The Local Artist"');
      await click('document.getElementById("download-contribution")');
      const file=await waitFor(()=>readdirSync(downloads).find(file=>file.endsWith('.example.json')),'submission file');
      const submitted=JSON.parse(readFileSync(resolve(downloads,file),'utf8'));
      assert.equal(submitted.author,'The Local Artist');
      assert.match(submitted.updatedAt,/^\d{4}-\d{2}-\d{2}$/);
      assert.equal(submitted.project.name,project.name);
      assert.notEqual(submitted.project.id,project.id);
      return {status:'passed',paths,editableCopy:true,submission:file};
    }
  });
  console.log(result);
} finally {
  rmSync(testRoot,{recursive:true,force:true});
}
