// Which Claude Code and Codex sessions are running on this machine, read from their own local files (read-only).
//   Claude Code: ~/.claude/sessions/<pid>.json (live registry), falling back to recently written transcripts.
//   Codex:       ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl (first line is the session metadata).
// No prompt or message text is collected: only ids, folder names, timestamps and a busy/idle state.
import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ACTIVE_MS = 10 * 60_000;

const isAlive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
};
const iso = (ms) => (Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null);

/** The folder a session runs in, reduced to its last component unless `fullPaths` is set. */
export const folderLabel = (cwd, fullPaths = false) => (!cwd ? null : fullPaths ? cwd : path.basename(cwd));

function readHead(file, bytes = 65536) {
  let fd;
  try {
    fd = openSync(file, 'r');
    const b = Buffer.alloc(bytes);
    const n = readSync(fd, b, 0, bytes, 0);
    return b.subarray(0, n).toString('utf8');
  } catch { return ''; } finally { if (fd !== undefined) closeSync(fd); }
}

/** Claude Code sessions from the live registry. Returns null when the registry does not exist. */
export function claudeSessions({ home = os.homedir(), now = Date.now(), alive = isAlive, fullPaths = false } = {}) {
  const dir = path.join(home, '.claude', 'sessions');
  let files;
  try { files = readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)); } catch { return null; }
  const out = [];
  for (const f of files) {
    let s;
    try { s = JSON.parse(readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }
    if (!s?.sessionId || !alive(Number(s.pid))) continue;
    const updated = Number(s.statusUpdatedAt ?? s.updatedAt ?? s.startedAt);
    out.push({
      agent: 'claude',
      id: String(s.sessionId),
      folder: folderLabel(s.cwd, fullPaths),
      state: s.status === 'busy' ? 'working' : 'idle',
      startedAt: iso(Number(s.startedAt)),
      updatedAt: iso(updated),
    });
  }
  return out.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
}

/** Fallback: Claude Code transcripts written in the last ACTIVE_MS. */
export function claudeTranscriptSessions({ home = os.homedir(), now = Date.now(), fullPaths = false } = {}) {
  const root = path.join(home, '.claude', 'projects');
  const out = [];
  let projects;
  try { projects = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { return []; }
  for (const p of projects) {
    let files;
    try { files = readdirSync(path.join(root, p.name)).filter((f) => f.endsWith('.jsonl')); } catch { continue; }
    for (const f of files) {
      const file = path.join(root, p.name, f);
      let mtime;
      try { mtime = statSync(file).mtimeMs; } catch { continue; }
      if (now - mtime > ACTIVE_MS) continue;
      const cwd = readHead(file).split('\n').map((l) => { try { return JSON.parse(l).cwd; } catch { return null; } }).find(Boolean);
      out.push({ agent: 'claude', id: f.replace(/\.jsonl$/, ''), folder: folderLabel(cwd, fullPaths), state: 'working', startedAt: null, updatedAt: iso(mtime) });
    }
  }
  return out;
}

/** Codex sessions whose rollout file changed in the last `withinMs`. */
export function codexSessions({ home = os.homedir(), now = Date.now(), withinMs = 12 * 3600_000, fullPaths = false } = {}) {
  const root = path.join(home, '.codex', 'sessions');
  const out = [];
  // Rollouts live in YYYY/MM/DD folders: only today's and yesterday's need looking at.
  const days = [0, 1].map((d) => new Date(now - d * 86400_000)).map((d) =>
    path.join(root, String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')));
  for (const dir of new Set(days)) {
    let files;
    try { files = readdirSync(dir).filter((f) => f.startsWith('rollout-') && f.endsWith('.jsonl')); } catch { continue; }
    for (const f of files) {
      const file = path.join(dir, f);
      let st;
      try { st = statSync(file); } catch { continue; }
      if (now - st.mtimeMs > withinMs) continue;
      let meta = null;
      const first = readHead(file).split('\n')[0];
      try { meta = JSON.parse(first)?.payload ?? null; } catch { /* first line longer than the head we read */ }
      const cwd = meta?.cwd ?? first.match(/"cwd":"((?:[^"\\]|\\.)*)"/)?.[1] ?? null;
      const id = meta?.id ?? first.match(/"id":"([^"]+)"/)?.[1] ?? f.replace(/\.jsonl$/, '');
      out.push({
        agent: 'codex',
        id,
        folder: folderLabel(cwd, fullPaths),
        state: now - st.mtimeMs < ACTIVE_MS ? 'working' : 'idle',
        startedAt: iso(st.birthtimeMs),
        updatedAt: iso(st.mtimeMs),
      });
    }
  }
  return out.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
}

export function allSessions(opts = {}) {
  const claude = claudeSessions(opts) ?? claudeTranscriptSessions(opts);
  return [...claude, ...codexSessions(opts)];
}
