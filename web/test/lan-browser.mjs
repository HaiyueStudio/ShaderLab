import { runEditorBrowserScenario } from '../../scripts/editor-e2e/browserDriver.mjs';
import { relay } from '../../scripts/lan-preview.mjs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const root = resolve(import.meta.dirname, '../..');
const server = relay({ addresses: ['127.0.0.1'] });
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
try {
  const origin = 'http://127.0.0.1:' + server.address().port;
  await runEditorBrowserScenario({
    root,
    route: 'web/app-dist/index.html#editor',
    downloadDirectory: resolve(root, 'artifacts'),
    timeoutMs: 65000,
    readinessExpression: 'window.shaderEditor?.getStatus()?.ready',
    scenario: async ({ cdp, evaluate, waitFor, assertNoBrowserErrors }) => {
      const until = (expr, name) => waitFor(() => evaluate(expr).catch(() => false), name);
      await cdp.call('Page.navigate', { url: origin + '/#editor' });
      await until(
        'location.origin===' + JSON.stringify(origin) + '&&window.shaderEditor?.getStatus()?.ready',
        'local preview host',
      );
      await evaluate("document.querySelector('#product-menu').click()");
      await until("!!document.querySelector('#lan-button')", 'LAN command');
      await evaluate("document.querySelector('#lan-button').click()");
      await until(
        "document.querySelector('dialog[open] img')?.naturalWidth>0&&document.querySelector('dialog[open] pre')?.textContent.includes('FPS')",
        'QR and shared frame',
      );
      const frame = await evaluate(
        "(()=>{const c=document.createElement('canvas');c.width=128;c.height=64;const g=c.getContext('2d');g.fillStyle='#ff0000';g.fillRect(0,0,128,64);return c.toDataURL('image/jpeg')})()",
      );
      console.log('Local editor, QR and image upload OK');
      await evaluate("document.querySelector('dialog[open]').close()");
      const headers = { origin, 'X-ShaderLab': '1' };
      const room = await (await fetch(origin + '/lan/start', { method: 'POST', headers })).json();
      const publish = async () =>
        await (
          await fetch(origin + '/lan/push', {
            method: 'POST',
            headers: { ...headers, authorization: 'Bearer ' + room.token },
            body: Buffer.from(frame.split(',')[1], 'base64'),
          })
        ).json();
      await publish();
      await cdp.call('Page.navigate', { url: 'about:blank' });
      await until("location.href==='about:blank'", 'closed host');
      await cdp.call('Page.navigate', { url: room.links[0].url });
      await until("document.querySelector('body>main p')?.textContent.includes('128×64')", 'receiver decoded JPEG');
      assert.ok(
        await evaluate("document.querySelector('main canvas').getContext('2d').getImageData(1,1,1,1).data[0]>245"),
      );
      await evaluate(
        "(()=>{const c=document.querySelector('main canvas');c.dispatchEvent(new PointerEvent('pointermove',{clientX:c.getBoundingClientRect().left+c.clientWidth/2,clientY:2}))})()",
      );
      await waitFor(async () => {
        await publish();
        return (await publish()).some((d) => d.width === 128 && d.mouse[0] > 0.45 && d.mouse[0] < 0.55);
      }, 'receiver feedback');
      console.log('Receiver decoded frame and returned dimensions and pointer coordinates');
      assertNoBrowserErrors();
    },
  });
} finally {
  server.closeAllConnections();
  await new Promise((ok) => server.close(ok));
}
