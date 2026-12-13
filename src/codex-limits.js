// Codex rate limits, asked to Codex itself through its official `codex app-server` JSON-RPC interface.
// Only `account/rateLimits/read` is called. Codex uses its own login (~/.codex/auth.json); no token is ever read here.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Path to the Codex binary: CODEX_BIN, the copy bundled with the ChatGPT desktop app, or `codex` on PATH. */
export function findCodexBinary({ env = process.env, exists = existsSync, platform = process.platform } = {}) {
  const candidates = [
    env.CODEX_BIN,
    '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex',
    path.join(os.homedir(), 'Applications', 'ChatGPT.app', 'Contents', 'Resources', 'codex-cli', 'bin', 'codex'),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs', 'ChatGPT', 'resources', 'codex-cli', 'bin', 'codex.exe'),
  ].filter(Boolean);
  const found = candidates.find((c) => exists(c));
  if (found) return found;
  const which = spawnSync(platform === 'win32' ? 'where' : 'which', ['codex'], { encoding: 'utf8', windowsHide: true });
  return which.status === 0 ? which.stdout.split(/\r?\n/).find((l) => l.trim())?.trim() ?? null : null;
}

const pct = (x) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(100, Math.round(x))) : null);
const iso = (sec) => (typeof sec === 'number' && sec > 0 ? new Date(sec * 1000).toISOString() : null);

/** Normalises an `account/rateLimits/read` result. Returns null when it carries no limit window. */
export function parseRateLimits(result, now = Date.now()) {
  const s = result?.rateLimitsByLimitId?.codex ?? result?.rateLimits;
  if (!s?.primary && !s?.secondary) return null;
  const window = (w) => (w ? { usedPercent: pct(w.usedPercent), resetsAt: iso(w.resetsAt), windowMinutes: w.windowDurationMins ?? null } : null);
  const rc = result.rateLimitResetCredits;
  let resetCredits = null;
  if (rc && Array.isArray(rc.credits)) {
    resetCredits = rc.credits
      .filter((c) => c.status === 'available' && !(c.expiresAt && c.expiresAt * 1000 <= now))
      .map((c) => ({ expiresAt: iso(c.expiresAt) }))
      .sort((a, b) => (a.expiresAt ?? '9').localeCompare(b.expiresAt ?? '9'));
  }
  return {
    plan: s.planType ?? null,
    session: window(s.primary),
    weekly: window(s.secondary),
    credits: s.credits ? { hasCredits: !!s.credits.hasCredits, unlimited: !!s.credits.unlimited, balance: s.credits.balance ?? null } : null,
    resetCredits,
    measuredAt: new Date(now).toISOString(),
  };
}

/** Asks `codex app-server` for the current limits. Resolves to null if Codex is missing, silent or errors. */
export function readCodexLimits({ bin = findCodexBinary(), timeoutMs = 20000, now = () => Date.now() } = {}) {
  if (!bin) return Promise.resolve(null);
  return new Promise((resolve) => {
    let child;
    try { child = spawn(bin, ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }); } catch { resolve(null); return; }
    let buf = '';
    let done = false;
    const finish = (x) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { child.stdin.end(); child.kill(); } catch { /* already gone */ }
      resolve(x);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    const send = (o) => { try { child.stdin.write(`${JSON.stringify(o)}\n`); } catch { finish(null); } };
    child.on('error', () => finish(null));
    child.on('exit', () => finish(null));
    child.stdout.on('data', (d) => {
      buf += d;
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        let m;
        try { m = JSON.parse(line); } catch { continue; }
        if (m.id === 1) {
          if (m.error) { finish(null); return; }
          send({ method: 'initialized' });
          send({ id: 2, method: 'account/rateLimits/read', params: {} });
        } else if (m.id === 2) finish(m.error ? null : parseRateLimits(m.result, now()));
      }
    });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'agent-control-center', title: 'Agent Control Center', version: '0.1.0' }, capabilities: null } });
  });
}
