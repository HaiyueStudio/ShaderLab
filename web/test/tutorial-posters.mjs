// Run after building the web app. Render the lesson projects in an isolated browser profile.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runEditorBrowserScenario } from '../../scripts/editor-e2e/browserDriver.mjs';
import { TUTORIAL_LABS, tutorialProject } from '../dist/tutorialLabs.js';
const root = resolve(import.meta.dirname, '../..'),
  output = resolve(root, 'web/assets/tutorial');
mkdirSync(output, { recursive: true });
process.env.SHADERLAB_TEST_UI = 'legacy';
await runEditorBrowserScenario({
  root,
  downloadDirectory: resolve(root, 'web/artifacts/tutorial/downloads'),
  route: 'web/app-dist/index.html#tutorial/ellipse',
  timeoutMs: 45000,
  readinessExpression:
    'document.querySelector("#app")?.getAttribute("aria-busy")==="false" && !!document.querySelector("#tutorial-open-lab")',
  scenario: async ({ evaluate, waitFor, cdp }) => {
    await cdp.call('Emulation.setDeviceMetricsOverride', {
      width: 1480,
      height: 980,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await evaluate('document.getElementById("tutorial-open-lab").click()');
    await waitFor(
      () => evaluate('shaderEditor.getStatus()?.ready && !document.getElementById("compile").disabled'),
      'open exercise',
    );
    for (const lab of TUTORIAL_LABS) {
      if (process.argv.includes('--advanced') && !/^(param|sensor|material|workflow)-/.test(lab.id)) continue;
      const project = tutorialProject(lab.id);
      const url = await evaluate(`(async()=>{
 const call=async(operation,params={})=>{
 const d=haiyueEditor.listDocuments().documents[0];
 const r=await haiyueEditor.execute({apiVersion:'1',requestId:crypto.randomUUID(),operation,params,documentId:d.identity.id,expectedRevision:d.revision});
 if(r.status!=='completed')throw Error(JSON.stringify(r));return r.value;
 };
 const {resourceId}=haiyueEditor.putResource(new TextEncoder().encode(${JSON.stringify(JSON.stringify(project))}));
 await call('shader.project.open',{resourceId});haiyueEditor.releaseResource(resourceId);
 const compiled=await call('shader.compile'); if(!compiled.compiled)throw Error(JSON.stringify(compiled.diagnostics));await call('shader.playback.set',{playing:false});await call('shader.playback.step');
 const image=await call('shader.image.read');
 const source=document.createElement('canvas');source.width=image.width;source.height=image.height;
 source.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(haiyueEditor.readResource(image.resourceId)),image.width,image.height),0,0);
 haiyueEditor.releaseResource(image.resourceId);
 const c=document.createElement('canvas');c.width=640;c.height=360;
 const scale=Math.max(c.width/image.width,c.height/image.height);
 c.getContext('2d').drawImage(source,(640-image.width*scale)/2,(360-image.height*scale)/2,image.width*scale,image.height*scale);
 return c.toDataURL('image/webp',.86);
 })()`);
      writeFileSync(resolve(output, lab.id + '.webp'), Buffer.from(url.split(',')[1], 'base64'));
      console.log(lab.id);
    }
    return { status: 'passed' };
  },
});
