import { parseArgs } from 'node:util'
import { createHash } from 'node:crypto'
import { basename, isAbsolute, resolve } from 'node:path'

import { catalog, plan } from './bridge.mjs'
import {
  TARGET_NAMES,
  detectTarget,
  getAdapter,
  listTargets,
} from './targets.mjs'

const help = `history ui [关键词] [--target codex|claude|opencode|markdown] [--all] [--no-open] [--file 路径]
history stop    停止本地图形界面并释放端口
history targets    查看支持的导入目标及本机可用状态
history show [关键词] [--source claude] [--project demo-shop] [--all] [--page 2]
history projects [关键词]     按原目录统计
history preview 编号... [--tail 5] [--tools]     查看最后几条消息
history import 编号... [--target 目标] [--separate]             同目录同名合并
history merge 编号1 编号2 [--target 目标] [--name 新标题] [--folder 绝对路径]
history imports [关键词] [--target 目标]    已导入会话及打开方式
history verify 会话ID或前缀 [--target 目标]    核对已导入的会话
history help
默认只读。import / merge 加 --apply 才写入。--target 默认自动检测当前 Agent，也可显式指定 (${TARGET_NAMES.join(' / ')})。`

const short = (s) => createHash('sha256').update(s).digest('hex').slice(0, 10)
const date = (t) =>
  t ? new Date(t).toLocaleString('sv-SE', { hour12: false }) : null
const clean = (s) =>
  String(s || '')
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .trim()
const norm = (s) => clean(s).normalize('NFC').toLowerCase()
const out = (x) => console.log(JSON.stringify(x, null, 2))
const positive = (x, max = 100000) => {
  if (!/^\d+$/.test(x) || Number(x) < 1 || Number(x) > max)
    throw Error('参数应为 1 到 ' + max + ' 的整数')
  return Number(x)
}
function match(rows, prefix) {
  if (!/^[0-9a-z_-]{6,64}$/i.test(prefix)) throw Error('请使用列表中的编号')
  const matches = rows.filter((t) =>
    t.code.toLowerCase().startsWith(prefix.toLowerCase()),
  )
  if (matches.length !== 1)
    throw Error('编号不存在或不唯一，请重新 show 或使用更长编号 ' + prefix)
  return matches[0]
}

