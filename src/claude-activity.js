// Claude Code token activity, summed from its local transcripts (~/.claude/projects/**/*.jsonl).
// Claude Code does not expose plan limits locally, so this reports what was actually spent in the last
// 5 hours and in the last 7 days. Each assistant message is counted once (deduplicated by message id).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const H5 = 5 * 3600_000;
const D7 = 7 * 86400_000;

const empty = () => ({ messages: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
function add(t, r) {
  t.messages += 1;
  t.input += r.input;
  t.output += r.output;
  t.cacheRead += r.cacheRead;
  t.cacheWrite += r.cacheWrite;
}

/** One transcript line → a small usage record, or null if the line is not an assistant message with usage. */
export function parseLine(line) {
  if (!line.includes('"usage"') || !line.includes('"assistant"')) return null;
  let m;
  try { m = JSON.parse(line); } catch { return null; }
  const u = m?.message?.usage;
  if (m?.type !== 'assistant' || !u) return null;
  const t = Date.parse(m.timestamp);
  if (!Number.isFinite(t)) return null;
  return {
    key: m.message.id ?? m.uuid ?? null, t, model: String(m.message.model ?? 'unknown'),
    input: u.input_tokens ?? 0, output: u.output_tokens ?? 0,
    cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0,
  };
}

export const newTally = () => ({ last5h: empty(), last7d: empty(), byModel: {}, firstInWindow: null, seen: new Set() });

/** Adds usage records to `tally`. Returns the tally. */
export function sumRecords(records, now = Date.now(), tally = newTally()) {
  for (const r of records) {
    if (!r || now - r.t > D7 || r.t > now + 60_000) continue;
    if (r.key) { if (tally.seen.has(r.key)) continue; tally.seen.add(r.key); }
    add(tally.last7d, r);
    tally.byModel[r.model] ??= empty();
    add(tally.byModel[r.model], r);
    if (now - r.t <= H5) {
      add(tally.last5h, r);
      const at = new Date(r.t).toISOString();
      if (!tally.firstInWindow || at < tally.firstInWindow) tally.firstInWindow = at;
    }
  }
  return tally;
}

/** Adds the usage found in raw JSONL lines to `tally`. */
export const sumUsage = (lines, now = Date.now(), tally = newTally()) => sumRecords(Array.from(lines, parseLine), now, tally);

const publicTally = ({ seen, ...rest }) => rest;

// Per-file cache of parsed records, invalidated by size and mtime. Transcripts only grow, so when a file
// got longer just the new bytes are parsed.
const cache = new Map();
function records(file, st) {
  const hit = cache.get(file);
  if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.records;
  const buf = readFileSync(file);
  let start = 0;
  let recs = [];
  if (hit && st.size > hit.size && hit.size > 0 && buf[hit.size - 1] === 0x0a) { start = hit.size; recs = hit.records; }
  const fresh = buf.subarray(start).toString('utf8').split('\n').map(parseLine).filter(Boolean);
  const all = start ? recs.concat(fresh) : fresh;
  cache.set(file, { size: st.size, mtimeMs: st.mtimeMs, records: all });
  return all;
}

/** Every transcript modified in the last 7 days, summed. Null if Claude Code is not installed. */
export function claudeActivity({ home = os.homedir(), now = Date.now() } = {}) {
  const root = path.join(home, '.claude', 'projects');
  let projects;
  try { projects = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { return null; }
  const tally = newTally();
  const walk = (dir, depth) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < 3) walk(f, depth + 1); continue; }
      if (!e.name.endsWith('.jsonl')) continue;
      try {
        const st = statSync(f);
        if (now - st.mtimeMs > D7) { cache.delete(f); continue; }
        sumRecords(records(f, st), now, tally);
      } catch { /* file went away or is unreadable */ }
    }
  };
  for (const p of projects) walk(path.join(root, p.name), 0);
  return { ...publicTally(tally), measuredAt: new Date(now).toISOString() };
}
