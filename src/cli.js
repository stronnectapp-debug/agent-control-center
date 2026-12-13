#!/usr/bin/env node
// acc — Agent Control Center command line.
import path from 'node:path';
import { parseArgs } from 'node:util';
import { serve } from './server.js';
import { takeSnapshot, VERSION, writeSnapshot } from './snapshot.js';

const HELP = `Agent Control Center ${VERSION}
See your Claude Code and Codex sessions and limits, on one machine or several.

Usage:
  acc status [--no-codex] [--full-paths]     Print this machine's snapshot in a readable form
  acc json   [--no-codex] [--full-paths]     Print this machine's snapshot as JSON
  acc report --dir <folder>                  Write this machine's snapshot to a shared folder
  acc serve  [--port 7420] [--dir <folder>]  Local dashboard on 127.0.0.1 (all machines in --dir)

A shared folder can be anything every machine syncs (iCloud Drive, Dropbox, Syncthing, a network share).
Nothing is sent anywhere else. Folder paths are shortened to their last part unless --full-paths is set.
`;

const pctLeft = (w) => (w?.usedPercent == null ? '—' : `${100 - w.usedPercent}% left${w.resetsAt ? `, resets ${new Date(w.resetsAt).toLocaleString()}` : ''}`);

function printStatus(s) {
  const out = [`${s.machine} (${s.platform}) — ${new Date(s.takenAt).toLocaleString()}`, ''];
  out.push('Codex');
  if (s.codex) {
    out.push(`  5-hour window  ${pctLeft(s.codex.session)}`, `  Weekly         ${pctLeft(s.codex.weekly)}`);
    if (s.codex.plan) out.push(`  Plan           ${s.codex.plan}`);
    if (Array.isArray(s.codex.resetCredits)) out.push(`  Free resets    ${s.codex.resetCredits.length}`);
  } else out.push('  not found or not signed in');
  out.push('', 'Claude Code (from local transcripts)');
  if (s.claude) {
    for (const [k, label] of [['last5h', 'Last 5 h'], ['last7d', 'Last 7 d']]) {
      const t = s.claude[k];
      out.push(`  ${label.padEnd(13)}  ${t.messages} messages, ${t.output} output tokens, ${t.input + t.cacheWrite} input tokens (+${t.cacheRead} cached)`);
    }
  } else out.push('  not found');
  out.push('', 'Sessions');
  if (!s.sessions.length) out.push('  none right now');
  for (const x of s.sessions) out.push(`  ${x.state === 'working' ? '●' : '○'} ${x.agent.padEnd(6)} ${String(x.folder ?? '?').padEnd(28)} ${x.state}`);
  console.log(out.join('\n'));
}

async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      dir: { type: 'string' }, port: { type: 'string', default: '7420' },
      'no-codex': { type: 'boolean', default: false }, 'full-paths': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false }, version: { type: 'boolean', short: 'v', default: false },
    },
  });
  const cmd = positionals[0] ?? (values.version ? 'version' : 'help');
  const snapOpts = { codex: !values['no-codex'], fullPaths: values['full-paths'] };
  switch (cmd) {
    case 'status': printStatus(await takeSnapshot(snapOpts)); return 0;
    case 'json': console.log(JSON.stringify(await takeSnapshot(snapOpts), null, 2)); return 0;
    case 'report': {
      if (!values.dir) { console.error('report needs --dir <folder>'); return 2; }
      console.log(`wrote ${writeSnapshot(path.resolve(values.dir), await takeSnapshot(snapOpts))}`);
      return 0;
    }
    case 'serve': {
      const port = Number(values.port);
      if (!Number.isInteger(port) || port < 0 || port > 65535) { console.error('--port must be 0-65535'); return 2; }
      serve({ port, dir: values.dir ? path.resolve(values.dir) : null, snapshot: () => takeSnapshot(snapOpts) });
      return null; // keep running
    }
    case 'version': console.log(VERSION); return 0;
    case 'help': console.log(HELP); return 0;
    default: console.error(`unknown command: ${cmd}\n\n${HELP}`); return 2;
  }
}

main(process.argv.slice(2)).then((code) => { if (code !== null) process.exitCode = code; }, (e) => { console.error(e.message); process.exitCode = 1; });
