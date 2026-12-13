// A tiny local dashboard. Listens on 127.0.0.1 only and serves read-only JSON plus one HTML page.
import http from 'node:http';
import { readSnapshots, takeSnapshot, writeSnapshot } from './snapshot.js';
import { page } from './page.js';

/**
 * Serves the dashboard. With `dir`, it also writes this machine's snapshot there every `everyMs`
 * and shows every machine found in that folder; without it, only this machine.
 */
export function serve({ port = 7420, host = '127.0.0.1', dir = null, everyMs = 60_000, snapshot = takeSnapshot, log = console.log } = {}) {
  let local = null;
  let busy = false;
  const refresh = async () => {
    if (busy) return;
    busy = true;
    try {
      local = await snapshot();
      if (dir) writeSnapshot(dir, local);
    } catch (e) { log(`snapshot failed: ${e.message}`); } finally { busy = false; }
  };
  const ready = refresh();
  const timer = setInterval(refresh, everyMs);
  timer.unref();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (req.method !== 'GET') { res.writeHead(405).end(); return; }
    if (url.pathname === '/api/machines') {
      await ready;
      const machines = dir ? readSnapshots(dir) : [];
      if (local && !machines.some((m) => m.machine === local.machine)) machines.unshift(local);
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ machines }));
      return;
    }
    if (url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'" });
      res.end(page);
      return;
    }
    res.writeHead(404).end();
  });
  server.listen(port, host, () => log(`Agent Control Center on http://${host}:${server.address().port}`));
  server.on('close', () => clearInterval(timer));
  return server;
}
