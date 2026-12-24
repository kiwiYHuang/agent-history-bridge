# Agent History Bridge

[简体中文](README.md)

**A universal Skill + local Web UI for migrating and merging conversation histories across Coding Agents.**

Read local histories from **Claude Code**, **Codex**, **OpenCode**, **WorkBuddy**, **CodeBuddy**, **Antigravity**, **Pi**, or Bridge v1 JSON, and import them into **Codex**, **Claude Code**, **OpenCode**, or **universal Markdown** (for Antigravity, Cursor, Pi, or any other agent).

Works without host-specific plugin APIs or background daemons—just Node.js 24+ on **macOS, Linux, and Windows**.

## Install

```bash
git clone https://github.com/kiwiYHuang/agent-history-bridge.git
cd agent-history-bridge
node install.mjs
# Also install into detected ~/.claude/skills and ~/.config/opencode/skills:
node install.mjs --all-agents
```

- **macOS**: double-click `Install.command`.
- **Windows**: run `powershell -ExecutionPolicy Bypass -File .\Install.ps1`.

## Launch Local UI

Ask your agent to run `history ui`, or start it directly:

```bash
node ~/.agents/skills/history/scripts/cli.mjs ui
# Dry-run with bundled sample data:
node history/scripts/cli.mjs ui --file examples/demo.json --no-open
```

Select your **Target Agent** (`Codex`, `Claude Code`, `OpenCode`, or `Markdown`), pick sessions, preview timelines, and commit with automatic backups and post-write verification.

## CLI Quick Reference

```bash
node ~/.agents/skills/history/scripts/cli.mjs targets
node ~/.agents/skills/history/scripts/cli.mjs show [query] [--source claude] [--project name]
node ~/.agents/skills/history/scripts/cli.mjs preview <id> [--tail 5]
node ~/.agents/skills/history/scripts/cli.mjs import <id...> [--target claude|codex|opencode|markdown] [--apply]
node ~/.agents/skills/history/scripts/cli.mjs merge <id1> <id2> [--target claude] [--name "Title"] [--apply]
node ~/.agents/skills/history/scripts/cli.mjs imports [--target claude]
node ~/.agents/skills/history/scripts/cli.mjs verify <id> [--target claude]
node ~/.agents/skills/history/scripts/cli.mjs stop
```

## Testing

```bash
node --test history/scripts/bridge.test.mjs tests/*.test.mjs
```

## License

MIT License. See [LICENSE](LICENSE).
