import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

test('gateway forwards only allowlisted Muse POST routes and preserves scoped bearer auth', async () => {
  const hits = [];
  const upstream = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      hits.push({ method: req.method, url: req.url, authorization: req.headers.authorization,
        body: Buffer.concat(chunks).toString() });
      res.writeHead(202, { 'content-type': 'application/json' }).end('{"accepted":true}');
    });
  });
  const upstreamPort = await listen(upstream);
  const gatewayProbe = http.createServer();
  const gatewayPort = await listen(gatewayProbe);
  await new Promise(resolve => gatewayProbe.close(resolve));
  const child = spawn(process.execPath, ['scripts/muse-poc-gateway.mjs'], {
    cwd: process.cwd(), stdio: 'ignore',
    env: { ...process.env, MUSE_GATEWAY_PORT: String(gatewayPort), MUSE_POC_BACKEND_URL: `http://127.0.0.1:${upstreamPort}` },
  });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 50 && !ready; attempt++) {
      try { await fetch(`http://127.0.0.1:${gatewayPort}/not-allowed`); ready = true; }
      catch { await delay(50); }
    }
    assert.equal(ready, true, 'gateway process starts');
    const denied = await fetch(`http://127.0.0.1:${gatewayPort}/api/contents` , { method: 'POST', body: '{}' });
    assert.equal(denied.status, 404);
    assert.equal(hits.length, 0);

    const accepted = await fetch(`http://127.0.0.1:${gatewayPort}/api/muse/jobs/claim`, {
      method: 'POST', headers: { authorization: 'Bearer synthetic-fixture-token', 'content-type': 'application/json' }, body: '{}',
    });
    assert.equal(accepted.status, 202);
    assert.deepEqual(await accepted.json(), { accepted: true });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].authorization, 'Bearer synthetic-fixture-token');
    assert.equal(hits[0].url, '/api/muse/jobs/claim');

    const uuid = '123e4567-e89b-42d3-a456-426614174000';
    const uploaded = await fetch(`http://127.0.0.1:${gatewayPort}/api/muse/jobs/${uuid}/upload`, {
      method: 'POST', headers: { authorization: 'Bearer synthetic-fixture-token', 'content-type': 'application/octet-stream' }, body: 'fixture-bytes',
    });
    assert.equal(uploaded.status, 202);
    assert.equal(hits[1].url, `/api/muse/jobs/${uuid}/upload`);
    assert.equal(hits[1].body, 'fixture-bytes');

    const wrongMethod = await fetch(`http://127.0.0.1:${gatewayPort}/api/muse/jobs/claim`, { method: 'GET' });
    assert.equal(wrongMethod.status, 404);
    const publishRoute = await fetch(`http://127.0.0.1:${gatewayPort}/api/muse/jobs/${uuid}/publish`, { method: 'POST', body: '{}' });
    assert.equal(publishRoute.status, 404);
    const facebookRoute = await fetch(`http://127.0.0.1:${gatewayPort}/api/facebook/publish`, { method: 'POST', body: '{}' });
    assert.equal(facebookRoute.status, 404);
    assert.equal(hits.length, 2);
  } finally {
    child.kill('SIGTERM');
    await once(child, 'exit');
    await new Promise(resolve => upstream.close(resolve));
  }
});
