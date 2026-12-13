// One machine's snapshot, and the shared-folder sync that lets several machines see each other
// without any server: each machine writes `<dir>/<machine>.json`; the dashboard reads them all.
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claudeActivity } from './claude-activity.js';
import { readCodexLimits } from './codex-limits.js';
import { allSessions } from './sessions.js';

export const VERSION = '0.1.0';

/** A short, file-safe machine name: ACC_MACHINE, or the host name without its domain. */
export function machineName(env = process.env) {
  const raw = env.ACC_MACHINE || os.hostname().split('.')[0] || 'machine';
  return raw.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 64);
}

export async function takeSnapshot({ home = os.homedir(), now = Date.now(), fullPaths = false, codex = true, readLimits = readCodexLimits } = {}) {
  return {
    version: VERSION,
    machine: machineName(),
    platform: process.platform,
    takenAt: new Date(now).toISOString(),
    codex: codex ? await readLimits() : null,
    claude: claudeActivity({ home, now }),
    sessions: allSessions({ home, now, fullPaths }),
  };
}

export function writeSnapshot(dir, snap) {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${snap.machine}.json`);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(snap, null, 2)}\n`);
  renameSync(tmp, file); // atomic: readers never see half a file
  return file;
}

export function readSnapshots(dir) {
  let files;
  try { files = readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return []; }
  const out = [];
  for (const f of files) {
    try {
      const s = JSON.parse(readFileSync(path.join(dir, f), 'utf8'));
      if (s && typeof s.machine === 'string' && typeof s.takenAt === 'string') out.push(s);
    } catch { /* being written or not ours */ }
  }
  return out.sort((a, b) => a.machine.localeCompare(b.machine));
}
