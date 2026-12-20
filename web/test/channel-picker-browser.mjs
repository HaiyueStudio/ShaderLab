import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runEditorBrowserScenario} from '../../scripts/editor-e2e/browserDriver.mjs';
const root=resolve(import.meta.dirname,'../..'),out=resolve(root,'artifacts/editor-layout-2026-10-21');mkdirSync(out,{recursive:true});
const fixture=JSON.parse(readFileSync(resolve(root,'review/m24-ui/g01/project.hyshader')));
const report=await runEditorBrowserScenario({root,route:'web/app-dist/index.html?ui=shared',downloadDirectory:resolve(out,'downloads'),failureScreenshotPath:resolve(out,'failure.png'),timeoutMs:90000,
readinessExpression:'document.getElementById("app")?.getAttribute("aria-busy")==="false"',
scenario:async driver=>{
 const {evaluate,click:rawClick,waitFor,cdp,nextPaint,setFileInputFiles}=driver,checks=[];
 const click=async expression=>{assert.ok(await evaluate(`!!(${expression})`),'Missing control: '+expression);await evaluate(`(${expression}).scrollIntoView({block:'center',inline:'nearest'})`);await nextPaint();await rawClick(expression);};
 const shot=async name=>{await nextPaint();const r=await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(resolve(out,name+'.png'),Buffer.from(r.result.data,'base64'));};
 const call=async(operation,params)=>{const r=await evaluate(`(async()=>{const d=haiyueEditor.listDocuments().documents[0];return haiyueEditor.execute({apiVersion:'1',requestId:crypto.randomUUID(),documentId:d.identity.id,expectedRevision:d.revision,operation:${JSON.stringify(operation)},params:${JSON.stringify(params)}});})()`);assert.equal(r.status,'completed',JSON.stringify(r));return r.value;};
 const ready=()=>waitFor(()=>evaluate("shaderEditor.getApplicationState().compile.status==='ready'"),'compiled');
 const channel=async(index=0)=>evaluate(`shaderEditor.getProject().passes.find(p=>p.id==='image').channels[${index}]`);
 const open=async(index=0)=>{if(await evaluate('document.getElementById("channel-drawer").open'))return;await click(`document.querySelector('#channels [data-channel="${index}"] .choose-channel')`);await waitFor(()=>evaluate('document.getElementById("channel-drawer").open'),'drawer opened');await waitFor(()=>evaluate(`(()=>{const panel=document.getElementById('channel-drawer').shadowRoot.querySelector('.panel');return panel.getAnimations().every(a=>a.playState!=='running')&&panel.getBoundingClientRect().right<=innerWidth+1;})()`),'drawer enter animation');};
 const category=async value=>{await click(`document.getElementById('channel-source-tabs').shadowRoot.querySelector('[data-value="${value}"]')`);assert.equal(await evaluate('document.getElementById("channel-source-tabs").value'),value);};
 const choose=async id=>{await click(`document.querySelector('#channel-drawer [data-source="${id}"] .channel-source-name')`);await waitFor(()=>evaluate('!document.getElementById("channel-drawer").hasAttribute("aria-busy")'),'binding finished');await ready();assert.equal(await evaluate('document.getElementById("channel-drawer").open'),true);assert.equal(await evaluate(`document.querySelector('#channel-drawer [data-source="${id}"] .channel-source-select').getAttribute('aria-pressed')`),'true');};
 await evaluate(`shaderEditor.open(${JSON.stringify(fixture)})`);await ready();
 assert.equal(await evaluate('document.querySelectorAll("#channels hy-select").length'),0);
 assert.equal(await evaluate('document.getElementById("code-entry-label")===null && document.querySelector(".code-status")===null'),true);
 assert.equal(await evaluate('!!document.getElementById("compile-state").closest(".diagnostics-title")'),true);
 for(const width of [1440,320]){
  await cdp.call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:false});await nextPaint();
  const savedRatio=await evaluate('document.getElementById("preview-split").ratio');
  await evaluate('document.getElementById("preview-split").ratio=1');await nextPaint();await nextPaint();
  const channels=await evaluate(`(()=>{
    const split=document.getElementById('preview-split'),pane=split.shadowRoot.querySelector('[part~=second]');
    const cards=Array.from(document.querySelectorAll('#channels shader-channel-card'));
    return {height:pane.clientHeight,overflow:pane.scrollHeight-pane.clientHeight,
      cards:cards.length,full:cards.every(card=>{
        const button=card.querySelector('.choose-channel');
        return button && !button.textContent && button.clientHeight>=card.clientHeight-2 && button.clientWidth>=card.clientWidth-2
          && card.getBoundingClientRect().bottom<=pane.getBoundingClientRect().bottom+1;
      })};
  })()`);
  assert.ok(channels.height>=156 && channels.overflow===0 && channels.cards===4 && channels.full,JSON.stringify({width,channels}));
  await evaluate('document.getElementById("preview-split").ratio='+savedRatio);await nextPaint();
  await click('document.getElementById("code-options")');
  const layout=await evaluate(`(()=>{const a=document.getElementById('workbench-compiler').getBoundingClientRect(),b=document.getElementById('detect-language').getBoundingClientRect();return {left:a.left,right:a.right,detect:b.width,width:innerWidth};})()`);
  assert.ok(layout.left>=0&&layout.right<=layout.width&&layout.detect>0,JSON.stringify(layout));
  await cdp.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  const playback=await evaluate(`(()=>{const t=document.querySelector('.shared-toolbar').getBoundingClientRect(),time=document.getElementById('time-label').getBoundingClientRect(),ref=document.getElementById('builtin-variables-button'),r=ref.getBoundingClientRect();return {toolbarRight:t.right,timeLeft:time.left,delta:Math.abs(t.top+t.height/2-time.top-time.height/2),refInTabs:!!ref.closest('.pass-bar'),refRight:r.right,width:innerWidth};})()`);
  assert.ok(playback.toolbarRight<=playback.timeLeft&&playback.delta<2,JSON.stringify(playback));assert.ok(playback.refInTabs&&playback.refRight<=playback.width,JSON.stringify(playback));
  await click('document.getElementById("builtin-variables-button")');assert.equal(await evaluate('document.getElementById("builtin-variables").matches(":popover-open")'),true);
  const reference=await evaluate('(()=>{const r=document.getElementById("builtin-variables").getBoundingClientRect();return {left:r.left,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight};})()');assert.ok(reference.left>=0&&reference.right<=reference.width&&reference.bottom<=reference.height,JSON.stringify(reference));await shot('reference-'+width);
  await cdp.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await waitFor(()=>evaluate('!document.getElementById("builtin-variables").matches(":popover-open")'),'reference dismissed');
 }
 await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});await nextPaint();await shot('editor');
 checks.push('four full-card channel controls fit the minimum pane height at 320px and 1440px without scrolling');
 checks.push('language detection is reachable in compiler options at 320/1440px; entry/encoding footer removed; compile status sits beside output heading');
 await open();assert.equal(await evaluate('document.getElementById("channel-source-tabs").options.length'),6);
 await waitFor(()=>evaluate('[...document.querySelectorAll("#channel-drawer .channel-source-preview img")].every(img=>img.complete&&img.naturalWidth>0)'),'built-in thumbnails');
 await shot('builtin');await click(`document.querySelector('#channel-drawer [data-source="builtin:noise-small"] .channel-source-preview')`);await waitFor(()=>evaluate('!document.getElementById("channel-drawer").hasAttribute("aria-busy")'),'thumbnail selected');await ready();assert.deepEqual(await channel(),{kind:'builtin',texture:'noise-small'});assert.equal(await evaluate('document.getElementById("channel-drawer").open'),true);await choose('builtin:blue-noise');await shot('selected');assert.deepEqual(await channel(),{kind:'builtin',texture:'blue-noise'});
 await click('document.getElementById("channel-picker-close")');
 await waitFor(()=>evaluate('!document.getElementById("channel-drawer").open'),'close drawer');
 await waitFor(()=>evaluate('document.activeElement===document.querySelector("#channels .choose-channel")'),'focus returns to channel');
 await waitFor(()=>evaluate('document.getElementById("channel-drawer").shadowRoot.querySelector(".panel").getAnimations().every(a=>a.playState!=="running")'),'drawer exit animation');
 await shot('channel-card');
 await click('document.querySelector("#channels .clear-channel")');await ready();
 assert.deepEqual(await channel(),{kind:'none'});
 assert.equal(await evaluate('!!document.querySelector("#channels [data-channel=\\"0\\"] .clear-channel") || document.getElementById("channel-drawer").open'),false);
 await open();await category('image');await click('document.querySelector("#channel-drawer [data-upload=image]")');await setFileInputFiles('#texture-input',[resolve(root,'web/assets/noise_small.png')]);
 await waitFor(()=>evaluate('document.getElementById("channel-drawer").open && shaderEditor.getProject().assets.length===1'),'image upload bound');await ready();assert.equal((await channel()).kind,'image');
 await open();assert.equal(await evaluate('document.getElementById("channel-source-tabs").value'),'image');await shot('image');
 await category('buffer');await choose('buffer-a');assert.deepEqual(await channel(),{kind:'buffer',pass:'buffer-a'});
 await open();await waitFor(()=>evaluate('document.querySelector("#channel-drawer [data-source=buffer-a] canvas").dataset.previewState==="ready"'),'GPU Buffer preview');await shot('buffer');
 await category('device');assert.equal(await evaluate('document.querySelectorAll("#channel-drawer [data-source^=\\"camera:\\"]").length'),2);await choose('keyboard');assert.deepEqual(await channel(),{kind:'keyboard'});
 checks.push('whole-card thumbnail click, consecutive replacements keep drawer open and selected; real image upload, live Buffer preview and keyboard binding');
 const video=await evaluate(`(async()=>{const c=document.createElement('canvas');c.width=32;c.height=32;const ctx=c.getContext('2d');let frame=0;const draw=()=>{ctx.fillStyle='rgb(220,'+(frame++%120)+',0)';ctx.fillRect(0,0,32,16);ctx.fillStyle='rgb(0,'+(frame%120)+',220)';ctx.fillRect(0,16,32,16);};draw();const stream=c.captureStream(30),rec=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'}),chunks=[];rec.ondataavailable=e=>chunks.push(e.data);const done=new Promise(resolve=>rec.onstop=resolve);rec.start();const timer=setInterval(draw,33);await new Promise(resolve=>setTimeout(resolve,2200));rec.stop();await done;clearInterval(timer);stream.getTracks().forEach(t=>t.stop());const bytes=new Uint8Array(await new Blob(chunks).arrayBuffer());let text='';for(const byte of bytes)text+=String.fromCharCode(byte);return btoa(text);})()`);
 assert.ok(Buffer.from(video,'base64').length>200,'recorded video contains actual frames');
 const videoPath=resolve(out,'clip.webm');writeFileSync(videoPath,Buffer.from(video,'base64'));
 await open();await category('video');await click('document.querySelector("#channel-drawer [data-upload=video]")');await setFileInputFiles('#video-input',[videoPath]);
 await waitFor(()=>evaluate('document.getElementById("channel-drawer").open && shaderEditor.getProject().assets.some(a=>a.kind==="video")'),'video upload bound');await ready();assert.equal((await channel()).kind,'video');
 await open();await waitFor(()=>evaluate('document.querySelector("#channel-drawer video").readyState>=1'),'video preview metadata');
 await evaluate('document.querySelector("#channel-drawer video").play()');await shot('video');
 await category('cubemap');await click('document.querySelector("#channel-drawer [data-upload=cubemap]")');
 await waitFor(()=>evaluate('document.getElementById("cubemap-dialog").open'),'six-face upload form');
 for(const face of ['px','nx','py','ny','pz','nz'])await setFileInputFiles('#cubemap-'+face,[resolve(root,'web/assets/noise_small.png')]);
 await click('document.getElementById("cubemap-submit")');await waitFor(()=>evaluate('!document.getElementById("cubemap-dialog").open'),'cube uploaded');await ready();assert.equal((await channel()).kind,'cubemap');
 await open();assert.equal(await evaluate('document.querySelectorAll("#channel-drawer .channel-cube-faces img").length'),6);await shot('cubemap');
 await click('document.getElementById("channel-clear")');await waitFor(()=>evaluate('!document.getElementById("channel-drawer").hasAttribute("aria-busy")'),'clear channel');assert.equal(await evaluate('document.getElementById("channel-drawer").open'),true);await ready();assert.deepEqual(await channel(),{kind:'none'});
 checks.push('video upload and playback preview, six-face Cubemap upload/preview and clear channel');
 await open();await cdp.call('Emulation.setDeviceMetricsOverride',{width:320,height:900,deviceScaleFactor:1,mobile:false});await nextPaint();await shot('drawer-mobile');
 const bounds=await evaluate('(()=>{const r=document.getElementById("channel-drawer").shadowRoot.querySelector(".panel").getBoundingClientRect();return {left:r.left,right:r.right};})()');assert.ok(bounds.left>=0&&bounds.right<=320);
 await cdp.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await waitFor(()=>evaluate('!document.getElementById("channel-drawer").open'),'Escape closes drawer');
 await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});await nextPaint();
 await call('shader.source.set',{pass:'sound',language:'wgsl',code:'fn mainSound(s:i32,t:f32)->vec2f{return vec2f(0.0);}'});
 await click('document.querySelector("#pass-tabs [data-pass=sound]")');await open();assert.deepEqual(await evaluate('document.getElementById("channel-source-tabs").options.map(t=>t.value)'),['builtin','image','cubemap']);
 await evaluate(`shaderEditor.open(${JSON.stringify({...fixture,id:'new-picker-project',name:'New project'})})`);await ready();assert.equal(await evaluate('document.getElementById("channel-drawer").open'),false);
 checks.push('drawer fits a 320px viewport, Escape dismisses it, Sound filters unsupported inputs and switching projects closes stale selection');
 assert.deepEqual(driver.getBrowserErrors(),[]);return {status:'passed',checks,browserErrors:driver.getBrowserErrors()};
}});
writeFileSync(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
