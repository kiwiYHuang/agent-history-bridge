# Codex Agent History Bridge

[中文](README.md) · [Download ZIP](https://github.com/kiwiYHuang/codex-agent-history-bridge/archive/refs/heads/main.zip) · [Sample data](examples/demo.json)

A community **Codex Skill** for finding local coding-agent conversations, combining overlapping histories, and continuing them in Codex under their original project folders. It runs from chat or a terminal and needs no background service.

> [!IMPORTANT]
> Imports write to Codex's internal SQLite index and JSONL session files. Back up your Codex data directory before your first import. Schema compatibility can change between releases.

## Install

Tested on macOS with Node.js 24 and Codex CLI 0.178.0-alpha.5. Requires Bash and Node.js 24 or newer. The launcher checks the Node runtime bundled with ChatGPT or Codex on macOS, then the system PATH. No npm dependencies. Native Windows support is untested.

```bash
git clone https://github.com/kiwiYHuang/codex-agent-history-bridge.git
cd codex-agent-history-bridge
bash Install.command
```

Alternatively, extract the ZIP and double-click `Install.command` on macOS. The installer copies the skill to `~/.agents/skills/history/` and stops if an unrelated skill already occupies that path. Type `$history help` in Codex or select **history** in the skill picker. If it doesn't appear, reopen Codex. See [OpenAI’s skills guide](https://learn.chatgpt.com/docs/build-skills).

## Local web interface

Send **`$history ui`** in Codex to open the local browser interface. Use `$history ui demo-shop` to prefill the search or `$history ui --all` to include Codex. The interface currently uses Simplified Chinese.

![Two fictional conversations combined into a four-message preview](docs/history-ui.png)

Filter by project or source and select conversations across filters. Choose automatic grouping, separate imports or one manual merge. Review the target folder and the paginated timeline before confirming. Changing the selection or merge settings invalidates the preview. Only **确认导入** (Confirm import) writes to Codex. The results include verification, links and the index backup location where applicable.

Only `$history ui` starts a listener. Installation and other commands leave it off. Run **`$history stop`** to release the port, even after closing the tab. Only one UI can run per CODEX_HOME.

From a terminal, run `bash ~/.agents/skills/history/scripts/launch.sh ui`. Add `--no-open` to print the URL without opening the browser. Keep the process running. The temporary address uses a random port on `127.0.0.1` and includes a private access key. Do not share it. Use **关闭服务** (Stop server) or Ctrl+C to exit. Closing the tab alone leaves the server active until one hour of inactivity.

## Try it without importing anything

Run these commands from the repository root. The sample contains two fictional conversations with one overlapping message. Using `--file` selects the export as the source.

```bash
bash history/scripts/launch.sh show --file examples/demo.json
bash history/scripts/launch.sh preview 37febdfe77 --file examples/demo.json
bash history/scripts/launch.sh merge 37febdfe77 73d1601664 --file examples/demo.json
```

Expect two rows and a read-only merge plan containing four messages. No installation is required to run this example.

## Chat commands

Replace `ID1` and `ID2` with short IDs returned by `show`. You can also ask Codex to “preview the first two results” or “merge these two chats as Checkout handoff.” Ask for a dry run if you only want a plan.

| Command | Action |
| --- | --- |
| `$history projects` | Group sources and counts by original folder |
| `$history show` | List the 15 most recent external conversations |
| `$history show checkout --source claude` | Filter by keyword and source |
| `$history show --project demo-shop --all` | Match a directory name or path and include Codex |
| `$history show --page 2 --limit 20` | Page through results, up to 100 per page |
| `$history preview ID1 --tail 5` | Preview the last five messages, up to 500 characters each. Use `--tools` for tool text |
| `$history import ID1 ID2` | Import selected chats, combining matching titles within a folder. Use `--separate` to keep them apart |
| `$history merge ID1 ID2 --name "Checkout handoff"` | Combine selected chats in chronological order under a custom title |
| `$history imports demo-shop` | Find previously imported conversations and open them by link |
| `$history verify THREAD_ID` | Check message order and consistency using the Codex ID from `imports` |

In a terminal, replace `$history` with `bash ~/.agents/skills/history/scripts/launch.sh`. Terminal imports and merges are dry runs unless you add `--apply`. In chat, the skill supplies that flag when you explicitly ask it to write.

## Sources and limitations

- Supported local sources include Claude Code (`claude`), WorkBuddy (`workbuddy`), CodeBuddy (`codebuddy`), Antigravity transcripts (`antigravity`), OpenCode SQLite (`opencode`) and Pi's current branch (`pi`). Use `--all` to include Codex and `merge --all` to combine an existing Codex chat with other records.
- For Bridge v1 JSON, repeat the same `--file "/path/to/export.json"` arguments when listing, previewing and importing. Cloud-only conversations must first be exported in a supported format.
- Existing folders are reused or registered as projects. Missing folders fall back to your home directory without creating a project. For cross-project merges specify `--folder "/absolute/destination"`. Check full paths when different projects share a name.
- Deduplication compares time, role and text across sources. Missing timestamps are estimated. Entirely untimed conversations also use shared opening messages to identify overlap. Exact interleaving may be impossible. Preview clipping does not truncate imports.
- Only readable user and assistant text and some tool records are transferred. Binary attachments, hidden reasoning, running tools and omitted source content are outside the scope of this tool. Use `--allow-partial` only after inspecting incomplete sources. Model context limits still apply.
- Source records are preserved. Repeating the same import skips an existing result. Changes to content, grouping or titles may create new threads. Imported chats retain historical dates. Check `$history imports` if they are absent from the top of the sidebar.
- Before creating new threads, the tool saves an index snapshot and plan under `$CODEX_HOME/history-bridge-backups/skill-*/`. The default home is `~/.codex`. This snapshot does not contain all session files. Stop if the local `state_5.sqlite` schema is incompatible.
- The scripts process local files. Titles, paths and excerpts returned to Codex can enter model context. Import only trusted histories. Use synthetic examples in issue reports and keep credentials, backups and real transcripts private.

## Updates, removal and tests

Run `git pull --ff-only` followed by `bash Install.command` to update. To uninstall, remove only `~/.agents/skills/history/`. Imported chats remain in Codex.

```bash
node --test history/scripts/bridge.test.mjs tests/*.test.mjs
# Optional integration test with Python 3, Node and Codex CLI on PATH
(cd history/scripts && python3 smoke.py)
```

The integration test uses a temporary Codex home to check project assignment, reading, pagination and resuming a conversation.

The scanner is adapted from [Antigravity Agent History Bridge](https://github.com/kiwiYHuang/Antigravity-agent-history-bridge). The JSON reader supports [DSH Agent History Bridge](https://github.com/kiwiYHuang/dsh-agent-history-bridge) v1 exports. [MIT License](LICENSE).
