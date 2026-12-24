# Agent History Bridge

简体中文 · [繁體中文](README.zh-TW.md) · [English](README.en.md)

**通用的跨 Coding Agent 历史对话桥接 Skill + 本地图形界面。**

将 **Claude Code**、**Codex**、**OpenCode**、**WorkBuddy**、**CodeBuddy**、**Antigravity**、**Pi** 等工具的本地历史对话自由迁移、合并到你正在使用的目标 Agent（支持原生写入 **Codex**、**Claude Code**、**OpenCode**，或导出为 **通用 Markdown** 供任意 Agent 接续上下文）。

无需特定 IDE 插件模式，也无需常驻后台服务——安装后在任意支持 Skills 的 Agent 中要求打开 `history ui`（或在 Codex 中输入 `$history ui`），即可在 `127.0.0.1` 打开本机可视化操作界面。

> [!IMPORTANT]
> 本项目由社区维护。写入目标 Agent 的本地数据库或会话文件前会自动备份，但兼容性仍取决于对应 Agent 的版本。首次写入前建议备份目标数据目录；只想试用时，可以先运行下方的[只读示例](#用示例试跑)。

## 安装（macOS / Linux / Windows 通用）

需要 **Node.js 24 或更高版本**，无需 `npm install`。

```bash
git clone https://github.com/kiwiYHuang/agent-history-bridge.git
cd agent-history-bridge

# 方式一：跨平台通用安装（推荐，macOS / Linux / Windows 均适用）
node install.mjs

# 同时安装到本机已检测到的 ~/.claude/skills 与 ~/.config/opencode/skills：
node install.mjs --all-agents
```

- **macOS**：也可下载 ZIP 解压后双击 `Install.command`。
- **Windows**：也可运行 `powershell -ExecutionPolicy Bypass -File .\Install.ps1`。

默认将 `history/` 安装到 `~/.agents/skills/history/`（若已存在非本工具安装的同名 Skill，安装会停止并保留原文件）。

## 图形界面

在聊天框告诉你的 Agent **「打开 history ui」**（Codex 中可直接输入 **`$history ui`**），或直接从终端启动：

```bash
node ~/.agents/skills/history/scripts/cli.mjs ui
# 仅使用仓库自带的虚构示例（不扫描本机历史）
node history/scripts/cli.mjs ui --file examples/demo.json --no-open
```

![本地图形界面示例](docs/history-ui.png)

1. 在右上角选择 **导入目标**（`Codex`、`Claude Code`、`OpenCode` 或 `通用 Markdown`；默认自动检测当前宿主 Agent）。
2. 按标题、来源或项目筛选并勾选对话，支持跨来源、跨项目选择。
3. 选择「同目录下合并同名对话」「每条单独导入」或「手动合并为一条」，点击 **「生成预览」** 检查时间线与目标目录。
4. 点击 **「确认导入」** 才会实际写入，完成后自动校验并显示打开链接、恢复命令（如 `claude --resume <ID>` / `opencode -s <ID>`）或导出的 Markdown 路径。用完点击 **「关闭服务」**。

每次启动仅监听 `127.0.0.1` 随机端口并附带一次性访问凭证，一小时无请求自动退出；也可随时运行 `history stop` 停止。

## 用示例试跑（只读）

```bash
node history/scripts/cli.mjs show --file examples/demo.json
node history/scripts/cli.mjs preview 37febdfe77 --file examples/demo.json
node history/scripts/cli.mjs merge 37febdfe77 73d1601664 --file examples/demo.json --target claude
```

## 支持的来源与目标

### 可读取的来源（Source）

| 来源 | `--source` | 读取范围 |
| --- | --- | --- |
| Claude Code | `claude` | 本机 `~/.claude/projects` JSONL、`custom-title.json` 与 `memory/*.md` |
| Codex | `codex` | 本机 `~/.codex/sessions` 与 `state_5.sqlite` |
| OpenCode | `opencode` | 本机 `opencode.db`（兼容新旧 SQLite 表结构） |
| WorkBuddy / CodeBuddy | `workbuddy` / `codebuddy` | 本机项目逐字稿与数据库标题 |
| Antigravity | `antigravity` | 本机可读取的 `transcript.jsonl` |
| Pi | `pi` | 本机 JSONL 会话当前分支 |
| Bridge v1 JSON | `--file` | 兼容 `version: 1`、`tasks` 导出格式 |

### 可写入的目标（`--target`）

| 目标 | `--target` | 写入方式与续聊方式 |
| --- | --- | --- |
| **Codex** | `codex` | 写入 `rollout-*.jsonl` + `state_5.sqlite`（自动备份），通过 `codex://threads/<ID>` 打开 |
| **Claude Code** | `claude` | 写入 `~/.claude/projects/<encoded-cwd>/<ID>.jsonl` + `custom-title.json`，通过 `claude --resume <ID>` 续聊 |
| **OpenCode** | `opencode` | 写入 `opencode.db`（自动检测 `session_v2` / `session` 表结构并备份），通过 `opencode -s <ID>` 续聊 |
| **通用 Markdown** | `markdown` | 导出到 `~/.agent-history-bridge/exports/*.md`，适用于 Antigravity、Cursor、Pi 或任意其他 Agent |

## 命令速查

```bash
node ~/.agents/skills/history/scripts/cli.mjs <子命令> [参数]
```

| 子命令 | 用途 |
| --- | --- |
| `ui [关键词] [--target 目标] [--all] [--no-open]` | 打开本地图形界面 |
| `stop` | 停止本地图形界面并释放端口 |
| `targets` | 查看支持的导入目标及本机检测状态 |
| `show [关键词] [--source claude] [--project demo-shop]` | 列出本机可迁移的历史会话 |
| `projects [关键词]` | 按真实项目目录统计来源与条数 |
| `preview ID1 [--tail 5] [--tools]` | 只读预览末尾消息 |
| `import ID1 ID2 [--target 目标] [--separate] [--apply]` | 按目录合并同名对话（默认预演，加 `--apply` 才写入） |
| `merge ID1 ID2 [--target 目标] [--name "标题"] [--folder 路径] [--apply]` | 手动合并为一条会话 |
| `imports [关键词] [--target 目标]` | 列出已由本工具导入的会话与打开方式 |
| `verify ID [--target 目标]` | 核对已写入会话的消息完整性与时间顺序 |

## 数据安全与保护

- **默认只读**：`import` 与 `merge` 默认仅预演，显式传入 `--apply` 或在界面点击「确认导入」才会写入。
- **自动备份**：写入 `state_5.sqlite`（Codex）或 `opencode.db`（OpenCode）前自动创建 SQLite 备份与 `plan.json`。
- **幂等防重**：相同内容与目标目录重复导入时自动跳过，不产生重复会话，且始终保留原始记录。
- **纯本地运行**：所有扫描、合并与 Web UI 均在本机执行，不上传任何对话数据至第三方服务。

## 常见问题

- **如何更新与卸载？** 在仓库目录执行 `git pull --ff-only` 后重新运行 `node install.mjs`。卸载请运行 `node install.mjs --uninstall`（若曾使用 `--all-agents`，请一并加上 `--all-agents`），已导入的会话会保留。
- **跨平台支持？** 通过 Node.js 24 原生支持 macOS、Linux 与 Windows，无需 Bash 或第三方 npm 依赖。

## 开发与测试

```bash
node --test history/scripts/bridge.test.mjs tests/*.test.mjs
```

## 许可

MIT License. See [LICENSE](LICENSE).
