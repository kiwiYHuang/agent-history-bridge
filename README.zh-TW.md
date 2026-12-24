# Agent History Bridge

[简体中文](README.md) · 繁體中文 · [English](README.en.md)

**通用的跨 Coding Agent 歷史對話橋接 Skill + 本機圖形介面。**

將 **Claude Code**、**Codex**、**OpenCode**、**WorkBuddy**、**CodeBuddy**、**Antigravity**、**Pi** 等工具的本機歷史對話自由遷移、合併到你正在使用的目標 Agent（支援原生寫入 **Codex**、**Claude Code**、**OpenCode**，或匯出為 **通用 Markdown** 供任意 Agent 接續上下文）。

無需特定 IDE 外掛模式，也無需常駐背景服務——安裝後在任意支援 Skills 的 Agent 中要求開啟 `history ui`（或在 Codex 中輸入 `$history ui`），即可在 `127.0.0.1` 開啟本機視覺化操作介面。

> [!IMPORTANT]
> 本專案由社群維護。寫入目標 Agent 的本機資料庫或會話檔案前會自動備份，但相容性仍取決於對應 Agent 的版本。首次寫入前建議先備份目標資料目錄；若只想試用，可先執行下方的[唯讀範例](#用範例試跑)。

## 安裝（macOS / Linux / Windows 通用）

需要 **Node.js 24 或以上版本**，無需執行 `npm install`。

```bash
git clone https://github.com/kiwiYHuang/agent-history-bridge.git
cd agent-history-bridge

# 方式一：跨平台通用安裝（推薦，macOS / Linux / Windows 皆適用）
node install.mjs

# 若希望同時安裝到本機已偵測到的 ~/.claude/skills 與 ~/.config/opencode/skills：
node install.mjs --all-agents
```

- **macOS**：也可下載 ZIP 解壓後雙擊 `Install.command`。
- **Windows**：也可執行 `powershell -ExecutionPolicy Bypass -File .\Install.ps1`。

預設會將 `history/` 安裝到 `~/.agents/skills/history/`（若已存在非本工具安裝的同名 Skill，安裝會停止並保留原檔案）。

## 圖形介面

在聊天框告訴你的 Agent **「開啟 history ui」**（Codex 中可直接輸入 **`$history ui`**），或直接從終端機啟動：

```bash
node ~/.agents/skills/history/scripts/cli.mjs ui
# 僅使用倉庫內建的虛構範例（不掃描本機歷史）
node history/scripts/cli.mjs ui --file examples/demo.json --no-open
```

![本機圖形介面範例](docs/history-ui.png)

1. 在右上角選擇 **匯入目標**（`Codex`、`Claude Code`、`OpenCode` 或 `通用 Markdown`；預設會自動偵測目前宿主 Agent）。
2. 依標題、來源或專案篩選並勾選對話，支援跨來源、跨專案選取。
3. 選擇「同目錄下合併同名對話」「每條單獨匯入」或「手動合併為一條」，點擊 **「生成預覽」** 檢查時間軸與目標目錄。
4. 點擊 **「確認匯入」** 才會實際寫入，完成後自動校驗並顯示開啟連結、恢復指令（如 `claude --resume <ID>` / `opencode -s <ID>`）或匯出的 Markdown 路徑。用完點擊 **「關閉服務」**。

每次啟動僅監聽 `127.0.0.1` 隨機連接埠並附帶一次性存取憑證，一小時無請求自動結束；也可隨時執行 `history stop` 停止。

## 用範例試跑（唯讀）

```bash
node history/scripts/cli.mjs show --file examples/demo.json
node history/scripts/cli.mjs preview 37febdfe77 --file examples/demo.json
node history/scripts/cli.mjs merge 37febdfe77 73d1601664 --file examples/demo.json --target claude
```

## 支援的來源與目標

### 可讀取的來源（Source）

| 來源 | `--source` | 讀取範圍 |
| --- | --- | --- |
| Claude Code | `claude` | 本機 `~/.claude/projects` JSONL、`custom-title.json` 與 `memory/*.md` |
| Codex | `codex` | 本機 `~/.codex/sessions` 與 `state_5.sqlite` |
| OpenCode | `opencode` | 本機 `opencode.db`（相容新舊 SQLite 資料表結構） |
| WorkBuddy / CodeBuddy | `workbuddy` / `codebuddy` | 本機專案逐字稿與資料庫標題 |
| Antigravity | `antigravity` | 本機可讀取的 `transcript.jsonl` |
| Pi | `pi` | 本機 JSONL 會話目前分支 |
| Bridge v1 JSON | `--file` | 相容 `version: 1`、`tasks` 匯出格式 |

### 可寫入的目標（`--target`）

| 目標 | `--target` | 寫入方式與續聊方式 |
| --- | --- | --- |
| **Codex** | `codex` | 寫入 `rollout-*.jsonl` + `state_5.sqlite`（自動備份），透過 `codex://threads/<ID>` 開啟 |
| **Claude Code** | `claude` | 寫入 `~/.claude/projects/<encoded-cwd>/<ID>.jsonl` + `custom-title.json`，透過 `claude --resume <ID>` 續聊 |
| **OpenCode** | `opencode` | 寫入 `opencode.db`（自動偵測 `session_v2` / `session` 結構並備份），透過 `opencode -s <ID>` 續聊 |
| **通用 Markdown** | `markdown` | 匯出至 `~/.agent-history-bridge/exports/*.md`，適用於 Antigravity、Cursor、Pi 或任意其他 Agent |

## 指令速查

```bash
node ~/.agents/skills/history/scripts/cli.mjs <子指令> [參數]
```

| 子指令 | 用途 |
| --- | --- |
| `ui [關鍵字] [--target 目標] [--all] [--no-open]` | 開啟本機圖形介面 |
| `stop` | 停止本機圖形介面並釋放連接埠 |
| `targets` | 查看支援的匯入目標及本機偵測狀態 |
| `show [關鍵字] [--source claude] [--project demo-shop]` | 列出本機可遷移的歷史會話 |
| `projects [關鍵字]` | 依真實專案目錄統計來源與筆數 |
| `preview ID1 [--tail 5] [--tools]` | 唯讀預覽末尾訊息 |
| `import ID1 ID2 [--target 目標] [--separate] [--apply]` | 依目錄合併同名對話（預設預演，加 `--apply` 才寫入） |
| `merge ID1 ID2 [--target 目標] [--name "標題"] [--folder 路徑] [--apply]` | 手動合併為一條會話 |
| `imports [關鍵字] [--target 目標]` | 列出已由本工具匯入的會話與開啟方式 |
| `verify ID [--target 目標]` | 核對已寫入會話的訊息完整性與時間順序 |

## 資料安全與保護

- **預設唯讀**：`import` 與 `merge` 預設僅預演，明確加上 `--apply` 或於介面點擊「確認匯入」才會實際寫入。
- **自動備份**：寫入 `state_5.sqlite`（Codex）或 `opencode.db`（OpenCode）前會自動建立 SQLite 備份與 `plan.json`。
- **冪等防重**：相同內容與目標目錄重複匯入時自動跳過，不產生重複會話，且始終保留原始紀錄。
- **純本機執行**：所有掃描、合併與 Web UI 皆在本機執行，不上傳任何對話資料至第三方服務。

## 常見問題

- **如何更新與解除安裝？** 在倉庫目錄執行 `git pull --ff-only` 後重新執行 `node install.mjs`。解除安裝請執行 `node install.mjs --uninstall`（若曾使用 `--all-agents`，請一併加上 `--all-agents`），已匯入的會話會保留。
- **跨平台支援？** 透過 Node.js 24 原生支援 macOS、Linux 與 Windows，無需 Bash 或第三方 npm 相依套件。

## 開發與測試

```bash
node --test history/scripts/bridge.test.mjs tests/*.test.mjs
```

## 授權

MIT License. See [LICENSE](LICENSE).
