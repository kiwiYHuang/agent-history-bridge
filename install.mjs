#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as fs from 'node:fs'

const rootDir = dirname(fileURLToPath(import.meta.url))
const srcDir = join(rootDir, 'history')
const marker = '.history-bridge'

const major = Number(process.versions.node.split('.')[0])
if (major < 24) {
  console.error(`Node.js 24+ required (current: v${process.versions.node}).`)
  process.exit(1)
}

const { values: v } = parseArgs({
  options: {
    dir: { type: 'string' },
    'all-agents': { type: 'boolean' },
    uninstall: { type: 'boolean' },
    help: { type: 'boolean' },
  },
})

if (v.help) {
  console.log(`Usage: node install.mjs [options]
  --dir <path>      Install into a specific skills directory (default: ~/.agents/skills/history)
  --all-agents      Also install/link into detected agent skill dirs (~/.claude/skills, ~/.config/opencode/skills)
  --uninstall       Remove installed Agent History Bridge skill directories`)
  process.exit(0)
}

const home = process.env.HOME || process.env.USERPROFILE || homedir()

function targetDirs() {
  if (v.dir) return [resolve(v.dir)]
  const dirs = [join(home, '.agents', 'skills', 'history')]
  if (v['all-agents']) {
    const candidates = [
      { root: process.env.CLAUDE_CONFIG_DIR || join(home, '.claude'), sub: 'skills' },
      { root: join(home, '.config', 'opencode'), sub: 'skills' },
    ]
    for (const c of candidates) {
      if (fs.existsSync(c.root)) dirs.push(join(c.root, c.sub, 'history'))
    }
  }
  return [...new Set(dirs)]
}

function isOwned(dest) {
  const stat = fs.lstatSync(dest, { throwIfNoEntry: false })
  if (!stat) return true
  if (stat.isSymbolicLink()) return false
  return fs.existsSync(join(dest, marker))
}

if (v.uninstall) {
  for (const dest of targetDirs()) {
    if (!fs.existsSync(dest)) continue
    if (!isOwned(dest)) {
      console.error(`跳过非本工具安装的目录：${dest}`)
      continue
    }
    fs.rmSync(dest, { recursive: true, force: true })
    console.log(`已卸载：${dest}`)
  }
  process.exit(0)
}

// Sanity check CLI before copying
execFileSync(process.execPath, [join(srcDir, 'scripts', 'cli.mjs'), 'help'], {
  stdio: 'ignore',
})

for (const dest of targetDirs()) {
  if (!isOwned(dest)) {
    console.error(`已有其他同名 Skill，未覆盖：${dest}`)
    process.exit(1)
  }
  fs.mkdirSync(dirname(dest), { recursive: true })
  if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true })
  fs.cpSync(srcDir, dest, { recursive: true })
  console.log(`已安装通用 Skill 至：${dest}`)
}

console.log(
  '安装完成。现在可在 Claude Code、Codex、OpenCode、Antigravity 等 Agent 中输入 "history ui" 或 "$history ui" 打开本地图形界面。',
)
