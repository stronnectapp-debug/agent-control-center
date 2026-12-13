import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { claudeActivity, sumUsage } from '../src/claude-activity.js';
import { findCodexBinary, parseRateLimits } from '../src/codex-limits.js';
import { serve } from '../src/server.js';
import { claudeSessions, codexSessions, folderLabel } from '../src/sessions.js';
import { readSnapshots, writeSnapshot } from '../src/snapshot.js';

const NOW = Date.parse('2026-01-15T12:00:00Z');
const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'acc-test-'));
const line = (o) => JSON.stringify(o);
const msg = (id, minutesAgo, usage, model = 'claude-test') => line({
  type: 'assistant', timestamp: new Date(NOW - minutesAgo * 60_000).toISOString(), message: { id, model, usage },
});

test('parseRateLimits reads both windows, plan and available reset credits', () => {
  const r = parseRateLimits({
    rateLimits: {
      planType: 'pro',
      primary: { usedPercent: 42.4, resetsAt: NOW / 1000 + 3600, windowDurationMins: 300 },
      secondary: { usedPercent: 120, resetsAt: NOW / 1000 + 86400 },
      credits: { hasCredits: true, unlimited: false, balance: '5' },
    },
    rateLimitResetCredits: { credits: [
      { status: 'available', expiresAt: NOW / 1000 + 100 },
      { status: 'available', expiresAt: NOW / 1000 - 100 },
      { status: 'used' },
    ] },
  }, NOW);
  assert.equal(r.plan, 'pro');
  assert.equal(r.session.usedPercent, 42);
  assert.equal(r.weekly.usedPercent, 100, 'clamped to 100');
  assert.equal(r.session.windowMinutes, 300);
  assert.equal(r.resetCredits.length, 1, 'expired and used credits are dropped');
});

test('parseRateLimits prefers the codex entry of rateLimitsByLimitId and returns null without windows', () => {
  const r = parseRateLimits({ rateLimitsByLimitId: { codex: { primary: { usedPercent: 7 } } }, rateLimits: { primary: { usedPercent: 99 } } }, NOW);
  assert.equal(r.session.usedPercent, 7);
  assert.equal(parseRateLimits({}, NOW), null);
  assert.equal(parseRateLimits(null, NOW), null);
});

test('findCodexBinary honours CODEX_BIN', () => {
  assert.equal(findCodexBinary({ env: { CODEX_BIN: '/x/codex' }, exists: (p) => p === '/x/codex' }), '/x/codex');
});

test('sumUsage counts each message once and splits 5 h from 7 d', () => {
  const t = sumUsage([
    msg('a', 10, { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100 }),
    msg('a', 10, { input_tokens: 10, output_tokens: 5 }), // same message streamed twice
    msg('b', 60 * 24, { input_tokens: 1, output_tokens: 2, cache_creation_input_tokens: 3 }, 'other'),
    msg('c', 60 * 24 * 8, { input_tokens: 999, output_tokens: 999 }), // older than 7 days
    line({ type: 'user', timestamp: new Date(NOW).toISOString(), message: { usage: { input_tokens: 1 } } }),
    'not json "usage"',
  ], NOW);
  assert.deepEqual(t.last5h, { messages: 1, input: 10, output: 5, cacheRead: 100, cacheWrite: 0 });
  assert.equal(t.last7d.messages, 2);
  assert.equal(t.last7d.cacheWrite, 3);
  assert.deepEqual(Object.keys(t.byModel).sort(), ['claude-test', 'other']);
});

test('claudeActivity walks transcripts and never returns the dedupe set', () => {
  const home = tmp();
  const dir = path.join(home, '.claude', 'projects', '-work-demo');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 's1.jsonl'), [msg('x', 5, { input_tokens: 4, output_tokens: 6 })].join('\n'));
  const a = claudeActivity({ home, now: NOW });
  assert.equal(a.last5h.output, 6);
  assert.equal('seen' in a, false);
  assert.equal(claudeActivity({ home: tmp(), now: NOW }), null);
});

