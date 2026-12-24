# Agent History Bridge

[简体中文](README.md) · [繁體中文](README.zh-TW.md) · English

**A universal Skill + local Web UI for migrating and merging conversation histories across Coding Agents.**

Read local histories from **Claude Code**, **Codex**, **OpenCode**, **WorkBuddy**, **CodeBuddy**, **Antigravity**, **Pi**, or Bridge v1 JSON, and import them into **Codex**, **Claude Code**, **OpenCode**, or **universal Markdown** (for Antigravity, Cursor, Pi, or any other agent).

No host-specific plugin API or always-on background daemon required—just **Node.js 24+** on **macOS, Linux, and Windows**.

> [!IMPORTANT]
> Community-maintained project. Automatic backups are taken before writing to SQLite databases, though compatibility depends on upstream agent versions. Back up your target data directory before your first write, or try the [read-only demo](#try-the-read-only-demo) first.

## Install (macOS / Linux / Windows)

Requires **Node.js 24+** (zero external npm dependencies).

```bash
git clone https://github.com/kiwiYHuang/agent-history-bridge.git
cd agent-history-bridge

# Cross-platform universal install (recommended)
node install.mjs

# Also install into detected ~/.claude/skills and ~/.config/opencode/skills:
node install.mjs --all-agents
```

- **macOS**: you can also double-click `Install.command`.
- **Windows**: you can also run `powershell -ExecutionPolicy Bypass -File .\Install.ps1`.

Installs `history/` into `~/.agents/skills/history/` by default without overwriting unrelated skills.

## Local Web UI

Ask your agent to open `history ui` (or type `$history ui` in Codex), or launch it from a terminal:

```bash
node ~/.agents/skills/history/scripts/cli.mjs ui
# Preview with bundled sample data only (does not scan local histories):
node history/scripts/cli.mjs ui --file examples/demo.json --no-open
```

![Local Web UI screenshot](docs/history-ui.png)

1. Choose the **Import Target** (`Codex`, `Claude Code`, `OpenCode`, or `Markdown`; defaults to the detected host agent).
2. Filter and pick conversations across sources and projects.
3. Choose merge mode (`same`, `separate`, or `merge`) and click **Generate Preview** to inspect timelines and target folders.
4. Click **Confirm Import** to write, verify, and view the open link, resume command (`claude --resume <ID>` / `opencode -s <ID>`), or exported Markdown path. Click **Close Server** when finished.

The server binds only to `127.0.0.1` on an ephemeral port with a one-time access token and auto-exits after 1 hour of inactivity (or immediately via `history stop`).

## Try the Read-Only Demo

```bash
node history/scripts/cli.mjs show --file examples/demo.json
node history/scripts/cli.mjs preview 37febdfe77 --file examples/demo.json
node history/scripts/cli.mjs merge 37febdfe77 73d1601664 --file examples/demo.json --target claude
```

## Supported Sources & Targets

### Readable Sources (`--source`)

| Source | Flag | Scope |
| --- | --- | --- |
| Claude Code | `claude` | Local `~/.claude/projects` JSONL, `custom-title.json`, and `memory/*.md` |
| Codex | `codex` | Local `~/.codex/sessions` and `state_5.sqlite` |
| OpenCode | `opencode` | Local `opencode.db` (supports both `session_v2` and legacy `session` schemas) |
| WorkBuddy / CodeBuddy | `workbuddy` / `codebuddy` | Local transcripts and DB titles |
| Antigravity | `antigravity` | Readable local `transcript.jsonl` logs |
| Pi | `pi` | Active branch of local JSONL sessions |
| Bridge v1 JSON | `--file` | Compatible with `version: 1` `tasks` exports |

### Writable Targets (`--target`)

| Target | Flag | Write Format & Resume |
| --- | --- | --- |
| **Codex** | `codex` | Writes `rollout-*.jsonl` + `state_5.sqlite` (auto-backed up); opens via `codex://threads/<ID>` |
| **Claude Code** | `claude` | Writes `~/.claude/projects/<encoded-cwd>/<ID>.jsonl` + `custom-title.json`; resumes via `claude --resume <ID>` |
| **OpenCode** | `opencode` | Writes `opencode.db` (auto-detects schema + backup); resumes via `opencode -s <ID>` |
| **Universal Markdown** | `markdown` | Exports to `~/.agent-history-bridge/exports/*.md` for Antigravity, Cursor, Pi, or any agent |

## CLI Quick Reference

```bash
node ~/.agents/skills/history/scripts/cli.mjs <command> [options]
```

| Command | Description |
| --- | --- |
| `ui [query] [--target <t>] [--all] [--no-open]` | Launch local Web UI |
| `stop` | Stop the running local Web UI |
| `targets` | Show supported targets and local availability |
| `show [query] [--source claude] [--project name]` | List local conversations |
| `projects [query]` | Group local conversations by real project directory |
| `preview <id...> [--tail 5] [--tools]` | Read-only preview of recent messages |
| `import <id...> [--target <t>] [--separate] [--apply]` | Import and auto-merge matching titles per folder (dry-run by default) |
| `merge <id1> <id2> [--target <t>] [--name "Title"] [--folder <path>] [--apply]` | Manually merge conversations into one |
| `imports [query] [--target <t>]` | List conversations imported by this bridge |
| `verify <id> [--target <t>]` | Verify written messages and chronological order |

## Safety & Privacy

- **Read-only by default**: `import` and `merge` perform a dry-run unless `--apply` is explicitly passed.
- **Automatic backups**: Creates SQLite backups + `plan.json` before modifying `state_5.sqlite` or `opencode.db`.
- **Idempotent**: Re-importing identical sessions skips duplicates and never modifies original source histories.
- **100% local**: Runs entirely on your machine with no external network requests.

## Uninstall

```bash
node install.mjs --uninstall
# Add --all-agents if installed with --all-agents
```

## Testing

```bash
node --test history/scripts/bridge.test.mjs tests/*.test.mjs
```

## License

MIT License. See [LICENSE](LICENSE).
