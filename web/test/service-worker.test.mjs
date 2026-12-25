import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {shaderLabWorkerSource} from '../../scripts/shaderlab-pages.mjs';

test('PWA isolates cache updates and downloads compilers only on demand', async () => {
  const scope = 'https://example.test/ShaderLab/';
  const namespace = 'haiyue.shader-editor.v1';
  const prefix = namespace + ':' + encodeURIComponent(scope) + ':';
  const current = prefix + 'current';
  const foreign = namespace + ':' + encodeURIComponent('https://example.test/Other/') + ':current';
  const existing = new Map([[foreign, new Map()], [prefix + 'old', new Map()], ['other-app-cache', new Map()]]);
  const fetches = [];
  const listeners = new Map();
  runInNewContext(shaderLabWorkerSource(namespace,'current',['index.html','web/workbench.css','web/main.js',
    'web/chunks/chunk-ABCD.js','web/chunks/typescriptShader-EFGH.js','web/assets/slang.wasm']),{
    URL,Request,
    fetch: async request => {fetches.push(request.url);return new Response('compiler');},
    self: {registration:{scope}, addEventListener:(name,listener)=>listeners.set(name,listener),skipWaiting(){},clients:{claim(){}}},
    caches: {
      keys: async()=>[...existing.keys()],
      delete: async key=>existing.delete(key),
      open: async key=>{
        const cache=existing.get(key)??new Map();existing.set(key,cache);
        return {
          addAll:async requests=>requests.forEach(request=>cache.set(request.url,new Response('core'))),
          match:async url=>cache.get(url),
          put:async(url,response)=>cache.set(url,response),
        };
      },
    },
  });
  const run=(name,event={})=>new Promise(resolve=>listeners.get(name)({...event,waitUntil:resolve,respondWith:resolve}));
  await run('install');
  await run('activate');
  assert.deepEqual([...existing.keys()],[foreign,'other-app-cache',current]);
  assert.deepEqual([...existing.get(current).keys()],[scope+'index.html',scope+'web/workbench.css',scope+'web/main.js',scope+'web/chunks/chunk-ABCD.js']);
  assert.equal(await (await run('fetch',{request:{url:scope+'?ui=shared',mode:'navigate',method:'GET',headers:new Headers()}})).text(),'core');
  const compiler=new Request(scope+'web/assets/slang.wasm');
  await run('fetch',{request:compiler});
  assert.equal(await (await run('fetch',{request:compiler})).text(),'compiler');
  assert.deepEqual(fetches,[compiler.url]);
  listeners.get('fetch')({request:new Request(scope+'examples/index.json'),respondWith:()=>assert.fail('editable catalog must bypass the service worker')});
});
