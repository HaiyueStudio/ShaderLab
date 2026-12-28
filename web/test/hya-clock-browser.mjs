import { runEditorBrowserScenario } from '../../scripts/editor-e2e/browserDriver.mjs';
import { courseProject } from '../dist/guidedProjects.js';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '../..'),
  out = resolve(root, 'artifacts/hya-frame-check', String(Date.now()));
mkdirSync(out, { recursive: true });
await runEditorBrowserScenario({
  root,
  route: 'web/app-dist/index.html#editor',
  downloadDirectory: out,
  timeoutMs: 25000,
  readinessExpression: 'window.shaderEditor?.getStatus()?.ready',
  scenario: async ({ evaluate, waitFor, nextPaint, assertNoBrowserErrors }) => {
    for (const kind of ['static', 'frame', 'feedback']) {
      const p = courseProject(kind === 'feedback' ? 6 : 8);
      p.name = kind;
      p.passes[4].code =
        'fn mainImage(p:vec2f)->vec4f{return vec4f(vec3f(' +
        (kind === 'static' ? '0.3' : kind === 'frame' ? 'f32(iFrame)/100.0' : 'channel0(p/iResolution.xy).r') +
        '),1.0);}';
      if (kind === 'feedback')
        p.passes[0].code = 'fn mainImage(p:vec2f)->vec4f{return vec4f(vec3f(channel0(p/iResolution.xy).r+0.01),1.0);}';
      await evaluate('shaderEditor.open(' + JSON.stringify(p) + ')');
      await nextPaint();
      await evaluate(
        `(()=>{document.getElementById("quick-export").click();document.getElementById("quick-export-hya").click()})()`,
      );
      await nextPaint();
      await evaluate(
        `(()=>{for(const key of ['width','height'])document.querySelector('#hya-export-'+key).value='96';document.querySelector('#hya-export-duration').value='1';document.querySelector('#hya-export-unlimited').checked=false;document.getElementById('hya-check').click()})()`,
      );
      const name = await waitFor(
        () => readdirSync(out).find((n) => n.startsWith(kind) && n.endsWith('.json')),
        'comparison ' + kind,
      );
      const t = JSON.parse(readFileSync(resolve(out, name), 'utf8'));
      if (t.results.length !== 5 || t.results.some((r) => r.changed || r.max > (kind === 'feedback' ? 1 : 0)))
        throw Error(kind + JSON.stringify(t.results));
      console.log(kind, t.results);
      await evaluate('document.querySelector("dialog[open]").close()');
      await nextPaint();
    }
    assertNoBrowserErrors();
  },
});
