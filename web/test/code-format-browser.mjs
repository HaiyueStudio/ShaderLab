import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runEditorBrowserScenario} from '../../scripts/editor-e2e/browserDriver.mjs';
import {PRACTICE_CHALLENGES,PRACTICE_STORAGE} from '../../shared/dist/domain/practice.js';
import {formatShader} from '../../shared/dist/domain/shaderFormatting.js';
const root=resolve(import.meta.dirname,'../..'),out=resolve(root,'artifacts/code-format-2026-10-21');mkdirSync(out,{recursive:true});
const fixture=JSON.parse(readFileSync(resolve(root,'review/m24-ui/g01/project.hyshader')));
const report=await runEditorBrowserScenario({root,route:'web/app-dist/index.html?ui=shared#practice/first-color',downloadDirectory:resolve(out,'downloads'),failureScreenshotPath:resolve(out,'failure.png'),timeoutMs:120000,readinessExpression:'document.getElementById("app")?.getAttribute("aria-busy")==="false"&&!!document.getElementById("practice-run")',
scenario:async({evaluate,click:rawClick,waitFor,cdp,nextPaint,getBrowserErrors})=>{
 const click=async exp=>{await evaluate(`(${exp}).scrollIntoView({block:'center'})`);await nextPaint();await rawClick(exp);};
 const get=()=>evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(PRACTICE_STORAGE)}))['first-color'].source`);
 const mac=process.platform==='darwin', mod=mac?4:2, shift=8; // CDP Meta or Control.
 const key=async(key,code,modifiers=0,commands)=>{await cdp.call('Input.dispatchKeyEvent',{type:'keyDown',key,code,modifiers,windowsVirtualKeyCode:code.startsWith('Key')?code.charCodeAt(3):key==='Escape'?27:key==='F10'?121:0,...(commands?{commands}:{})});await cdp.call('Input.dispatchKeyEvent',{type:'keyUp',key,code,modifiers,windowsVirtualKeyCode:code.startsWith('Key')?code.charCodeAt(3):key==='Escape'?27:key==='F10'?121:0});await nextPaint();};
 const type=async code=>{await click('document.querySelector("#practice-code .cm-content")');await key('a','KeyA',mod,['selectAll']);await cdp.call('Input.insertText',{text:code});await nextPaint();assert.equal(await get(),code);};
 const rightClick=async(selector='#practice-code .cm-content')=>{await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`);await nextPaint();const p=await evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).closest('.cm-editor').getBoundingClientRect();return{x:Math.max(4,Math.min(innerWidth-8,r.left+80)),y:Math.max(4,Math.min(innerHeight-8,r.top+20))};})()`);await cdp.call('Input.dispatchMouseEvent',{type:'mousePressed',...p,button:'right',clickCount:1});await cdp.call('Input.dispatchMouseEvent',{type:'mouseReleased',...p,button:'right',clickCount:1});await waitFor(()=>evaluate('!!document.querySelector("hy-context-menu.shader-code-menu[open]")'),'code context menu',10000);};
 const format=async()=>{await rightClick();assert.equal(await evaluate('document.querySelector("hy-context-menu[open]").shadowRoot.querySelector("[role=menuitem]").textContent.trim()'),'格式化代码');await click('document.querySelector("hy-context-menu[open]").shadowRoot.querySelector("[role=menuitem]")');await nextPaint();assert.equal(await evaluate('!!document.querySelector("hy-context-menu[open]")'),false);};
 const run=async()=>{await click('document.getElementById("practice-run")');await waitFor(()=>evaluate('!document.getElementById("practice-run").disabled'),'render finished');assert.ok(await evaluate('document.getElementById("practice-result").textContent.startsWith("通过 · 100.00%")'),await evaluate('document.getElementById("practice-output").textContent'));return evaluate('document.getElementById("practice-actual").src');};
 const changes=[];
 console.log('Practice loaded');for(const language of ['wgsl','glsl','hlsl']){console.log('Checking',language);
  if(language!=='wgsl'){await evaluate(`(()=>{const s=document.getElementById('practice-language');s.value='${language}';s.dispatchEvent(new Event('change',{bubbles:true}));})()`);await waitFor(()=>evaluate('!document.getElementById("practice-language").disabled'),'convert '+language);}
  const code=language==='wgsl'?PRACTICE_CHALLENGES[0].reference.replace(/\n\s*/g,' '):'#define SHADE(x) ((x) * \\\n    1.0)\n// keep  comment  spacing\n'+(language==='glsl'?'void mainImage(out vec4 color,in vec2 fragCoord){vec3 c=vec3(0.24,0.83,0.69);for(int i=0;i<2;i++){if(i<1){c=SHADE(c);}else{c+=vec3(0.0);}}color=vec4(c,1.0);}':'float4 mainImage(float2 fragCoord){float3 c=float3(0.24,0.83,0.69);for(int i=0;i<2;i++){if(i<1){c=SHADE(c);}else{c+=float3(0.0,0.0,0.0);}}return float4(c,1.0);}');
  await type(code);console.log(language,'source entered');const before=await run();console.log(language,'GPU before rendered');await format();console.log(language,'menu formatted');const formatted=await get();assert.equal(formatted,formatShader(code,language));assert.notEqual(formatted,code);assert.equal(await run(),before,'formatting preserves GPU output');
  await click('document.querySelector("#practice-code .cm-content")');await key('z','KeyZ',mod);assert.equal(await get(),code,'one undo restores exact original');if(mac)await key('Z','KeyZ',mod|shift);else await key('y','KeyY',mod);assert.equal(await get(),formatted,'redo reapplies formatting');
  await format();assert.equal(await get(),formatted,'format is idempotent');changes.push({language,originalLength:code.length,formattedLength:formatted.length});
 }
 // Keyboard access and shortcut share the same undoable command.
 await key('F10','F10',shift);await waitFor(()=>evaluate('!!document.querySelector("hy-context-menu[open]")'),'keyboard menu');await key('Escape','Escape');assert.equal(await evaluate('!!document.querySelector("hy-context-menu[open]")'),false);assert.equal(await evaluate('!!document.querySelector("#practice-code .cm-focused")'),true);
 const compact='float4 mainImage(float2 p){return float4(0.24,0.83,0.69,1.0);}';await type(compact);await key('F','KeyF',9);assert.equal(await get(),formatShader(compact,'hlsl'));
 // Click-away, route cleanup, translated menu, and viewport clipping.
 await rightClick();await click('document.querySelector("#practice h1")');assert.equal(await evaluate('!!document.querySelector("hy-context-menu[open]")'),false);
 await rightClick();await evaluate("location.hash='#practice'");await waitFor(()=>evaluate('!document.querySelector("hy-context-menu[open]")'),'route closes menu');
 await click('document.getElementById("settings-button")');await evaluate(`(()=>{const s=document.getElementById('settings-locale').shadowRoot.querySelector('select');s.value='en';s.dispatchEvent(new Event('change',{bubbles:true}));})()`);await click('document.getElementById("settings-close")');await evaluate("location.hash='#practice/first-color'");await waitFor(()=>evaluate('!!document.getElementById("practice-run")'),'return to exercise');
 await cdp.call('Emulation.setDeviceMetricsOverride',{width:320,height:850,deviceScaleFactor:1,mobile:false});await nextPaint();await rightClick();assert.equal(await evaluate('document.querySelector("hy-context-menu[open]").shadowRoot.querySelector("button").textContent.trim()'),'Format code');const bounds=await evaluate('(()=>{const r=document.querySelector("hy-context-menu[open]").getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight};})()');assert.ok(bounds.left>=0&&bounds.right<=bounds.width&&bounds.top>=0&&bounds.bottom<=bounds.height,JSON.stringify(bounds));const shot=await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(resolve(out,'english-menu-320.png'),Buffer.from(shot.result.data,'base64'));await key('Escape','Escape');
 // The main editor uses the same command and marks its code as modified.
 await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});fixture.passes.find(p=>p.id==='image').code='fn mainImage(p:vec2f)->vec4f{return vec4f(0.24,0.83,0.69,1.0);}';await evaluate(`shaderEditor.open(${JSON.stringify(fixture)})`);await waitFor(()=>evaluate("shaderEditor.getApplicationState().compile.status==='ready'"),'main editor compiled');const source=await evaluate('shaderEditor.getProject().passes.find(p=>p.id==="image").code');await rightClick('#code-editor .cm-content');await click('document.querySelector("hy-context-menu[open]").shadowRoot.querySelector("button")');assert.equal(await evaluate('shaderEditor.getProject().passes.find(p=>p.id==="image").code'),formatShader(source));assert.equal(await evaluate('document.querySelector("#code-editor .cm-content").getAttribute("aria-label")'),'WGSL code editor');
 // The first compilation must reject a wrong argument without touching the document.
 const trial='fn mainImage(p:vec2f)->vec4f {\n  let n=normalize(p);\n  return vec4f(\nlength(n)\n);\n}';
 await click('document.querySelector("#code-editor .cm-content")');
 await key('a','KeyA',mod,['selectAll']);
 await cdp.call('Input.insertText',{text:trial});await nextPaint();
 await evaluate(`(()=>{
   const line=[...document.querySelectorAll('#code-editor .cm-line')].find(x=>x.textContent==='length(n)');
   const range=document.createRange();range.selectNodeContents(line);
   const sel=getSelection();sel.removeAllRanges();sel.addRange(range);
 })()`);
 await nextPaint();await nextPaint();
 await key('F10','F10',shift);
 await click('document.querySelector("hy-context-menu[open]").shadowRoot.querySelectorAll("[role=menuitem]")[2]');
 const drawer='document.querySelector("dialog.product-drawer[open]")';
 const act=title=>evaluate(`[...${drawer}.querySelectorAll('button')].find(v=>v.textContent==='${title}').click()`);
 await act('提取函数');
 const signature=()=>evaluate(drawer+'.querySelector("pre").textContent');
 assert.ok((await signature()).includes('fn factor(n: vec2f)'));
 const setArg=async type=>{
   await evaluate(`(()=>{const node=${drawer}.querySelectorAll('input')[2];node.value='${type}';node.dispatchEvent(new Event('input',{bubbles:true}));})()`);
   await act('提取函数');await act('应用预览');
 };
 await setArg('f32');
 await waitFor(()=>evaluate(drawer+'.querySelector(".recovery-error").textContent.startsWith("Error")'),'type error');
 assert.equal(await evaluate('shaderEditor.getProject().passes[4].code'),trial);
 await setArg('vec2f');
 await waitFor(()=>evaluate('!'+drawer),'valid extraction');
 assert.ok(await evaluate('shaderEditor.getProject().passes[4].code.includes("fn factor(n: vec2f)")'));
 console.log('Function extraction validated before apply');
 // Menus in the legacy GLSL dialog must stay in the dialog's top layer.
 await evaluate('document.getElementById("glsl-dialog").showModal()');await click('document.querySelector("#glsl-source .cm-content")');await key('a','KeyA',mod,['selectAll']);const glsl='void mainImage(out vec4 c,in vec2 p){c=vec4(1.0);}';await cdp.call('Input.insertText',{text:glsl});await rightClick('#glsl-source .cm-content');assert.equal(await evaluate('document.querySelector("hy-context-menu[open]").closest("dialog")?.id'),'glsl-dialog');await click('document.querySelector("hy-context-menu[open]").shadowRoot.querySelector("button")');assert.equal(await evaluate('Array.from(document.querySelectorAll("#glsl-source .cm-line")).map(l=>l.textContent).join("\\n")'),formatShader(glsl,'glsl'));await evaluate('document.getElementById("glsl-dialog").close()');
 await rightClick('#code-editor .cm-content');await click('document.getElementById("nav-gallery")');assert.equal(await evaluate('!!document.querySelector("hy-context-menu[open]")'),false);
 assert.deepEqual(getBrowserErrors(),[]);return{status:'passed',languages:changes,checks:['right-click menu formats WGSL / GLSL / HLSL and preserves real GPU output','macros, continued lines and comments remain exact','one-step undo, redo and idempotent formatting','Shift+Alt+F and Shift+F10 / Escape keyboard access','outside click and route changes close the menu','English menu stays inside a 320px viewport','main editor and practice editor both update the authored source'],browserErrors:getBrowserErrors()};
}});writeFileSync(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
