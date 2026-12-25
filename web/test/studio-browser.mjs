import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { runEditorBrowserScenario } from '../../scripts/editor-e2e/browserDriver.mjs';
import { createProject } from '../dist/model.js';
const root = resolve(import.meta.dirname, '../..'),
  out = resolve(root, 'artifacts/studio', String(Date.now()));
mkdirSync(out, { recursive: true });
const p = createProject('studio');
p.passes[0].enabled = true;
p.passes[0].code = 'fn mainImage(p:vec2f)->vec4f{return vec4f(-2.,3.,iTime,1.);}';
p.passes[4].channels[0] = { kind: 'buffer', pass: 'buffer-a' };
p.passes[4].channels[1] = { kind: 'builtin', texture: 'noise-small' };
p.passes[4].sampling = [null, { filter: 'linear', wrap: 'mirror-repeat', lod: 1 }, null, null];
p.passes[4].code =
  '// @slider Speed 0 2 1\nfn mainImage(p:vec2f)->vec4f{return vec4f(iParams[0].x,channel1(p/iResolution.xy).x,iGyro.x+audioFFT(0.5)+audioWave(0.5)+iAudioBands.y,0.5);}';
await runEditorBrowserScenario({
  root,
  route: 'web/app-dist/index.html#editor',
  downloadDirectory: out,
  failureScreenshotPath: resolve(out, 'failure.png'),
  timeoutMs: 180000,
  readinessExpression:
    'window.shaderEditor?.getStatus()?.ready && shaderEditor.getApplicationState().compile.status==="ready"',
  scenario: async ({ evaluate, waitFor, nextPaint, assertNoBrowserErrors }) => {
    const tap = (id) => evaluate(`document.getElementById("${id}").click()`);
    const open = async (id) => {
      await tap('product-menu');
      await tap(id);
      // Some tools are lazy-loaded and can mount after the next paint.
      await waitFor(() => evaluate("!!document.querySelector('dialog.product-drawer[open][id]')"), id);
      await nextPaint();
    };
    const close = async () => {
      await evaluate('document.querySelector("dialog[open]").close()');
      await waitFor(() => evaluate("!document.querySelector('dialog.product-drawer')"), 'tool closed');
      await nextPaint();
    };
    await evaluate('shaderEditor.open(' + JSON.stringify(p) + ')');
    assert.equal(await evaluate('shaderEditor.getProject().parameters?.[0]?.name'), 'Speed');
    await open('input-button');
    assert.equal(await evaluate("document.querySelectorAll('#input-lab .gyro-cube b').length"), 6);
    await evaluate("document.querySelector('#input-lab input[type=checkbox]').click()");
    await close();
    await open('resources-button');
    assert.ok(await evaluate("document.querySelector('#resource-panel input[type=file]')!==null"));
    await close();
    await open('parameters-button');
    await evaluate("document.querySelector('#parameters-dialog header .secondary').click()");
    await nextPaint();
    await nextPaint();
    assert.ok(await evaluate("!!document.querySelector('#parameters-dialog.studio-docked[open]')"));
    await close();
    console.log('Input, resources and parameter docking OK');
    await open('search-project');
    await evaluate(
      "(()=>{const q=document.querySelector('#project-search input');q.value='mainImage';q.dispatchEvent(new Event('input'));})()",
    );
    assert.equal(await evaluate("document.querySelectorAll('#project-search .studio-results button').length"), 2);
    await close();
    console.log('Project search OK');
    await open('timeline-button');
    await evaluate(
      `(()=>{const x=document.querySelector('#timeline-dialog input[type=range]');x.value=1.5;x.dispatchEvent(new Event('change'));})()`,
    );
    await waitFor(() => evaluate('Math.abs(shaderEditor.getStatus().time-1.5)<.02'), 'timeline');
    await evaluate(`document.querySelector('#timeline-dialog .parameter-card button').click()`);
    await waitFor(
      () =>
        evaluate(
          'shaderEditor.getProject().parameters[0].keys?.length===1 && shaderEditor.getApplicationState().compile.status==="ready"',
        ),
      'keyframe',
    );
    await close();
    console.log('Timeline OK');
    await open('inspect-button');
    await waitFor(
      () => evaluate('document.querySelector(".pass-thumb canvas")?.dataset.previewState==="ready"'),
      'pass GPU previews',
    );
    await evaluate(
      `(()=>{const s=document.querySelector('#inspection-dialog select');s.value='buffer-a';s.dispatchEvent(new Event('change'));})()`,
    );
    await waitFor(
      () =>
        evaluate(
          `(()=>{document.querySelector('.inspection-image').click();return document.querySelector('#inspection-dialog pre').textContent.includes('float');})()`,
        ),
      'raw pixel',
    );
    assert.ok(await evaluate('document.querySelectorAll(".pass-wires path").length'));
    await close();
    console.log('Inspection OK');
    await tap('quick-export');
    await tap('quick-export-hya');
    await evaluate(
      `document.querySelector('#hya-export-duration').value='1';document.querySelector('#hya-export .product-body button').click()`,
    );
    await waitFor(
      () =>
        evaluate(`new Promise(resolve => requestAnimationFrame(() => {
      const canvas = document.querySelector('#hya-export canvas');
      if (canvas?.width !== 512) return resolve(false);
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.drawImage(canvas, 256, 256, 1, 1, 0, 0, 1, 1);
      const [r, , b, a] = ctx.getImageData(0, 0, 1, 1).data;
      resolve(r >= 245 && b < 5 && Math.abs(a - 128) <= 2);
    }))`),
      'HYA rendered red channel and half alpha',
    );
    await waitFor(
      () => evaluate("document.querySelector('#hya-export').textContent.includes('64×64')"),
      'loop comparison',
    );
    await evaluate("document.querySelector('#hya-export-download + p + button').click()");
    await waitFor(() => readdirSync(out).includes('HYA-cover.png'), 'cover download');
    assert.equal(readFileSync(resolve(out, 'HYA-cover.png')).readUInt32BE(16), 512);
    await close();
    console.log('HYA OK');
    await tap('quick-export');
    await tap('quick-export-image');
    await evaluate(`document.querySelector('#sharing-dialog .product-body button').click()`);
    await waitFor(() => readdirSync(out).includes('studio.png'), 'PNG', 30000);
    const png = readFileSync(resolve(out, 'studio.png'));
    assert.equal(png.readUInt32BE(16), 1920);
    assert.equal(png.readUInt32BE(20), 1080);
    await close();
    console.log('PNG OK');
    await tap('quick-export');
    await tap('quick-export-media');
    // A validation error on frame two may still leave a readable staging buffer.
    // Force a bad row pitch and verify the export is aborted, then retry in place.
    await evaluate(`(() => {
      const dialog = document.querySelector('#sharing-dialog');
      const numbers = dialog.querySelectorAll('input[type=number]');
      numbers[0].value = '1';
      numbers[1].value = '0.03';
      const selects = dialog.querySelectorAll('select');
      selects[1].value = '15';
      selects[2].value = 'SD';
      const proto = GPUCommandEncoder.prototype, original = proto.copyTextureToBuffer;
      let frame = 0;
      proto.copyTextureToBuffer = function(source, destination, size) {
        if (source.texture.format === 'rgba8unorm-srgb' && source.texture.width === 640 && source.texture.height === 360 && ++frame === 2) {
          proto.copyTextureToBuffer = original;
          destination = {...destination, bytesPerRow: 1};
          dialog.dataset.injected = 'true';
        }
        return original.call(this, source, destination, size);
      };
      dialog.querySelector('.product-body button').click();
    })()`);
    await waitFor(
      () =>
        evaluate(`document.querySelector('#sharing-dialog')?.dataset.injected === 'true' &&
      !!document.querySelector('#sharing-dialog .recovery-error').textContent && !document.querySelector('.export-surface')`),
      'GPU error handled and surface released',
      30000,
    );
    assert.ok(!readdirSync(out).some((name) => name.endsWith('.zip')));
    await evaluate(`document.querySelector('#sharing-dialog .product-body button').click()`);
    await waitFor(() => readdirSync(out).includes('studio-frames.zip'), 'sequence retry', 60000);
    const archive = readFileSync(resolve(out, 'studio-frames.zip'));
    const manifest = archive.indexOf('manifest.json') + 'manifest.json'.length;
    const timing = JSON.parse(archive.toString('utf8', manifest, archive.indexOf('}', manifest) + 1));
    assert.deepEqual([timing.requestedStart, timing.startFrame, timing.start], [0.03, 0, 0]);
    console.log('GPU failure recovery and frame timing OK');
    await evaluate(
      `(()=>{const d=document.querySelector('#sharing-dialog');d.querySelector('input[type=number]').value='1';const s=d.querySelectorAll('select');s[1].value='15';s[2].value='HD';d.querySelectorAll('.product-body button')[1].click();})()`,
    );
    await waitFor(() => readdirSync(out).some((v) => /\.(mp4|webm)$/.test(v)), 'video download', 60000);
    const file = readdirSync(out).find((v) => /\.(mp4|webm)$/.test(v));
    const path = '/' + relative(root, resolve(out, file)).replaceAll('\\', '/');
    const meta = await evaluate(
      `(async()=>{const v=document.createElement('video');v.src=${JSON.stringify(path)};await new Promise((ok,fail)=>{v.onloadeddata=ok;v.onerror=fail;});return [v.videoWidth,v.videoHeight,v.duration];})()`,
    );
    assert.deepEqual(meta.slice(0, 2), [1280, 720]);
    console.log('Video OK', meta);
    await close();
    await open('material-button');
    for (const [index, value] of [
      [0, 'cylinder'],
      [1, 'PBR Multi'],
      [1, 'PBR Base'],
      [1, 'PBR Normal'],
      [1, 'PBR Roughness'],
      [0, 'capsule'],
      [1, 'UV Grid'],
      [1, 'Basic'],
    ]) {
      await evaluate(
        `(()=>{const s=document.querySelectorAll('#material-panel select')[${index}];s.value='${value}';s.dispatchEvent(new Event('change'));})()`,
      );
      await nextPaint();
      await nextPaint();
    }
    await evaluate("(()=>{const w=document.querySelectorAll('#material-panel input[type=checkbox]')[1];w.click()})()");
    await nextPaint();
    await nextPaint();
    await close();
    assert.equal(await evaluate('shaderEditor.getStatus().mode'), 'scene');
    assert.equal(await evaluate('document.getElementById("gpu-overlay").hidden'), true);
    await assertNoBrowserErrors();
    console.log('Scene OK');
    await tap('quick-export');
    await tap('quick-export-hya');
    await evaluate("document.querySelector('#hya-export .product-body button:last-child').click()");
    await waitFor(() => readdirSync(out).includes('ShaderLab-HYA.zip'), 'multi-size HYA ZIP');
    const batch = readFileSync(resolve(out, 'ShaderLab-HYA.zip'));
    for (const n of [512, 1024, 2048]) assert.ok(batch.includes(n + 'x' + n + '-'));
    await close();
    await assertNoBrowserErrors();
    console.log('Batch export OK');
    const translated = createProject('source worker');
    translated.editorLanguages = { image: 'glsl' };
    translated.passes[4].glsl = 'void mainImage(out vec4 c,in vec2 p){c=vec4(iAudioBands+vec3(audioFFT(0.2)),1.);}';
    await evaluate('shaderEditor.open(' + JSON.stringify(translated) + ')');
    await waitFor(
      () => evaluate('shaderEditor.getApplicationState().compile.status==="ready"'),
      'source worker GLSL with audio',
    );
    await assertNoBrowserErrors();
    return { ok: true };
  },
});
