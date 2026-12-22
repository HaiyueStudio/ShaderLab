import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runEditorBrowserScenario} from '../../scripts/editor-e2e/browserDriver.mjs';
import {BUILTIN_CREATIONS} from '../../shared/dist/domain/creationSeeds.js';
import {encodeShare} from '../../shared/dist/domain/sharing.js';

const root=resolve(import.meta.dirname,'../..'),out=resolve(root,'artifacts/web-ui-refresh/verified');
mkdirSync(out,{recursive:true});
const project=structuredClone(BUILTIN_CREATIONS.find(item=>item.id==='builtin-glow').project);
project.name='Neon field';
const report=await runEditorBrowserScenario({root,route:'web/app-dist/index.html#gallery',downloadDirectory:out,
  failureScreenshotPath:resolve(out,'failure.png'),timeoutMs:90000,
  readinessExpression:'document.getElementById("app")?.getAttribute("aria-busy")==="false"',
  scenario:async({evaluate,click,waitFor,cdp,pressKey,nextPaint,assertNoBrowserErrors})=>{
    const checks=[],el=id=>`document.getElementById(${JSON.stringify(id)})`;
    const shot=async name=>{await nextPaint();const result=await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(resolve(out,name+'.png'),Buffer.from(result.result.data,'base64'));};
    const tap=async id=>{await evaluate(`${el(id)}.scrollIntoView({block:'nearest'})`);await nextPaint();await click(el(id));};
    const escape=async()=>{for(const type of ['keyDown','keyUp'])await cdp.call('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await nextPaint();};
    const settled=()=>waitFor(()=>evaluate('shaderEditor.getApplicationState().compile.status==="ready" && shaderEditor.getStatus()?.frame>2'),'compiled GPU preview');
    await waitFor(()=>evaluate('document.querySelector("shader-gallery-card#hero-example img")?.naturalWidth>0'),'featured shader thumbnail');
    await waitFor(()=>evaluate('document.querySelectorAll("#examples img[src]").length===8'),'shader thumbnails');
    await waitFor(()=>evaluate('!document.querySelector(".thumb-render")'),'poster GPU resources released');
    const initialListeners=await evaluate('__editorE2EListenerCount()');
    const checkIcons=async selectors=>{
      for(const [selector,name] of Object.entries(selectors)) {
        const state=await evaluate(`(()=>{const icon=document.querySelector(${JSON.stringify(selector)}+' hy-icon');const svg=icon?.shadowRoot?.querySelector('svg');return [icon?.name,icon?.ariaHidden,!!svg?.childElementCount&&svg.getBoundingClientRect().width>0]})()`);
        assert.deepEqual(state,[name,'true',true],selector+' renders its Haiyue icon');
      }
    };
    await checkIcons({'#settings-button':'settings','#help-button':'info','#new-project':'plus','#import-project':'upload'});
    assert.equal(await evaluate('document.querySelector(".brand").textContent.trim()'),'ShaderLab');
    assert.equal(await evaluate('document.querySelector(".topbar").textContent.includes("HAIYUE ENGINE")'),false);
    await tap('help-button');
    assert.equal(await evaluate('document.getElementById("help-dialog").open'),true);
    await escape();
    await waitFor(()=>evaluate('!document.getElementById("help-dialog").open'),'guide closes');
    checks.push('ShaderLab header has an accessible info icon that opens the guide');
    await shot('gallery');
    const move = (x,y) => cdp.call('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    for(const [width,height,expected] of [[390,844,260],[768,1024,300],[1440,900,330]]){
      await cdp.call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<800});
      await evaluate('window.scrollTo(0,0)');await nextPaint();
      const hero=await evaluate(`(()=>{
        const card=document.querySelector('#gallery-hero > shader-gallery-card:defined');
        const box=card.getBoundingClientRect(),img=card.querySelector('img').getBoundingClientRect();
        const grid=getComputedStyle(card.parentElement).gridTemplateColumns.split(' ');
        return {height:box.height,width:box.width,column:parseFloat(grid.at(-1)),
          filled:Math.abs(img.width-card.clientWidth)<1 && Math.abs(img.height-card.clientHeight)<1,
          shared:card.querySelector('img').src===document.querySelector('#examples img').src,
          title:card.querySelector('h3').textContent,tag:card.querySelector('.card-tag').textContent};
      })()`);
      assert.equal(hero.height,expected);
      assert.ok(Math.abs(hero.width-hero.column)<1 && hero.filled && hero.shared,JSON.stringify(hero));
      assert.equal(hero.title,'Aurora ribbons');assert.equal(hero.tag,'PROCEDURAL');
      if(width===390)await shot('featured-mobile');
    }
    const hover = async (index,u=.5,v=.5) => {
      const {x,y} = await evaluate(`(()=>{const b=document.querySelectorAll('#examples .card-open')[${index}].getBoundingClientRect();return {x:b.left+b.width*${u},y:b.top+b.height*${v}};})()`);
      await move(x,y);
    };
    const pose=selector=>evaluate(`(()=>{
      const button=document.querySelector(${JSON.stringify(selector)});
      const face=button.querySelector('.card-face'),canvas=face.querySelector('canvas.ready');
      const transform=getComputedStyle(face).transform;
      const m=new DOMMatrix(transform==='none'?undefined:transform);
      return {x:m.m23,y:m.m13,transform,box:button.getBoundingClientRect().toJSON(),
        pixels:canvas && [canvas.width,canvas.height]};
    })()`);
    await evaluate('document.getElementById("examples").scrollIntoView({block:"center"})');await nextPaint();
    const cardShot=async name=>{
      const clip=await evaluate(`(()=>{const r=document.getElementById('examples').getBoundingClientRect();return {x:r.left+scrollX-20,y:r.top+scrollY-20,width:r.width+40,height:r.height+40,scale:1};})()`);
      const result=await cdp.call('Page.captureScreenshot',{format:'png',clip,captureBeyondViewport:true});
      writeFileSync(resolve(out,name+'.png'),Buffer.from(result.result.data,'base64'));
    };
    await cardShot('example-cards');
    assert.equal(await evaluate('document.querySelectorAll("#examples > shader-gallery-card:defined").length'),8);
    const glowCount=()=>evaluate('document.getAnimations().filter(a=>a.animationName==="gallery-card-glow").length');
    assert.ok(await evaluate(`[...document.querySelectorAll('#examples .card-open')].every(button=>{
      const art=button.querySelector('img').getBoundingClientRect(),r=button.getBoundingClientRect();
      return art.width===r.width && art.height===r.height && button.innerText.trim().split('\\n').filter(Boolean).length===2;
    })`),'full-bleed art with only title and category');
    const live = i => evaluate(`document.querySelectorAll('#examples .card-open')[${i}].querySelector('canvas.ready')!==null`);
    await hover(0);await waitFor(()=>live(0),'hovering plays the first shader',10000);
    await evaluate('document.querySelector(".example-playback").getAnimations().map(a=>a.finish())');
    const center=await evaluate(`(()=>{const r=document.querySelector('.example-playback').getBoundingClientRect();return {x:r.left+scrollX+r.width/4,y:r.top+scrollY+r.height/3,width:Math.floor(r.width/2),height:Math.floor(r.height/3),scale:1};})()`);
    const pixels=async()=> (await cdp.call('Page.captureScreenshot',{format:'png',clip:center})).result.data;
    const firstFrame=await pixels();
    await waitFor(async()=>await pixels()!==firstFrame,'GPU pixels animate under stationary pointer',5000);
    await hover(1);await hover(2);await waitFor(()=>live(2),'latest card takes over playback',10000);
    assert.equal(await evaluate('document.querySelectorAll(".example-playback").length'),1);
    assert.equal(await glowCount(),1);
    const glow=await evaluate(`(()=>{
      const card=document.querySelectorAll('#examples .card-face')[2];
      const pulse=card.getAnimations().find(a=>a.animationName==='gallery-card-glow');
      if(!pulse || pulse.playState!=='running' || pulse.effect.getTiming().iterations!==Infinity)return false;
      const duration=pulse.effect.getTiming().duration;
      pulse.pause();
      const shadowAt=time=>{pulse.currentTime=time;return getComputedStyle(card).boxShadow;};
      const dim=shadowAt(0),bright=shadowAt(duration/2),end=shadowAt(duration);
      pulse.currentTime=duration/2;
      return dim!==bright && bright!=='none' && dim===end;
    })()`);
    assert.ok(glow,'hover animates the outer box shadow through a full cycle');
    const third='#examples shader-gallery-card:nth-child(3) .card-open';
    const neutral=await pose(third);
    await hover(2,.1,.1);
    await waitFor(async()=>{const p=await pose(third);return p.x>.04 && p.y>.05;},'upper left tilt',3000);
    await hover(2,.9,.9);
    await waitFor(async()=>{const p=await pose(third);return p.x<-.04 && p.y<-.05;},'lower right tilt',3000);
    const tilted=await pose(third);
    assert.deepEqual(tilted.box,neutral.box,'tilt preserves the pointer hit area');
    assert.deepEqual(tilted.pixels,neutral.pixels,'moving across a card keeps the live GPU resolution stable');
    assert.ok(Math.abs(tilted.x)<.08 && Math.abs(tilted.y)<.1,'rotation stays subtle');
    await cardShot('hover');
    await move(2,2);
    await waitFor(async()=>(await pose(third)).transform==='none','card settles flat on leave',3000);
    assert.equal(await glowCount(),0);
    assert.equal(await evaluate('document.querySelectorAll(".example-playback").length'),0);
    await waitFor(async()=>await evaluate('__editorE2EListenerCount()')===initialListeners,'idle preview releases event listeners',5000);
    await cdp.call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    await hover(1,.9,.1);await evaluate('new Promise(resolve=>setTimeout(resolve,250))');
    assert.equal((await pose('#examples shader-gallery-card:nth-child(2) .card-open')).transform,'none');
    assert.equal(await glowCount(),0);
    assert.equal(await evaluate('document.querySelectorAll(".example-playback").length'),0);
    await cdp.call('Emulation.setEmulatedMedia',{features:[]});
    await hover(0);await waitFor(()=>live(0),'preview resumes',10000);
    await evaluate('window.scrollTo(0,0)');await nextPaint();
    const featured=await evaluate('document.querySelector("#hero-example .card-open").getBoundingClientRect().toJSON()');
    await move(featured.x+featured.width*.87,featured.y+featured.height*.18);
    await waitFor(()=>evaluate('!!document.querySelector("#hero-example canvas.ready")'),'featured shader plays',10000);
    await waitFor(async()=>(await pose('#hero-example .card-open')).y<-.04,'featured card tilts',3000);
    assert.equal(await evaluate('document.querySelectorAll(".example-playback").length'),1);
    assert.equal(await glowCount(),1);
    await shot('featured-hover');
    await click('document.querySelector("#hero-example .card-open")');await settled();
    assert.equal(await evaluate('document.querySelectorAll(".example-playback").length'),0);
    assert.equal(await evaluate('shaderEditor.getProject().name'),'Aurora ribbons');
    checks.push('featured card fills the original 330/300/260px layout, shares poster and playback, and opens the example');
    checks.push('gallery cards animate one box shadow and one GPU preview, stop on leave and respect reduced motion');
    checks.push('3D tilt tracks both axes, keeps hit areas and GPU sizes stable, and returns to rest');
    await evaluate(`shaderEditor.open(${JSON.stringify(project)})`);await settled();
    await evaluate(`window.__workbench={canvas:document.getElementById('shader-canvas'),editor:document.querySelector('#code-editor .cm-editor'),ratio:document.getElementById('preview-split').getAttribute('ratio'),layout:localStorage.getItem('haiyue.shader-editor.layout.v1'),source:shaderEditor.getProject().passes.find(p=>p.id==='image').code}`);
    await tap('compile');await settled();
    await evaluate("document.querySelector('#code-editor .cm-content').focus()");
    await pressKey('Enter',{modifiers:['Control']});await settled();
    checks.push('code-header Run and Ctrl+Enter compile and render on the GPU');

    for(let i=0;i<3;i++){
      await tap('toggle-channels');
      assert.equal(await evaluate('document.getElementById("toggle-channels").getAttribute("aria-expanded")'), 'false');
      assert.equal(await evaluate('document.querySelector(".texture-section").hidden'),true);
      assert.equal(await evaluate('document.getElementById("preview-split").getAttribute("ratio")'),'1');
      if(i===0)await shot('preview-expanded');
      await tap('toggle-channels');
      assert.equal(await evaluate('document.getElementById("preview-split").getAttribute("ratio")===__workbench.ratio'),true);
    }
    const retained=await evaluate(`({canvas:__workbench.canvas===document.getElementById('shader-canvas'),editor:__workbench.editor===document.querySelector('#code-editor .cm-editor'),code:__workbench.source===shaderEditor.getProject().passes.find(p=>p.id==='image').code,layout:__workbench.layout===localStorage.getItem('haiyue.shader-editor.layout.v1'),mounts:shaderEditor.getSharedUI()})`);
    assert.equal(retained.canvas,true);assert.equal(retained.editor,true);assert.equal(retained.code,true);assert.equal(retained.layout,true);
    assert.equal(retained.mounts.surfaceMounts,1);assert.equal(retained.mounts.editorMounts,1);
    checks.push('channel collapse restores split ratio without replacing canvas/editor, changing source or persisting a collapsed ratio');

    await tap('code-options');
    assert.equal(await evaluate('document.getElementById("workbench-compiler").matches(":popover-open")'),true);
    await click('document.getElementById("detect-language").shadowRoot.querySelector("label")');
    assert.equal(await evaluate('document.getElementById("detect-language").checked'),false);
    await click('document.getElementById("detect-language").shadowRoot.querySelector("label")');
    await click('document.getElementById("auto-run").shadowRoot.querySelector("label")');await settled();
    assert.equal(await evaluate('document.getElementById("auto-run").checked'),true);
    await click('document.getElementById("auto-run").shadowRoot.querySelector("label")');
    await escape();
    assert.equal(await evaluate('document.getElementById("workbench-compiler").matches(":popover-open")'),false,'Escape closes compiler options');
    assert.equal(await evaluate('document.getElementById("code-options").getAttribute("aria-expanded")'),'false');
    checks.push('compiler options retain language detection and auto-run; Escape dismisses the popover');

    await tap('quick-parameters');await waitFor(()=>evaluate('document.getElementById("parameters-dialog")?.open'),'direct parameters');
    await click('document.querySelector("#parameters-dialog header button")');
    await tap('quick-export');await shot('export-menu');
    assert.equal(await evaluate('document.querySelector("#workbench-export #quick-export-hya span").textContent'),'导出 HYA 素材');
    await tap('quick-export-hya');
    await waitFor(()=>evaluate('document.getElementById("hya-export")?.open'),'direct HYA export');
    assert.equal(await evaluate('!!document.getElementById("hya-export-unlimited")'),true);
    await click('document.querySelector("#hya-export header button")');
    await tap('code-options');await tap('quick-export');
    assert.equal(await evaluate('document.getElementById("workbench-compiler").matches(":popover-open")'),false,'opening export dismisses compiler options');
    await escape();
    checks.push('parameters and HYA export are directly reachable; HYA includes unlimited playback; opening another popover dismisses the first');

    for(const [width,height] of [[1440,900],[1024,768],[768,1024],[390,844],[360,800],[320,740]]){
      await cdp.call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<800});
      await evaluate('window.scrollTo(0,0)');await nextPaint();
      const layout=await evaluate(`(()=>{const box=id=>{const r=document.getElementById(id).getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};};return {page:document.documentElement.scrollWidth,viewport:innerWidth,height:innerHeight,bottom:document.getElementById('workspace-split').getBoundingClientRect().bottom,controls:['back-gallery','quick-parameters','quick-export','product-menu'].map(box),name:document.querySelector('[data-hy-key="/shader-project/name/field"]').getBoundingClientRect().toJSON(),run:box('compile')};})()`);
      assert.ok(layout.page<=width+1,`${width}px horizontal overflow: ${JSON.stringify(layout)}`);
      await checkIcons({'#help-button':'info','#settings-button':'settings'});
      assert.ok(await evaluate('document.querySelector(".brand strong").getBoundingClientRect().width>0'));
      for(const r of layout.controls)assert.ok(r.left>=0 && r.right<=width && r.width>=32,JSON.stringify(layout));
      assert.ok(layout.name.width>=150,`${width}px project name has room`);
      assert.ok(layout.run.left>=0&&layout.run.right<=width,`${width}px run button visible horizontally`);
      if(width===1440)assert.ok(layout.bottom<=height+1,'desktop workspace fits viewport');
      if(width===390){
        assert.ok(Math.abs(layout.name.top-layout.controls[0].top)<20,'mobile back and name share one row');
        await shot('editor-mobile');await evaluate('document.querySelector(".code-column").scrollIntoView({block:"start"})');await shot('code-mobile');
        await tap('code-options');
        const panel=await evaluate('document.getElementById("workbench-compiler").getBoundingClientRect().toJSON()');
        assert.ok(panel.left>=0&&panel.right<=width&&panel.top>=0&&panel.bottom<=height,'mobile options stay in viewport');
        await escape();
      }
    }
    checks.push('1440, 1024, 768, 390, 360 and 320px layouts retain visible controls, a usable name field and no horizontal overflow');
    await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
    await evaluate('window.scrollTo(0,0)');await shot('editor');
    for(const [locale,expected] of [['en','Compile options'],['ja','コンパイル設定'],['zh-CN','编译选项']]){
      await tap('settings-button');
      await evaluate(`(()=>{const s=document.getElementById('settings-locale').shadowRoot.querySelector('select');s.value=${JSON.stringify(locale)};s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
      assert.equal(await evaluate('document.getElementById("code-options").textContent'),expected);
      await tap('settings-close');
      const label=await evaluate('document.querySelector("#examples .card-open").getAttribute("aria-label")');
      assert.match(label,locale==='ja'?/を開く$/:locale==='en'?/^Open /:/^打开 /);
    }
    await checkIcons({'#compile':'play','#quick-export':'chevron-down','#product-menu':'more-horizontal','#undo-source':'undo','#redo-source':'redo','#capture':'download','#fullscreen':'expand','#add-pass':'plus'});
    checks.push('Haiyue toolbar icons render after Chinese, English and Japanese locale changes');

    await click('document.querySelector(\'[data-hy-key="/shader-project/actions/save"]\')');
    const toast = 'document.querySelector("hy-toast")';
    await waitFor(()=>evaluate(toast+'.shadowRoot.querySelector(\'[data-type="success"] [part="message"]\')?.textContent==="作品已保存"'),'save success toast');
    await waitFor(()=>evaluate(toast+'.size===0'),'save toast auto-dismiss');
    checks.push('clicking Save shows a temporary success toast');
    await tap('nav-gallery');
    const saved=selector=>`document.querySelector("#saved-projects ${selector}")`;
    const more=saved('.card-more'),menu=saved('.card-menu'),favorite=saved('[data-action=favorite]');
    await waitFor(()=>evaluate(saved('img')+'?.naturalWidth>0'),'saved poster',10000);
    const search=el('gallery-search');
    assert.ok(await evaluate(search+'.matches("hy-input:defined[type=search]")'));
    await evaluate(search+'.scrollIntoView({block:"center"})');await nextPaint();
    await click(search+'.shadowRoot.querySelector("[part=search-button]")');
    assert.equal(await evaluate(search+'.shadowRoot.activeElement?.type'),'search');
    await cdp.call('Input.insertText',{text:'no-matching-project'});
    assert.equal(await evaluate('document.getElementById("saved-projects").childElementCount'),0);
    await click(search+'.shadowRoot.querySelector("[part=clear-button]")');
    assert.equal(await evaluate(search+'.value'),'');
    await waitFor(()=>evaluate(saved('img')+'?.naturalWidth>0'),'clearing search restores saved poster');
    await shot('gallery-search');
    checks.push('Haiyue search filters projects as typed and restores them on clear');
    await evaluate(saved('.card-open')+'.scrollIntoView({block:"center"})');await nextPaint();
    const savedRect=await evaluate(saved('.card-open')+'.getBoundingClientRect().toJSON()');
    const poster=await evaluate(saved('img')+'.getBoundingClientRect().toJSON()');
    assert.equal(poster.width,savedRect.width);assert.equal(poster.height,savedRect.height);
    assert.equal(await evaluate(menu+'.matches(":popover-open")'),false);
    await move(savedRect.x+savedRect.width/2,savedRect.y+savedRect.height/2);
    await waitFor(()=>evaluate('!!'+saved('canvas.ready')),'saved shader plays on hover',10000);
    assert.equal(await evaluate('!!document.querySelector("#saved-projects > shader-gallery-card:defined canvas.ready")'),true);
    assert.equal(await glowCount(),1);
    const savedShot=async name=>{
      const clip=await evaluate(`(()=>{const r=${saved('.shader-card')}.getBoundingClientRect();return {x:r.left+scrollX-18,y:r.top+scrollY-18,width:r.width+36,height:r.height+84,scale:1};})()`);
      const result=await cdp.call('Page.captureScreenshot',{format:'png',clip,captureBeyondViewport:false});
      writeFileSync(resolve(out,name+'.png'),Buffer.from(result.result.data,'base64'));
    };
    await savedShot('saved-preview');
    await click(more);await nextPaint();
    assert.equal(await evaluate('!!'+saved('canvas')),false);
    assert.equal(await evaluate(menu+'.matches(":popover-open")'),true);
    assert.equal(await glowCount(),0);
    assert.deepEqual(await evaluate(`[...${menu}.children].map(el=>el.textContent)`),['收藏','复制','投稿','删除']);
    await checkIcons({'.card-more':'more-horizontal','.card-menu [data-action=favorite]':'star','.card-menu [data-action=copy]':'copy','.card-menu [data-action=contribute]':'upload','.card-menu [data-action=delete]':'trash'});
    await savedShot('saved-menu');
    await escape();
    assert.equal(await evaluate(more+'.ariaExpanded'),'false');
    await click(more);await click(favorite);
    await waitFor(()=>evaluate(favorite+'.textContent==="取消收藏"'),'saved favorite toggled',5000);
    assert.equal(await evaluate('shaderEditor.getProject().library?.favorite'),true);
    await tap('nav-editor');await evaluate('shaderEditor.save()');await tap('nav-gallery');
    await waitFor(()=>evaluate(favorite+'.textContent==="取消收藏"'),'favorite survives editor save');
    await evaluate(more+'.scrollIntoView({block:"center"})');await nextPaint();
    await click(more);await click(favorite);
    await waitFor(()=>evaluate(favorite+'.textContent==="收藏"'),'saved favorite removed',5000);
    assert.equal(await evaluate('location.hash'),'#gallery');
    await cdp.call('Emulation.setDeviceMetricsOverride',{width:360,height:740,deviceScaleFactor:1,mobile:true});
    await evaluate(more+'.scrollIntoView({block:"center"})');await nextPaint();await click(more);await nextPaint();
    const menuBox=await evaluate(menu+'.getBoundingClientRect().toJSON()');
    assert.ok(menuBox.width>0&&menuBox.left>=0&&menuBox.right<=360&&menuBox.top>=0&&menuBox.bottom<=740,'saved menu fits mobile viewport');
    await shot('saved-mobile');await escape();
    await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
    checks.push('saved projects play on hover, show full-bleed art and a compact menu, dismiss on Escape and toggle favorites without opening the editor');
    assert.equal(await evaluate('document.querySelector(".library-filter-disclosure").open'),false);
    await evaluate('document.querySelector(".library-filter-disclosure summary").scrollIntoView({block:"center"})');await nextPaint();
    await click('document.querySelector(".library-filter-disclosure summary")');
    assert.equal(await evaluate('document.querySelector(".library-filter-disclosure").open'),true);
    await evaluate(`(()=>{const f=document.querySelector('.library-filters input');f.value='unmatched-folder';f.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    assert.equal(await evaluate('document.querySelectorAll("#saved-projects .shader-card").length'),0);
    checks.push('library filters are collapsed initially and still filter saved projects when opened');

    await evaluate(`location.hash=${JSON.stringify('#view/'+encodeShare(project))}`);
    await waitFor(()=>evaluate('document.body.classList.contains("readonly-player")'),'read-only player');await nextPaint();
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".workbench-actions")).display'),'none');
    assert.equal(await evaluate('getComputedStyle(document.getElementById("toggle-channels")).display'),'none');
    await shot('readonly-player');checks.push('shared read-only player hides editing actions and retains full preview');
    assertNoBrowserErrors();return {status:'passed',checks,retained};
  }});
writeFileSync(resolve(out,'report.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify({out,status:'passed',checks:report.checks},null,2));
