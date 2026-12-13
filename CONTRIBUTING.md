# Contributing

Thanks for helping. A few ground rules keep the project small and safe:

1. **No runtime dependencies.** Node.js built-ins only.
2. **Read-only.** Nothing may write to `~/.claude`, `~/.codex` or any agent setting, or read a credential.
3. **Fail soft.** If an agent changes its file layout, the reader returns `null` or an empty list, never throws.
4. **Tests with made-up data.** Never commit real transcripts, session files or snapshots. Use temporary folders as in `test/`.

## Workflow

```bash
npm test
node src/cli.js status
node src/cli.js serve --port 7421
```

Open a pull request with a short description of what changed and, if you add support for a new agent or file format,
a test fixture that shows the format.
