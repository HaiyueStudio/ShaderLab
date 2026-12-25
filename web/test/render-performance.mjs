import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { compilerWasm } from '../compiler-assets.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runEditorBrowserScenario } from '../../scripts/editor-e2e/browserDriver.mjs';

const root = resolve(import.meta.dirname, '../..');
const out = resolve(root, 'web/artifacts/render-performance');
mkdirSync(out, { recursive: true });
await build({
  stdin: {
    resolveDir: root,
    contents: `
import {ShaderRuntime} from './web/dist/runtime.js';
import {createProject} from './web/dist/model.js';
window.measure = (async()=>{
  const canvas = document.body.appendChild(document.createElement('canvas'));
  canvas.width = canvas.height = 512;
  const runtime = new ShaderRuntime(canvas,'manual');
  const counts = { passes:0, textures:0, decodes:0, writes:0, submissions:0 };
  const watch = (obj,name,key,match=()=>true)=>{
    const original=obj[name];
    obj[name]=function(...args){if(match(...args)) counts[key]++;return original.apply(this,args);};
  };
  const reset = ()=>{for(const k in counts)counts[k]=0;};
  try{
    watch(GPUQueue.prototype,'writeBuffer','writes');
    watch(GPUQueue.prototype,'submit','submissions');
    await runtime.initialize();
    runtime.setVisible(false);
    runtime.setExportSize({width:512,height:512});
    const device=runtime.engine.device;
    watch(GPUCommandEncoder.prototype,'beginRenderPass','passes',d=>d.label?.startsWith('ShaderEditor.'));
    watch(runtime,'texture','textures');
    watch(window,'createImageBitmap','decodes');

    const source=document.createElement('canvas');
    source.width=source.height=512;
    const ctx=source.getContext('2d');
    ctx.fillStyle='#4080c0';ctx.fillRect(0,0,512,512);
    const p=createProject('perf');
    p.assets=[{id:'source',name:'Source',kind:'image',dataUrl:source.toDataURL()}];
    for(const [i,pass] of p.passes.entries()){
      pass.enabled=true;
      pass.channels[0]=i?{kind:'buffer',pass:p.passes[i-1].id}:{kind:'image',assetId:'source'};
      pass.code='fn mainImage(p:vec2f)->vec4f{let c=channel0(p/iResolution.xy);return '+(i===3?'vec4f(c.rg,fract(iTime),1.0)':'c')+';}';
    }
    const compile=async()=>{runtime.commit(await runtime.prepare(p));runtime.render(1/60,true);};
    await compile();
    runtime.render(1/60,true);
    await device.queue.onSubmittedWorkDone();
    reset();
    const times=[];
    for(let batch=0;batch<3;batch++){
      const start=performance.now();
      for(let i=0;i<12;i++)runtime.render(1/60,true);
      await device.queue.onSubmittedWorkDone();
      times.push(performance.now()-start);
    }
    const steady={...counts,medianMs:times.sort((a,b)=>a-b)[1],bytes:runtime.textureBytes,format:runtime.status().bufferFormat};
    const pixel=Array.from((await runtime.readImage()).pixels.slice(0,4));
    reset();
    const start=performance.now();
    for(let i=0;i<3;i++){
      p.passes[4].code+=' // edit';
      await compile();
    }
    await device.queue.onSubmittedWorkDone();
    const edits={...counts,ms:performance.now()-start};
    reset();
    await runtime.readImage();
    const staging=runtime.staging;
    for(let i=0;i<8;i++)await runtime.readImage();
    const reused=!!staging&&runtime.staging===staging;

    // A rejected edit must not destroy the texture still displayed by the old shader.
    const discarded=await runtime.prepare(p);
    runtime.releasePrepared(discarded);
    runtime.reset();
    runtime.render(1/60,true);
    const retained=Array.from((await runtime.readImage()).pixels.slice(0,4));

    // Invalidate on changed content, even if the asset id is unchanged.
    ctx.fillStyle='#c08040';ctx.fillRect(0,0,512,512);
    p.assets[0].dataUrl=source.toDataURL();
    reset();
    await compile();
    const changed=Array.from((await runtime.readImage()).pixels.slice(0,4));
    const decodes=counts.decodes;
    reset();
    runtime.render(1/60);
    const presented=counts.submissions;
    runtime.setPlaying(false);
    reset();
    for(let i=0;i<12;i++)runtime.render(1/60);
    const paused=counts.submissions;
    await device.queue.onSubmittedWorkDone();
    runtime.assertReady();
    return {steady,pixel,edits,reused,retained,changed,decodes,presented,paused};
  }finally{await runtime.dispose();}
})();`,
  },
  outfile: resolve(out, 'probe.js'),
  bundle: true,
  format: 'esm',
  alias: compilerWasm,
  loader: { '.wasm': 'file' },
  external: ['node:module'],
});
writeFileSync(
  resolve(out, 'index.html'),
  '<!doctype html><meta charset="utf-8"><script type="module" src="./probe.js"></script>',
);
const report = await runEditorBrowserScenario({
  root,
  route: 'web/artifacts/render-performance/index.html',
  downloadDirectory: out,
  readinessExpression: 'Boolean(window.measure)',
  scenario: async ({ evaluate, assertNoBrowserErrors }) => {
    const result = await evaluate('window.measure');
    await assertNoBrowserErrors();
    return result;
  },
});
console.log(JSON.stringify(report, null, 2));
writeFileSync(resolve(out, 'report.json'), JSON.stringify(report, null, 2));
assert.ok(report.pixel.every((v, i) => Math.abs(v - [64, 128, 157, 255][i]) <= 1));

// Assert work counts and pixels instead of hardware-dependent timing thresholds.
assert.equal(report.steady.passes, 72);
assert.equal(report.steady.writes, 72);
const bytesPerBufferPixel = report.steady.format === 'rgba32float' ? 16 : 8;
assert.ok(report.steady.bytes <= 512 * 512 * (4 + 4 * bytesPerBufferPixel + (4 * 4) / 3) + 1);
assert.equal(report.edits.textures, 0);
assert.equal(report.edits.decodes, 0);
assert.equal(report.reused, true);
assert.deepEqual(report.retained, [64, 128, 0, 255]);
assert.deepEqual(report.changed, [192, 128, 0, 255]);
assert.equal(report.decodes, 1);
assert.equal(report.presented, 1);
assert.equal(report.paused, 0);
