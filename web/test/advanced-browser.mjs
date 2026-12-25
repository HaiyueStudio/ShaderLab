import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runEditorBrowserScenario } from '../../scripts/editor-e2e/browserDriver.mjs';
import { createProject } from '../dist/model.js';
const root = resolve(import.meta.dirname, '../..'),
  out = resolve(root, 'artifacts/advanced', String(Date.now()));
mkdirSync(out, { recursive: true });
const p = createProject('Advanced');
p.common = '// split';
p.parameters = [
  {
    slot: 0,
    name: 'Weight',
    kind: 'float',
    value: 0,
    initial: 0,
    min: 0,
    max: 1,
    step: 0.01,
    keys: [
      { time: 0, value: 0, ease: 'bezier', curve: [0.25, 0.15, 0.7, 0.9] },
      { time: 1, value: 1 },
    ],
  },
];
p.passes[4].code = 'fn mainImage(p:vec2f)->vec4f{return vec4f(iParams[0].x,.9,.2,1.);}';
p.sound.enabled = true;
p.sound.code = 'fn mainSound(sampleIndex:i32,time:f32)->vec2f{return vec2f(0.);}';
await runEditorBrowserScenario({
  root,
  route: 'web/app-dist/index.html#editor',
  downloadDirectory: out,
  failureScreenshotPath: resolve(out, 'failure.png'),
  timeoutMs: 85000,
  readinessExpression: 'window.shaderEditor?.getStatus()?.ready',
  scenario: async ({ evaluate, waitFor, nextPaint, assertNoBrowserErrors }) => {
    const tap = (id) => evaluate('document.getElementById(' + JSON.stringify(id) + ').click()');
    const until = (query, name) => waitFor(() => evaluate(query), name);
    const close = async () => {
      await evaluate('document.querySelector("dialog[open]").close()');
      await nextPaint();
    };
    const press = async (name) => {
      await evaluate(
        'Array.from(document.querySelectorAll("dialog[open] button")).find(b=>b.textContent.includes(' +
          JSON.stringify(name) +
          ')).click()',
      );
      await nextPaint();
    };
    await evaluate('shaderEditor.open(' + JSON.stringify(p) + ')');
    assert.equal(await evaluate('shaderEditor.getApplicationState().compile.status'), 'ready');
    await tap('commands');
    await press('分屏编辑 Common');
    await until("document.querySelector('.side-code .cm-content')?.clientWidth>40", 'split pane');
    assert.ok(await evaluate("document.querySelector('#code-editor').clientWidth>40"));
    await evaluate("document.querySelector('.side-code button').click()");
    console.log('Split and animated shader OK');
    await tap('product-menu');
    await tap('material-button');
    await until("!!document.querySelector('#material-panel')", 'scene');
    await evaluate(
      `(()=>{for(const v of ['compare','Studio']){const s=[...document.querySelectorAll('#material-panel select')].find(s=>[...s.options].some(o=>o.value===v));s.value=v;s.dispatchEvent(new Event('change'))}})()`,
    );
    await press('在本机记住');
    await until(
      "document.querySelector('#material-panel .recovery-error').textContent.includes('已在本机')",
      'scene saved',
    );
    await press('场景截图');
    const file = (ext) => readdirSync(out).find((x) => x.endsWith(ext));
    await waitFor(() => !!file('.png'), 'screenshot');
    const png = readFileSync(resolve(out, file('.png')));
    assert.ok(
      await evaluate(
        `(async()=>{const img=new Image();img.src='data:image/png;base64,${png.toString('base64')}';await img.decode();const ctx=document.createElement('canvas').getContext('2d');ctx.drawImage(img,0,0,96,48);return new Set(new Uint32Array(ctx.getImageData(0,0,96,48).data.buffer)).size>4})()`,
      ),
      'nonblank scene screenshot',
    );
    await close();
    console.log('Comparison scene and HDR OK');
    await tap('quick-export');
    await tap('quick-export-media');
    await until("!!document.querySelector('#sharing-dialog')", 'sharing');
    await evaluate(
      `(()=>{const d=document.querySelector('#sharing-dialog');d.querySelector('input[type=number]').value='0.6';const s=d.querySelectorAll('select');s[1].value='15';s[2].value='SD';s[3].value='Sound'})()`,
    );
    await press('+ WebM');
    await press('依次导出');
    await waitFor(() => !!file('.webm'), 'queued AV', 45000);
    const bytes = readFileSync(resolve(out, file('.webm')));
    assert.ok(bytes.includes('A_OPUS') && bytes.includes('V_VP8'));
    const info = await evaluate(
      `(async()=>{const v=document.createElement('video');v.muted=true;v.src='data:video/webm;base64,${bytes.toString('base64')}';await v.play();return [v.videoWidth,v.duration,v.webkitAudioDecodedByteCount]})()`,
    );
    assert.equal(info[0], 640);
    assert.ok(Math.abs(info[1] - 0.6) < 0.02);
    console.log('Queued WebM + Opus OK', info);
    await close();
    await tap('quick-export');
    await tap('quick-export-image');
    await until("!!document.querySelector('#sharing-dialog')", 'PNG queue');
    for (const width of [48, 80]) {
      await evaluate("document.querySelector('#sharing-dialog input[type=number]').value=" + width);
      await press('+ PNG');
    }
    // Mutate the document via IPC while the second PNG is being encoded.
    await evaluate(`(()=>{
      const encode=HTMLCanvasElement.prototype.toBlob
      HTMLCanvasElement.prototype.toBlob=function(callback,...args){
        if(this.width!==80)return encode.call(this,callback,...args)
        HTMLCanvasElement.prototype.toBlob=encode
        return encode.call(this,async blob=>{
          const d=haiyueEditor.listDocuments().documents[0]
          const r=await haiyueEditor.execute({apiVersion:'1',requestId:crypto.randomUUID(),documentId:d.identity.id,expectedRevision:d.revision,operation:'shader.source.set',params:{pass:'image',language:'wgsl',code:'fn mainImage(p:vec2f)->vec4f{return vec4f(1.,0.,0.,1.);}'}})
          window.mutation=r.status;callback(blob)
        },...args)
      }
    })()`);
    await press('依次导出');
    await until(
      "window.mutation==='completed'&&document.querySelector('#sharing-dialog .recovery-error').textContent.includes('已暂停')",
      'queue protected',
    );
    assert.equal(await evaluate("document.querySelectorAll('#sharing-dialog ol li').length"), 1);
    assert.equal(fileByWidth(80), false);
    await press('继续导出原版本');
    await waitFor(() => !!fileByWidth(48) && !!fileByWidth(80), 'both PNGs');
    function fileByWidth(width) {
      return readdirSync(out).some((name) => name.includes('-' + width + 'x') && name.endsWith('.png'));
    }
    await until("!document.querySelector('#sharing-dialog ol li')", 'PNG queue drained');
    const second = readFileSync(
      resolve(
        out,
        readdirSync(out).find((name) => name.includes('-80x') && name.endsWith('.png')),
      ),
    );
    const green = await evaluate(
      `(async()=>{const img=new Image();img.src='data:image/png;base64,${second.toString('base64')}';await img.decode();const ctx=document.createElement('canvas').getContext('2d');ctx.drawImage(img,0,0);return ctx.getImageData(1,1,1,1).data[1]})()`,
    );
    assert.ok(green > 100, 'resumed PNG uses the original shader');
    console.log('PNG queue revision guard and resume OK');
    await close();
    const texture = createProject('Texture');
    texture.assets = [
      { id: 'clip', name: 'clip.webm', kind: 'video', dataUrl: 'data:video/webm;base64,' + bytes.toString('base64') },
    ];
    texture.passes[4].channels[0] = { kind: 'video', assetId: 'clip' };
    texture.passes[4].code = 'fn mainImage(p:vec2f)->vec4f{return channel0(p/iResolution.xy);}';
    await evaluate('shaderEditor.open(' + JSON.stringify(texture) + ')');
    await tap('quick-export');
    await tap('quick-export-media');
    await until("!!document.querySelector('#sharing-dialog')", 'frame export');
    await evaluate(
      `(()=>{const d=document.querySelector('#sharing-dialog');d.querySelector('input[type=number]').value='0.4';const s=d.querySelectorAll('select');s[1].value='15';s[2].value='SD'})()`,
    );
    await press('导出 PNG 序列 ZIP');
    await waitFor(() => !!file('-frames.zip'), 'seekable video texture', 40000);
    const frames = readFileSync(resolve(out, file('-frames.zip')));
    assert.ok(frames.includes('frame-0005.png'));
    console.log('Video texture frame sequence OK');
    await close();
    await assertNoBrowserErrors();
  },
});
