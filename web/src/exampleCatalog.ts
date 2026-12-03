import {exampleCatalogPath, readExampleCatalog} from '../../shared/dist/domain/exampleCatalog.js';

export async function loadWebExamples(indexPath: string, page: URL) {
  if (page.protocol === 'file:') return [];
  return readExampleCatalog(exampleCatalogPath(indexPath), async (path, limit) => {
    const url = new URL(path, page);
    // Separate deployed catalogs from the versioned app shell's precache.
    url.searchParams.set('shaderlab-examples', '1');
    const response = await fetch(url, {
      cache: 'no-cache', redirect: 'error', signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw Error('HTTP ' + response.status);
    if (Number(response.headers.get('content-length')) > limit || !response.body) {
      throw Error('示例文件或示例库超过大小限制。');
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', {fatal: true});
    const chunks: string[] = [];
    let bytes = 0, complete = false;
    try {
      while (true) {
        const {done, value} = await reader.read();
        if (done) {
          complete = true;
          chunks.push(decoder.decode());
          return chunks.join('');
        }
        bytes += value.length;
        if (bytes > limit) throw Error('示例文件或示例库超过大小限制。');
        chunks.push(decoder.decode(value, {stream: true}));
      }
    } finally {
      if (!complete) await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  });
}