export function describe(
  plans,
  targetName = detectTarget(),
  tail = 0,
  tools = false,
) {
  const adapter = getAdapter(targetName)
  const ids = tail ? new Set() : adapter.existingIds()
  return plans.map((p) => {
    const id = adapter.planId(p.key),
      msgs = p.messages
    const result = {
      id,
      target: adapter.id,
      title: p.title,
      folder: p.root || null,
      sources: p.sourceIds.map(short),
      count: msgs.length,
      first: date(msgs[0].t),
      last: date(msgs.at(-1).t),
      estimated: msgs.filter((m) => !m.exact).length,
      partial: p.partial,
      exists: tail ? undefined : ids.has(id),
    }
    if (tail)
      result.tail = msgs
        .filter((m) => tools || !/^\[工具/.test(m.text))
        .slice(-tail)
        .map((m) => ({
          role: m.role,
          time: date(m.t),
          text: m.text.slice(0, 500),
          clipped: m.text.length > 500,
        }))
    return result
  })
}

export async function commit(plans, report, targetName = detectTarget()) {
  const adapter = getAdapter(targetName)
  return adapter.commit(plans, report)
}

async function main() {
  const {
    values: v,
    positionals: [cmd = 'help', ...args],
  } = parseArgs({
    allowPositionals: true,
    options: {
      'no-open': { type: 'boolean' },
      target: { type: 'string' },
      page: { type: 'string' },
      limit: { type: 'string' },
      source: { type: 'string' },
      project: { type: 'string' },
      file: { type: 'string', multiple: true },
      all: { type: 'boolean' },
      apply: { type: 'boolean' },
      name: { type: 'string' },
      folder: { type: 'string' },
      separate: { type: 'boolean' },
      tail: { type: 'string' },
      tools: { type: 'boolean' },
      'allow-partial': { type: 'boolean' },
      help: { type: 'boolean' },
    },
  })
  if (cmd === 'help' || v.help) return console.log(help)
  if (cmd === 'targets') {
    const detected = detectTarget()
    return out({ defaultTarget: detected, targets: listTargets() })
  }
  if (cmd === 'stop') {
    if (args.length || Object.keys(v).length) throw Error('stop 无需参数')
    const { stopUI } = await import('./ui.mjs')
    return stopUI()
  }
  const targetName = v.target ? getAdapter(v.target).id : detectTarget()
  if (cmd === 'ui') {
    const extra = Object.keys(v).filter(
      (k) => !['all', 'file', 'no-open', 'target'].includes(k),
    )
    if (extra.length) throw Error('ui 不支持 ' + extra.join(', '))
    const { startUI } = await import('./ui.mjs')
    return startUI({
      describe,
      commit,
      verifyIds: async (ids, target) => getAdapter(target).verify(ids),
      defaultTarget: targetName,
      targets: listTargets(),
      files: (v.file || []).map((f) => resolve(f)),
      query: args.join(' '),
      include: !!v.all,
      open: !v['no-open'],
    })
  }
  if (v['no-open']) throw Error('--no-open 仅用于 ui')
  const list = ['show', 'projects', 'imports'].includes(cmd)
  if (!list && !['preview', 'import', 'merge', 'verify'].includes(cmd))
    throw Error(help)
  const submit = ['import', 'merge'].includes(cmd)
  if (v.apply && !submit) throw Error('只有 import 和 merge 可写入')
  if (!list && !args.length) throw Error('请指定编号，先用 show 查询')
  const limit = positive(v.limit || '15', 100),
    page = positive(v.page || '1')
  const pageOf = (results) =>
    out({
      target: targetName,
      total: results.length,
      page,
      pages: Math.ceil(results.length / limit),
      rows: results.slice((page - 1) * limit, page * limit),
    })
  if (cmd === 'imports') {
    const adapter = getAdapter(targetName)
    const results = adapter
      .listImports()
      .filter(
        (t) =>
          (!v.project ||
            [t.folder, basename(t.folder || '')].some(
              (p) => norm(p) === norm(v.project),
            )) &&
          args.every((q) =>
            norm([t.title, t.folder, t.id].join(' ')).includes(norm(q)),
          ),
      )
    return pageOf(results)
  }
  if (cmd === 'verify') {
    const adapter = getAdapter(targetName)
    return out(await adapter.verify(args))
  }
  if (
    (v.name !== undefined && cmd !== 'merge') ||
    (v.separate && cmd !== 'import')
  )
    throw Error('仅 merge 支持 --name，仅 import 支持 --separate')
  if (v.folder !== undefined && !isAbsolute(v.folder))
    throw Error('请提供绝对路径')
  const includeCodex =
    v.all || norm(v.source) === 'codex' || targetName !== 'codex'
  const items = await catalog(
    (v.file || []).map((f) => resolve(f)),
    { env: { ...process.env, HISTORY_SKIP_CODEX: includeCodex ? '0' : '1' } },
  )
  const rows = items.map((t) => ({ ...t, code: short(t.id) }))
  if (list) {
    const keywords = args.map(norm)
    const filtered = rows
      .filter((t) => {
        const path = t.root || t.path || ''
        return (
          (!v.source || norm(t.source) === norm(v.source)) &&
          (!v.project ||
            [path, basename(path)].some((p) => norm(p) === norm(v.project))) &&
          keywords.every((q) =>
            norm([path, t.source, t.title, t.group].join(' ')).includes(q),
          )
        )
      })
      .sort((a, b) => b.updatedAt - a.updatedAt || a.code.localeCompare(b.code))
    const results =
      cmd === 'projects'
        ? Object.entries(
            Object.groupBy(filtered, (t) => t.root || t.path || '无目录'),
          ).map(([folder, group]) => ({
            folder,
            count: group.length,
            sources: [...new Set(group.map((t) => t.source))],
            last: date(group[0].updatedAt),
          }))
        : filtered.map((t) => ({
            id: t.code,
            source: t.source,
            title: clean(t.title),
            folder: t.root || t.path || null,
            missingFolder: !t.root || undefined,
            last: date(t.updatedAt),
            archived: t.archived || undefined,
            thread: t.source === 'codex' ? t.nativeId : undefined,
          }))
    return pageOf(results)
  }
  const selected = [...new Set(args.map((id) => match(rows, id)))]
  if (cmd === 'merge' && selected.length < 2)
    throw Error('merge 至少需要两个不同编号')
  const adapter = getAdapter(targetName)
  if (
    submit &&
    adapter.sourceKey &&
    selected.some((t) => t.source === adapter.sourceKey) &&
    cmd !== 'merge'
  )
    throw Error(`已有 ${adapter.label} 会话只能用 merge 合并`)
  const plans = await plan(
    selected,
    cmd === 'merge'
      ? 'merge'
      : cmd === 'preview' || v.separate
        ? 'separate'
        : 'same',
    v.folder || '',
    v.name || '',
    !!v['allow-partial'],
  )
  const report = describe(
    plans,
    targetName,
    cmd === 'preview' ? positive(v.tail || '3', 20) : 0,
    v.tools,
  )
  if (!v.apply) return out({ readOnly: true, target: targetName, results: report })
  out(await commit(plans, report, targetName))
}

if (process.platform !== 'win32') process.umask(0o077)
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
