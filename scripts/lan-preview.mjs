// Session-scoped, in-memory relay. Only the local editor can publish frames or WGSL.
import http from 'node:http';
import https from 'node:https';
import { randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { resolve, extname, sep } from 'node:path';
import { readFileSync, createReadStream } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import qr from 'qr-image';
const root = fileURLToPath(new URL('../web/app-dist/', import.meta.url));
const mime = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html;charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};
export function relay({ tls, addresses } = {}) {
  const devices = new Map();
  let token = '',
    until = 0,
    frame,
    source,
    revision = 0;
  const clear = () => {
    token = '';
    until = 0;
    devices.clear();
    frame = source = undefined;
    revision = 0;
  };
  const cleanup = setInterval(() => {
    if (Date.now() > until) clear();
  }, 5000);
  cleanup.unref();
  const server = tls ? https.createServer(tls) : http.createServer();
  server.on('close', () => clearInterval(cleanup));
  server.on('request', async (req, res) => {
    const reply = (v, code = 200, type = 'application/json') => {
      res.writeHead(code, {
        'content-type': type,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'x-frame-options': 'DENY',
      });
      res.end(Buffer.isBuffer(v) ? v : JSON.stringify(v));
    };
    try {
      const port = server.address().port,
        protocol = tls ? 'https' : 'http';
      const path = new URL(req.url, 'http://localhost').pathname;
      if (!path.startsWith('/lan/')) {
        if (req.method !== 'GET') return reply(null, 405);
        const file = resolve(root, '.' + (path === '/' ? '/index.html' : decodeURIComponent(path)));
        if (!file.startsWith(resolve(root) + sep)) return reply(null, 404);
        res.setHeader('content-type', mime[extname(file)] ?? 'application/octet-stream');
        res.setHeader('x-frame-options', 'DENY');
        createReadStream(file)
          .on('error', () => {
            res.statusCode = 404;
            res.end();
          })
          .pipe(res);
        return;
      }
      const host = req.headers.host;
      const local =
        ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
        ['localhost:' + port, '127.0.0.1:' + port].includes(host);
      if (req.method !== 'POST' || req.headers.origin !== protocol + '://' + host || req.headers['x-shaderlab'] !== '1')
        return reply(null, 403);
      if (path === '/lan/start' && local) {
        clear();
        token = randomBytes(24).toString('hex');
        until = Date.now() + 15000;
        const ips =
          addresses ??
          Object.values(networkInterfaces())
            .flat()
            .filter((v) => v.family === 'IPv4' && !v.internal)
            .map((v) => v.address);
        const links = ips.map((ip) => {
          const url = protocol + '://' + ip + ':' + port + '/#device/' + token;
          return { url, qr: 'data:image/png;base64,' + qr.imageSync(url, { size: 6 }).toString('base64') };
        });
        return reply({ token, links, tls: !!tls });
      }
      if (!token || Date.now() > until || req.headers.authorization !== 'Bearer ' + token) return reply(null, 403);
      const session = token,
        read = async (limit) => {
          const chunks = [];
          let n = 0;
          for await (const c of req) {
            n += c.length;
            if (n > limit) throw Error();
            chunks.push(c);
          }
          if (session !== token) throw Error();
          return Buffer.concat(chunks);
        };
      if (path === '/lan/close' && local) {
        clear();
        return reply(true);
      }
      if (path === '/lan/project' && local && tls) {
        const payload = await read(48 * 1024 ** 2);
        source = payload.length ? payload : undefined;
        revision++;
        return reply(true);
      }
      if (path === '/lan/push' && local) {
        frame = await read(2097152);
        until = Date.now() + 15000;
        for (const [id, v] of devices) if (Date.now() - v.time > 5000) devices.delete(id);
        return reply([...devices.values()]);
      }
      if (path === '/lan/source' && source) return reply(source);
      if (path === '/lan/poll') {
        const data = JSON.parse((await read(8192)).toString());
        if (typeof data.id !== 'string' || data.id.length > 64 || (devices.size >= 8 && !devices.has(data.id)))
          return reply(null, 400);
        devices.set(data.id, { ...data, time: Date.now() });
        res.setHeader('X-Project', source ? String(revision) : '0');
        return frame ? reply(frame, 200, 'image/jpeg') : reply(null, 204);
      }
      reply(null, 404);
    } catch {
      reply(null, 400);
    }
  });
  return server;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { SHADERLAB_CERT: cert, SHADERLAB_KEY: key, PORT } = process.env;
  const tls = cert && key ? { cert: readFileSync(cert), key: readFileSync(key) } : undefined;
  const server = relay({ tls });
  server.listen(Number(PORT || 4182), '0.0.0.0', () =>
    console.log(
      'Open ' + (tls ? 'https' : 'http') + '://localhost:' + server.address().port + '/#editor · Ctrl+C to stop',
    ),
  );
}
