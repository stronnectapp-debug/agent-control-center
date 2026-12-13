# Security

Agent Control Center is designed to be safe to run on a machine that holds credentials for coding agents.

## What it does and does not do

- It **reads** files under `~/.claude` (session registry and transcripts) and `~/.codex/sessions`.
- It **starts** `codex app-server` and sends exactly two requests: `initialize` and `account/rateLimits/read`.
  It never calls anything that spends credits or changes the account.
- It **never reads** `~/.codex/auth.json`, `~/.claude/.credentials.json`, the system keychain or any token.
- It **never opens a network connection** of its own. The dashboard server listens on `127.0.0.1` only and accepts `GET` only.
- Snapshots contain counts, percentages, timestamps, session ids and folder names. No prompt or message text.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting ("Report a vulnerability" in the Security tab) rather than a public issue.
You should get an answer within a week.
