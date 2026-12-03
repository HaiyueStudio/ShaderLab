import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function correlateElectronCloseRequests(packageRoot) {
  const main = resolve(packageRoot,'electron/main.mjs');
  const preload = resolve(packageRoot,'electron/preload.cjs');
  const rpc = resolve(packageRoot,'electron/rpc/electron.mjs');
  const shaderLabRpc = resolve(packageRoot,'electron/rpc/shaderlab-electron.mjs');
  // The renderer changes only its fragment when opening an example or work.
  // Continue to require the exact packaged file and the current main frame.
  await rewrite(rpc,[
    ['event.senderFrame?.url === entryUrl',"event.senderFrame?.url.split('#', 1)[0] === entryUrl"],
    ["  webContents.on('did-start-loading', reset);",
      "  const onNavigation = details => { if (details.isMainFrame && !details.isSameDocument) reset(); };\n  webContents.on('did-start-navigation', onNavigation);"],
    ["webContents.removeListener('did-start-loading', reset);","webContents.removeListener('did-start-navigation', onNavigation);"],
  ],shaderLabRpc);
  await rewrite(main,[
    ["from './rpc/electron.mjs'","from './rpc/shaderlab-electron.mjs'"],
    ['let saveTimer = null;', 'let saveTimer = null;\nlet saveRequestId = 0;'],
    ['  window.webContents.send(saveRequestChannel);','  const requestId = ++saveRequestId;\n  window.webContents.send(saveRequestChannel, requestId);'],
    ["if (closePhase !== 'saving' || window.isDestroyed()) return;","if (closePhase !== 'saving' || requestId !== saveRequestId || window.isDestroyed()) return;"],
    ["ipcMain.on(saveResultChannel, (event, saved) => {","ipcMain.on(saveResultChannel, (event, requestId, saved) => {"],
    ["if (!isCurrentRenderer(event) || closePhase !== 'saving') return;","if (!isCurrentRenderer(event) || closePhase !== 'saving' || requestId !== saveRequestId) return;"],
  ]);
  await rewrite(preload,[
    ['ipcRenderer.on(saveRequestChannel, () => {','ipcRenderer.on(saveRequestChannel, (_event, requestId) => {'],
    ['ipcRenderer.send(saveResultChannel, saved === true)','ipcRenderer.send(saveResultChannel, requestId, saved === true)'],
    ['  if (!handler) { ipcRenderer.send(saveResultChannel, false); return; }','  if (!handler) { ipcRenderer.send(saveResultChannel, requestId, false); return; }'],
    ['    () => ipcRenderer.send(saveResultChannel, false),','    () => ipcRenderer.send(saveResultChannel, requestId, false),'],
  ]);
}

async function rewrite(file, replacements, output=file) {
  let source = await readFile(file,'utf8');
  for (const [before,after] of replacements) {
    if (source.split(before).length !== 2) {
      throw Error(`Editor App Kit changed the Electron integration in ${file}. Review the ShaderLab build adapter.`);
    }
    source = source.replace(before,after);
  }
  await writeFile(output,source);
}
