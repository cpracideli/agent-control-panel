// PUT/GET /api/prefs contra uma ponte falsa: abas do app nativo aceitas, inválidas recusadas sem chegar à ponte.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const listen = (srv) => new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv.address().port)));

test('/api/prefs aceita hoje e projects', async (t) => {
  let saved = null;
  let puts = 0;
  const bridge = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      if (req.method === 'PUT') { puts++; saved = JSON.parse(raw).dock; }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ dock: saved }));
    });
  });
  const bridgePort = await listen(bridge);
  const probe = http.createServer();
  const port = await listen(probe);
  await new Promise((ok) => probe.close(ok));
  const child = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(port), ADMIN_PASSWORD: 'senha-de-teste', BRIDGE_URL: `http://127.0.0.1:${bridgePort}`, BRIDGE_ADMIN_TOKEN: 'tok' },
    stdio: 'ignore',
  });
  t.after(() => { child.kill(); bridge.closeAllConnections(); bridge.close(); });

  const base = `http://127.0.0.1:${port}`;
  let login;
  for (let i = 0; i < 100 && !login; i++) {
    login = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'senha-de-teste' }) }).catch(() => null);
    if (!login) await new Promise((ok) => setTimeout(ok, 100));
  }
  assert.equal(login?.status, 200);
  const headers = { Cookie: login.headers.get('set-cookie').split(';')[0], 'Content-Type': 'application/json' };
  const put = (dock) => fetch(base + '/api/prefs', { method: 'PUT', headers, body: JSON.stringify({ dock }) });

  for (const dock of [['chat', 'hoje', 'board', 'more'], ['chat', 'projects', 'more']]) {
    const r = await put(dock);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: true, dock, synced: true });
    assert.deepEqual(await (await fetch(base + '/api/prefs', { headers })).json(), { dock, synced: true });
  }
  assert.equal(puts, 2);
  for (const dock of [['invalida'], ['hoje', 'hoje'], []]) assert.equal((await put(dock)).status, 400);
  assert.equal(puts, 2);
});
