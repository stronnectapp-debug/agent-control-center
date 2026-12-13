# Agent Control Center

See your **Claude Code** and **Codex** sessions and rate limits in one place, across every machine you work on.

If you run coding agents on more than one computer, you end up asking the same questions all day:
*Which sessions are still working? How much of my Codex 5-hour window is left? When does the weekly limit reset?
Is the desktop at home still busy?* Agent Control Center answers them from the files the agents already write,
without any account, server or API key.

- **Local-first and read-only.** It only reads files under `~/.claude` and `~/.codex` and asks Codex for its own limits.
  It never changes a setting, never reads a token, and sends nothing to the network.
- **Multi-machine without a server.** Each machine writes a small JSON snapshot to a folder you already sync
  (iCloud Drive, Dropbox, Syncthing, a network share). The dashboard shows every machine in that folder.
- **Zero dependencies.** Plain Node.js (22+), one command, no build step.

## What it shows

| | Source | How |
|---|---|---|
| Codex 5-hour and weekly limits, plan, free resets | `codex app-server` | The official JSON-RPC call `account/rateLimits/read`. Codex uses its own login. |
| Claude Code tokens in the last 5 hours and 7 days | `~/.claude/projects/**/*.jsonl` | Sums the `usage` of each assistant message once. Claude Code does not expose plan percentages locally, so this is spend, not "% left". |
| Running Claude Code sessions | `~/.claude/sessions/*.json` | The live session registry (busy / idle); falls back to recently written transcripts. |
| Recent Codex sessions | `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` | Session metadata (first line) and last write time. |

Prompts and message text are never collected. Folder paths are shortened to their last part unless you pass `--full-paths`.

## Install

```bash
npm install -g agent-control-center
```

Or run it from a clone:

```bash
git clone https://github.com/stronnectapp-debug/agent-control-center && cd agent-control-center && node src/cli.js status
```

## Use

```bash
acc status                 # this machine, readable
acc json                   # this machine, as JSON (for scripts and status bars)
acc serve                  # dashboard at http://127.0.0.1:7420
```

### Several machines

Pick a folder every machine syncs, then on each machine:

```bash
acc serve --dir ~/Dropbox/agent-control-center
```

`serve --dir` writes this machine's snapshot every minute and shows all of them. On a machine where you do not want a
dashboard, run `acc report --dir <folder>` from cron, launchd or Task Scheduler instead. Snapshots older than 15 minutes
are marked as stale.

### Options

| Option | Meaning |
|---|---|
| `--dir <folder>` | Shared folder for snapshots (`report`, `serve`). |
| `--port <n>` | Dashboard port (default 7420). The server only listens on 127.0.0.1. |
| `--no-codex` | Skip the Codex limits call. |
| `--full-paths` | Keep full folder paths instead of the last component. |
| `ACC_MACHINE` | Environment variable to override the machine name. |
| `CODEX_BIN` | Environment variable with the path to the `codex` binary, if it is not found automatically. |

## Snapshot format

```json
{
  "version": "0.1.0",
  "machine": "laptop",
  "platform": "darwin",
  "takenAt": "2026-01-15T12:00:00.000Z",
  "codex": {
    "plan": "plus",
    "session": { "usedPercent": 34, "resetsAt": "…", "windowMinutes": 300 },
    "weekly": { "usedPercent": 53, "resetsAt": "…", "windowMinutes": 10080 },
    "credits": null,
    "resetCredits": [{ "expiresAt": "…" }]
  },
  "claude": {
    "last5h": { "messages": 120, "input": 900, "output": 150000, "cacheRead": 20000000, "cacheWrite": 600000 },
    "last7d": { "…": "…" },
    "byModel": { "…": "…" }
  },
  "sessions": [{ "agent": "codex", "id": "…", "folder": "my-repo", "state": "working", "updatedAt": "…" }]
}
```

## Limitations

- The agents' local file layouts are not public APIs and can change between versions. Each reader fails soft:
  a missing or unknown file shows as "not found" rather than an error. Please open an issue when a new version breaks one.
- Claude Code plan limits (the "% left" you see in the app) are not available offline, so only token spend is shown.
- The Codex limits call starts `codex app-server` for a moment; it needs Codex to be signed in on that machine.

## Development

```bash
npm test
```

Tests use only temporary folders with made-up data. See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