test('claudeActivity picks up lines appended to a transcript it already cached', () => {
  const home = tmp();
  const dir = path.join(home, '.claude', 'projects', '-work-grow');
  mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 's.jsonl');
  writeFileSync(f, `${msg('g1', 5, { input_tokens: 1, output_tokens: 1 })}\n`);
  assert.equal(claudeActivity({ home, now: NOW }).last5h.messages, 1);
  appendFileSync(f, `${msg('g2', 4, { input_tokens: 1, output_tokens: 1 })}\n`);
  utimesSync(f, new Date(NOW), new Date(NOW + 1000));
  assert.equal(claudeActivity({ home, now: NOW }).last5h.messages, 2);
});

test('claudeSessions reads the live registry, skips dead pids and shortens folders', () => {
  const home = tmp();
  const dir = path.join(home, '.claude', 'sessions');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, '111.json'), line({ pid: 111, sessionId: 's-1', cwd: '/home/dev/my-project', status: 'busy', startedAt: NOW - 1000, statusUpdatedAt: NOW }));
  writeFileSync(path.join(dir, '222.json'), line({ pid: 222, sessionId: 's-2', cwd: '/home/dev/other', status: 'idle' }));
  const s = claudeSessions({ home, now: NOW, alive: (pid) => pid === 111 });
  assert.equal(s.length, 1);
  assert.deepEqual([s[0].folder, s[0].state], ['my-project', 'working']);
  assert.equal(claudeSessions({ home: tmp() }), null);
});

test('codexSessions reads rollout metadata and marks recent ones as working', () => {
  const home = tmp();
  const d = new Date(NOW);
  const dir = path.join(home, '.codex', 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'));
  mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'rollout-1.jsonl');
  writeFileSync(f, `${line({ type: 'session_meta', payload: { id: 'thread-1', cwd: '/srv/repo-a' } })}\n`);
  utimesSync(f, new Date(NOW - 60_000), new Date(NOW - 60_000));
  const old = path.join(dir, 'rollout-2.jsonl');
  writeFileSync(old, `${line({ type: 'session_meta', payload: { id: 'thread-2', cwd: '/srv/repo-b' } })}\n`);
  utimesSync(old, new Date(NOW - 3600_000), new Date(NOW - 3600_000));
  const s = codexSessions({ home, now: NOW });
  assert.deepEqual(s.map((x) => [x.id, x.folder, x.state]), [['thread-1', 'repo-a', 'working'], ['thread-2', 'repo-b', 'idle']]);
});

test('folderLabel keeps full paths only when asked', () => {
  assert.equal(folderLabel('/a/b/c'), 'c');
  assert.equal(folderLabel('/a/b/c', true), '/a/b/c');
  assert.equal(folderLabel(null), null);
});

test('snapshots round-trip through a shared folder and ignore foreign files', () => {
  const dir = tmp();
  writeSnapshot(dir, { machine: 'laptop', takenAt: new Date(NOW).toISOString(), sessions: [] });
  writeSnapshot(dir, { machine: 'desktop', takenAt: new Date(NOW).toISOString(), sessions: [] });
  writeFileSync(path.join(dir, 'junk.json'), '{"hello":1}');
  writeFileSync(path.join(dir, 'broken.json'), '{');
  assert.deepEqual(readSnapshots(dir).map((s) => s.machine), ['desktop', 'laptop']);
  assert.deepEqual(readSnapshots(path.join(dir, 'missing')), []);
});

test('serve answers on localhost with the local snapshot and rejects writes', async () => {
  const fake = { machine: 'test-box', platform: 'test', takenAt: new Date().toISOString(), codex: null, claude: null, sessions: [] };
  const server = serve({ port: 0, snapshot: async () => fake, log: () => {} });
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const j = await (await fetch(`${base}/api/machines`)).json();
    assert.deepEqual(j.machines.map((m) => m.machine), ['test-box']);
    assert.match(await (await fetch(base)).text(), /Agent Control Center/);
    assert.equal((await fetch(`${base}/api/machines`, { method: 'POST' })).status, 405);
    assert.equal((await fetch(`${base}/nope`)).status, 404);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
