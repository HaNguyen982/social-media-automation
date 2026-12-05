import http from 'node:http';

const port = Number(process.env.MUSE_GATEWAY_PORT || 13001);
const backend = new URL(process.env.MUSE_POC_BACKEND_URL || 'http://backend:3000');
if (backend.protocol !== 'http:' || !['backend', '127.0.0.1', 'localhost'].includes(backend.hostname) || backend.username || backend.password) {
  throw new Error('MUSE_POC_BACKEND_URL must target the local Backend service');
}
const maxBytes = 101 * 1024 * 1024;
const job = '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const allowed = new RegExp(`^/api/muse/jobs/(claim|${job}/(result|fail|upload))$`, 'i');

const server = http.createServer((req, res) => {
  if (req.method !== 'POST' || !allowed.test(req.url || '')) {
    res.writeHead(404, { 'content-type': 'application/json' }).end('{"message":"Not found"}');
    req.resume();
    return;
  }
  const length = Number(req.headers['content-length'] || 0);
  if (length > maxBytes) {
    res.writeHead(413, { 'content-type': 'application/json' }).end('{"message":"Request too large"}');
    req.resume();
    return;
  }
  let bytes = 0;
  const upstream = http.request({
    hostname: backend.hostname,
    port: backend.port || 80,
    method: 'POST',
    path: req.url,
    headers: {
      ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}),
      ...(req.headers['content-type'] ? { 'content-type': req.headers['content-type'] } : {}),
      ...(req.headers['content-length'] ? { 'content-length': req.headers['content-length'] } : {}),
      connection: 'close',
    },
    timeout: 120_000,
  }, (upstreamResponse) => {
    res.writeHead(upstreamResponse.statusCode || 502, {
      'content-type': upstreamResponse.headers['content-type'] || 'application/json',
      'cache-control': 'no-store',
    });
    upstreamResponse.pipe(res);
  });
  upstream.on('timeout', () => upstream.destroy(new Error('upstream timeout')));
  upstream.on('error', () => {
    if (res.headersSent) { res.destroy(); return; }
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
    if (!res.destroyed) res.end('{"message":"PoC gateway upstream unavailable"}');
  });
  req.on('data', (chunk) => {
    bytes += chunk.length;
    if (bytes > maxBytes) {
      req.destroy();
      upstream.destroy();
      if (!res.headersSent) res.writeHead(413, { 'content-type': 'application/json' });
      if (!res.destroyed) res.end('{"message":"Request too large"}');
    }
  });
  req.pipe(upstream);
});

server.requestTimeout = 130_000;
server.headersTimeout = 15_000;
server.listen(port, '0.0.0.0');
