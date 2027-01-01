import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runEditorBrowserScenario} from '../../scripts/editor-e2e/browserDriver.mjs';
import {createProject, passOf} from '../dist/model.js';

const root = resolve(import.meta.dirname, '../..'), out = resolve(root, 'artifacts/scene-pointer');
mkdirSync(out, {recursive: true});
const project = createProject('Surface UV');
project.preview = {...project.preview, mode:'scene', mesh:'sphere', scale:0.5};
// Visible RG encodes the actual sampled UV. Read back the first two texels
// independently to check the shader's xy, zw and pressed state.
passOf(project, 'image').code = `
fn mainImage(p: vec2f) -> vec4f {
  let uv = p / iResolution.xy;
  if (p.x < 2.0 && p.y > iResolution.y - 1.0) {
    let mouse = select(iMouse.xy, abs(iMouse.zw), p.x > 1.0);
    return vec4f(mouse/iResolution.xy, select(0.0,1.0,iMouse.z>0.0),1.0);
  }
  if (iMouse.z > 0.0 && distance(uv, iMouse.xy/iResolution.xy) < 0.022) {
    return vec4f(1.0,1.0,1.0,1.0);
  }
  // Repeated arrows point in the positive U direction.
  let q = vec2f(fract(uv.x * 10.0) - 0.5, (uv.y - 0.54) * 5.0);
  if ((q.x > -0.32 && q.x < 0.06 && abs(q.y) < 0.065) ||
      (q.x >= 0.04 && abs(q.y) < 0.33 - q.x)) {
    return vec4f(1.0,1.0,1.0,1.0);
  }
  return vec4f(uv,0.4,1.0);
}`;
const report = await runEditorBrowserScenario({
  root, route:'web/app-dist/index.html#editor', downloadDirectory:out, timeoutMs:30000,
  failureScreenshotPath:resolve(out,'failure.png'),
  readinessExpression:'window.shaderEditor?.getStatus()?.ready',
  scenario: async ({evaluate, cdp, nextPaint, waitFor, assertNoBrowserErrors}) => {
    const call = async (operation, params={}) => {
      const response = await evaluate(`(async()=>{
        const d=haiyueEditor.listDocuments().documents[0];
        return haiyueEditor.execute({apiVersion:'1',requestId:crypto.randomUUID(),documentId:d.identity.id,
          expectedRevision:d.revision,operation:${JSON.stringify(operation)},params:${JSON.stringify(params)}});
      })()`);
      assert.equal(response.status,'completed',JSON.stringify(response));
      return response.value;
    };
    const status = () => evaluate('shaderEditor.getStatus()');
    const mouse = async () => {
      const {resourceId} = await call('shader.image.read');
      return evaluate(`(()=>{const id=${JSON.stringify(resourceId)}, bytes=haiyueEditor.readResource(id);
        const values=Array.from(bytes.slice(0,8));haiyueEditor.releaseResource(id);return values;})()`);
    };
    const send = (type, point, modifiers=0) => cdp.call('Input.dispatchMouseEvent',
      {type, ...point, button:'left', buttons:type==='mouseReleased'?0:1, clickCount:1, modifiers});
    const rect = () => evaluate('document.getElementById("shader-canvas").getBoundingClientRect().toJSON()');
    const sample = async (name, point, compareLeft) => {
      const {result:{data}} = await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      writeFileSync(resolve(out,name+'.png'),Buffer.from(data,'base64'));
      return evaluate(`(async()=>{const img=new Image();img.src='data:image/png;base64,${data}';await img.decode();
        const ctx=document.createElement('canvas').getContext('2d');
        const pixel=(x,y)=>{ctx.drawImage(img,-x,-y);return Array.from(ctx.getImageData(0,0,1,1).data);};
        const rgba=pixel(${point.x},${point.y});
        const left=${JSON.stringify(compareLeft)};
        if(left && pixel(left.x,left.y)[0]>=rgba[0])throw Error('Sphere U must increase from left to right');
        return rgba;
      })()`);
    };
    const dragSplit = async (id, dx, dy) => {
      const original=await rect();
      const start = await evaluate(`(()=>{const r=document.getElementById('${id}').shadowRoot.querySelector('[role=separator]').getBoundingClientRect();
        return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
      await send('mousePressed',start);
      for (let i=1;i<=12;i++) {
        const k=Math.sin(i*Math.PI/4);
        await send('mouseMoved',{x:start.x+k*dx,y:start.y+k*dy});await nextPaint();
        if (i===2) {
          const changed=await rect();
          assert.ok(Math.abs(dx ? changed.width-original.width : changed.height-original.height)>5,id+' changes actual canvas dimensions');
        }
      }
      await send('mouseReleased',start);await nextPaint();
    };
    await evaluate(`shaderEditor.open(${JSON.stringify(project)})`);
    await waitFor(()=>evaluate('shaderEditor.getStatus()?.mode==="scene" && shaderEditor.getStatus().frame>2'),'scene ready');
    await call('shader.playback.set',{playing:false});
    const results=[];
    for (const mesh of ['sphere','box','torus']) {
      await call('shader.preview.set',{mode:'scene',mesh});await nextPaint();await nextPaint();
      const r=await rect(), at=(x,y)=>({x:Math.round(r.x+r.width/2+x*r.height),y:Math.round(r.y+r.height/2+y*r.height)});
      if (mesh==='torus') {
        // The default grazing angle hides the hole behind the front of the tube.
        await send('mousePressed',at(0,-0.18));await send('mouseMoved',at(0,0.12));
        await send('mouseReleased',at(0,0.12));await nextPaint();await nextPaint();
      }
      const p=at(mesh==='torus'?0.29:0.105,-0.07);
      // A BasicMaterial preview must match the original display RGB without a second tone curve.
      const color=await sample(mesh,p,mesh==='sphere'?at(-0.105,-0.07):null);
      assert.ok(Math.abs(color[2]-102)<=3,mesh+' sampled outside mesh '+color);
      const before=await status();
      await send('mousePressed',p);await send('mouseReleased',p);
      await waitFor(async()=> (await status()).frame>=before.frame+2,mesh+' tap press and release',4000);
      const tap=await mouse();
      assert.equal(tap[2],0);
      for (const i of [0,1,4,5]) assert.ok(Math.abs(tap[i]-color[i%4])<=4,mesh+' UV mismatch '+JSON.stringify({color,tap}));
      await send('mousePressed',p,8);await nextPaint();
      const down=await mouse();assert.equal(down[2],255);
      const marker=await sample(mesh+'-pressed',p);
      assert.ok(marker.slice(0,3).every(v=>v>=250),mesh+' marker under cursor '+marker);
      await send('mouseMoved',at(mesh==='torus'?0.26:0.075,-0.032),8);await nextPaint();
      const moved=await mouse();
      assert.notDeepEqual(moved.slice(0,2),down.slice(0,2));
      assert.deepEqual(moved.slice(4),down.slice(4));
      await send('mouseReleased',p,8);await nextPaint();
      assert.deepEqual((await status()).camera,before.camera);
      const miss=mesh==='torus'?at(0,0):at(-0.46,-0.33);
      const frame=(await status()).frame;
      await send('mousePressed',miss);await send('mouseReleased',miss);await nextPaint();
      assert.equal((await status()).frame,frame,mesh+' miss leaves feedback untouched');
      results.push({mesh,rendered:color.slice(0,2),picked:tap.slice(0,2)});
      if(mesh==='sphere'){
        const edge=Math.floor(r.height*0.76);
        const clip={x:r.x+(r.width-edge)/2,y:r.y+(r.height-edge)/2,width:edge,height:edge,scale:1};
        const shot=await cdp.call('Page.captureScreenshot',{format:'png',clip,captureBeyondViewport:false});
        writeFileSync(resolve(out,'sphere-direction.png'),Buffer.from(shot.result.data,'base64'));
        await send('mousePressed',p);await send('mouseMoved',at(0.23,0));await send('mouseReleased',at(0.23,0));await nextPaint();
        assert.notEqual((await status()).camera.theta,before.camera.theta);
        assert.equal((await status()).frame,frame);
        await evaluate('document.getElementById("reset-camera").click()');
        await call('shader.playback.set',{playing:true});
        await dragSplit('workspace-split',86,0);await dragSplit('preview-split',0,46);
        await call('shader.playback.set',{playing:false});
        assert.equal((await status()).ready,true);
      }
    }
    // Include a near-black channel, a midtone and a highlight so both an
    // extra sRGB conversion and a second tone curve are visible to this test.
    const swatch=createProject('Display RGB');
    passOf(swatch,'image').code='fn mainImage(p:vec2f)->vec4f{return vec4f(0.02,0.4,0.95,1.0);}';
    await evaluate(`shaderEditor.open(${JSON.stringify(swatch)})`);
    await waitFor(()=>evaluate('shaderEditor.getStatus()?.mode==="canvas" && shaderEditor.getStatus().ready && shaderEditor.getStatus().frame>=1'),'Canvas swatch ready');
    const center=async()=>{
      const r=await rect();
      return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};
    };
    const canvasRGB=(await sample('canvas-color',await center())).slice(0,3);
    assert.ok(canvasRGB.every((v,i)=>Math.abs(v-[5,102,242][i])<=1),JSON.stringify(canvasRGB));
    await call('shader.preview.set',{mode:'scene',mesh:'sphere'});await nextPaint();await nextPaint();
    const sphereRGB=(await sample('sphere-color',await center())).slice(0,3);
    assert.ok(sphereRGB.every((v,i)=>Math.abs(v-canvasRGB[i])<=1),JSON.stringify({canvasRGB,sphereRGB}));
    await evaluate("document.querySelector('#product-menu').click()");
    await waitFor(()=>evaluate("!!document.querySelector('#material-button')"),'creative tools menu');
    await evaluate("document.querySelector('#material-button').click()");
    await waitFor(()=>evaluate("!!document.querySelector('#material-panel details canvas')"),'material UV inspector');
    const edit=await evaluate(`(async()=>{
      const panel=document.querySelector('#material-panel');
      const chart=panel.querySelector('details canvas');
      chart.parentElement.open=true;
      const x=Array.from(panel.querySelectorAll('details button')).find(b=>b.textContent.startsWith('X '));
      x.closest('details').open=true;
      x.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}));
      const next=x.textContent;
      x.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft'}));
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const hasLines=chart.getContext('2d').getImageData(0,0,480,480).data.some((v,i)=>i%4===3&&v>0);
      return [next,x.textContent,hasLines];
    })()`);
    assert.deepEqual(edit,['X 0.01','X 0',true]);
    assertNoBrowserErrors();
    return {status:'passed',results,canvasRGB,sphereRGB};
  }
});
console.log(JSON.stringify(report));
