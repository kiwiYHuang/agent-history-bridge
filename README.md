# Codex Agent History Bridge

[English](README.en.md) · [下载 ZIP](https://github.com/kiwiYHuang/codex-agent-history-bridge/archive/refs/heads/main.zip) · [命令速查](#命令速查) · [常见问题](#常见问题)

把 Claude Code、WorkBuddy、Antigravity 等工具里的本地对话带到 Codex，按原项目文件夹归类，打开后可以查看历史、继续提问。

这是一个独立的 **Codex Skill**。安装后在聊天框输入 **`$history ui`** 打开本地操作界面，或用 `$history show` 直接在聊天中查询。无需额外客户端或常驻服务。

> [!IMPORTANT]
> 本项目由社区维护。导入会直接写入 Codex 内部的 SQLite 索引和 JSONL 会话文件，兼容性取决于 Codex 版本。首次使用前请备份 Codex 数据目录。只想试用时，可以先运行下方的[只读示例](#用示例试跑)。

## 安装

已在 **macOS、Node.js 24 和 Codex CLI 0.178.0-alpha.5** 上测试。需要 Bash 和 Node.js 24 或更高版本。启动器优先使用 Mac 上 ChatGPT 或 Codex 自带的 Node.js，再尝试系统 PATH。无需 `npm install`。Windows 原生环境尚未验证。

下载 ZIP 并解压，在项目根目录双击 `Install.command`。也可以使用终端：

```bash
git clone https://github.com/kiwiYHuang/codex-agent-history-bridge.git
cd codex-agent-history-bridge
bash Install.command
```

安装器把 `history/` 复制到 `~/.agents/skills/history/`。若已存在其他同名 Skill，安装会停止并保留原文件。在 Codex 输入 `$history help`，或从技能选择器中选择 **history**。如果列表未刷新，重新打开 Codex。参见 [OpenAI Skills 文档](https://learn.chatgpt.com/docs/build-skills)。

## 图形界面

在 Codex 聊天框发送 **`$history ui`**。也可以用 `$history ui demo-shop` 预填搜索，或用 `$history ui --all` 包含 Codex 历史。

![示例：选择两个来源，预览合并后的四条消息](docs/history-ui.png)

1. 按标题、来源或项目筛选并勾选对话。切换筛选条件会保留勾选，点击「只看已选」核对范围。
2. 选择同目录同名合并、单独导入或手动合并。跨项目合并时，从已选记录的现有目录中选择一个目标。
3. 点击「生成预览」，展开结果检查时间线和目标目录。长对话每页 30 条，可以跳到最新一页。更改选择或选项后需要重新预览。
4. 点击「确认导入」才会写入。完成后可查看校验结果、备份位置和会话链接。用完点击「关闭服务」。

从终端启动可运行：

```bash
bash ~/.agents/skills/history/scripts/launch.sh ui
# 在仓库目录中，仅查看虚构示例，手动打开终端显示的完整链接
bash history/scripts/launch.sh ui --file examples/demo.json --no-open
```

只有 `$history ui` 会启动服务。安装、查询和导入都不会启动它。同一 CODEX_HOME 同时只运行一个界面。用 **`$history stop`** 停止并释放端口，未运行时会直接提示。

每次启动会在 `127.0.0.1` 随机端口提供临时页面。默认打开系统浏览器，`--no-open` 仅打印链接。完整链接包含访问凭证，请勿分享。请保持启动进程运行，关闭页面不会立即停止服务。点击「关闭服务」、在终端按 Ctrl+C 或一小时没有请求时服务退出。示例模式也可写入，请仅预览，除非你确实需要导入示例。

## 第一次使用

假设你在多个工具中做过一个名为 `demo-shop` 的项目，想把分散的结账功能讨论合成一条对话。

1. 输入 `$history projects demo-shop`，确认目录。
2. 输入 `$history show --project demo-shop`，查看编号、标题、来源和时间。
3. 接着说「预览刚才第 1 条和第 2 条的最后 5 则消息」。
4. 核实内容后说「把这两条合并导入，标题叫结账功能交接」。想先检查结果可说「只预演，不写入」。
5. 输入 `$history imports demo-shop`，点击返回的会话链接。导入保留历史日期，旧对话未必排在侧栏顶部。

### 用示例试跑

仓库附带 [两段虚构的对话](examples/demo.json)。在仓库根目录运行以下命令，无需安装 Skill，也不会写入 Codex。指定 `--file` 会使用导出文件作为对话来源。

```bash
bash history/scripts/launch.sh show --file examples/demo.json
bash history/scripts/launch.sh preview 37febdfe77 --file examples/demo.json
bash history/scripts/launch.sh merge 37febdfe77 73d1601664 --file examples/demo.json
```

第一条命令列出两段对话。它们共含五条消息，其中一条重复。最后一条命令应返回 `"readOnly": true` 和 `"count": 4`。

## 命令速查

以下是 **Codex 聊天框** 中的写法。把 `ID1` 和 `ID2` 换成 `show` 返回的短编号。只需列出或预览时不会导入对话。

| 命令 | 用途 |
| --- | --- |
| `$history ui [关键词]` | 打开本地图形界面，可预填搜索 |
| `$history stop` | 停止本地服务，释放端口 |
| `$history help` | 显示帮助 |
| `$history projects` | 按原目录统计来源、数量和最近时间 |
| `$history show` | 默认列出最近 15 条外部对话 |
| `$history show checkout --source claude` | 按关键词和来源筛选 |
| `$history show --project demo-shop --all` | 精确匹配目录名或路径，包含 Codex 会话 |
| `$history show --page 2 --limit 20` | 翻页，每页最多 100 条 |
| `$history preview ID1 --tail 5` | 查看最后 5 则消息，每则最多显示 500 个字符。加 `--tools` 显示工具文字 |
| `$history import ID1 ID2` | 导入选中记录，同目录同名自动合并。加 `--separate` 可分开保存 |
| `$history merge ID1 ID2 --name "结账功能交接"` | 把选中记录按时间合为一条，可指定标题 |
| `$history imports demo-shop` | 查找经本工具导入的会话和打开链接 |
| `$history verify THREAD_ID` | 用 `imports` 返回的 Codex 会话 ID 核对消息和时间顺序 |

**终端模式**用 `bash ~/.agents/skills/history/scripts/launch.sh` 替代 `$history`。终端里的 `import` 和 `merge` 默认只预演，显式加 `--apply` 才写入。聊天中明确要求导入或合并时，Skill 会代为使用该参数。

## 支持的来源

| 来源 | `--source` | 读取范围 |
| --- | --- | --- |
| Claude Code | `claude` | 本机项目 JSONL，区分复用主会话 ID 的分支 |
| WorkBuddy、CodeBuddy | `workbuddy`、`codebuddy` | 本地项目历史 |
| Antigravity | `antigravity` | 可读取的 transcript，结合本机索引识别工作目录 |
| OpenCode | `opencode` | 本地 SQLite 数据库 |
| Pi | `pi` | 本地会话的当前分支 |
| Codex | `codex` | 通过 `--all` 或 `--source codex` 列出。与其他记录合并时使用 `merge --all` |
| Bridge v1 JSON | 使用 `--file` | 可读取两个参考项目导出的 `version: 1`、`tasks` 格式，可多次指定文件 |

使用 JSON 时，查询、预览和导入都要传相同的文件参数。部分压缩历史还需要可用的 Zstandard 解码支持。

## 合并与数据保护

- **项目归类**　按实际目录复用或创建项目。目录不存在时不创建空项目，工作目录回退到用户主目录。跨项目合并请传 `--folder "/目标绝对路径"`。同名文件夹可能属于不同仓库，请核对完整路径。
- **去重规则**　跨来源比较时间、角色和正文，保留同一会话里在不同时间重复说过的话。缺少时间时参考相邻消息或会话更新时间；完全无时间的副本还会比较相同开头。推算时间不能保证还原交错顺序。自动匹配标题兼容大小写及少量简繁体、空格差异。
- **保留原文**　预览长度不会限制导入。可导入解析出的用户、助手文字及部分工具记录。图片、隐藏推理、来源已删减的内容、工具运行状态不保证迁移。续聊仍受模型上下文窗口限制。来源标记为不完整时，检查后可用 `--allow-partial`。
- **重复导入**　相同输入和分组会跳过已存在的结果。标题、来源、内容或分组变化可能产生新会话。原始会话不会被自动删除或归档。同一份历史被多个工具转存时，请先预览，避免选入只有导入提示的副本。
- **备份**　写入新会话前在 `$CODEX_HOME/history-bridge-backups/skill-*/` 保存索引快照与计划清单，默认 `CODEX_HOME` 为 `~/.codex`。快照不含全部历史文件。不要直接用旧索引覆盖仍在变化的数据库。
- **隐私**　脚本在本机处理文件，无需上传历史到第三方服务。在 Codex 对话里查询时，返回的路径、标题和预览可能进入模型上下文。只导入可信的历史。提交问题时请使用虚构示例，勿上传真实会话、数据库、备份、密钥或个人路径。

## 常见问题

**列表为空怎么办？** 检查来源是否在当前用户下保存了本地历史。先运行 `$history projects`，再去掉筛选条件。只保存在云端的历史需先导出为支持的格式。

**导入后找不到会话？** 运行 `$history imports`，按返回的链接打开。用 `verify` 核对本地文件。它能比较展示消息和续聊记录，不能证明上游没有遗漏内容。

**提示缺少数据库或字段？** 先在 Codex 建立一次普通对话，检查 `CODEX_HOME`。如果当前版本未使用兼容的 `state_5.sqlite`，请停止写入并报告版本信息。

**如何更新和卸载？** 在克隆目录执行 `git pull --ff-only` 后重新运行 `bash Install.command`。卸载时仅移除 `~/.agents/skills/history/`，已导入的对话会保留。

## 开发与测试

```bash
node --test history/scripts/bridge.test.mjs tests/*.test.mjs
# 可选：需要 Python 3 和 PATH 中可用的 codex、node
(cd history/scripts && python3 smoke.py)
```

第一组测试使用虚构数据和临时目录。第二组启动本机 Codex app-server，在临时 `CODEX_HOME` 中验证读取、分页、项目归属和恢复会话。

## 致谢与许可

扫描器改编自 [Antigravity Agent History Bridge](https://github.com/kiwiYHuang/Antigravity-agent-history-bridge)，兼容 [DSH Agent History Bridge](https://github.com/kiwiYHuang/dsh-agent-history-bridge) 的 v1 导出格式。采用 [MIT License](LICENSE)。
