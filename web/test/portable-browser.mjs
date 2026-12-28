import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { runEditorBrowserScenario } from '../../scripts/editor-e2e/browserDriver.mjs';
const root = resolve(import.meta.dirname, '../..');
mkdirSync(resolve(root, 'artifacts'), { recursive: true });
const out = mkdtempSync(resolve(root, 'artifacts/portable-'));
const report = await runEditorBrowserScenario({
  root,
  downloadDirectory: out,
  route: 'web/app-dist/index.html#editor',
  timeoutMs: 45000,
  failureScreenshotPath: resolve(out, 'failure.png'),
  readinessExpression:
    'document.querySelector("#app")?.getAttribute("aria-busy")==="false" && shaderEditor.getStatus()?.ready',
  scenario: async ({ evaluate, click, cdp, waitFor, setFileInputFiles, assertNoBrowserErrors }) => {
    const id = await evaluate('shaderEditor.getProject().id');
    const tap = (id) => click('document.getElementById(' + JSON.stringify(id) + ')');
    await tap('quick-export');
    await tap('quick-export-mobile');
    const download = () => readdirSync(out).find((s) => s.endsWith('.hybackup'));
    await waitFor(() => !!download(), 'App project download');
    let count = 0;
    const off = cdp.on('Page.javascriptDialogOpening', () => {
      count++;
      void cdp.call('Page.handleJavaScriptDialog', { accept: true });
    });
    try {
      await setFileInputFiles('#project-input', [resolve(out, download())]);
      await waitFor(
        () => evaluate('document.getElementById("notice-text").textContent.includes("已恢复 1 条记录")'),
        'imported App backup',
      );
      assert.equal(count, 1);
      assert.equal(await evaluate('shaderEditor.getProject().id'), id);
      await assertNoBrowserErrors();
      return { exported: true, imported: true, preserved: true };
    } finally {
      off();
    }
  },
});
console.log(report);
