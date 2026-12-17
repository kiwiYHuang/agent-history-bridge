import { parseArgs } from 'node:util'
import { createHash } from 'node:crypto'
import { basename, join, resolve } from 'node:path'
import { DatabaseSync, backup } from 'node:sqlite'

import * as fs from 'node:fs'
import { catalog, home, plan, threadId, write } from './bridge.mjs'

const help = `history ui [关键词] [--all] [--no-open] [--file 路径]    打开本地图形界面
history stop    停止本地图形界面并释放端口
history show [关键词] [--source claude] [--project demo-shop] [--all] [--page 2]
history projects [关键词]     按原目录统计
history preview 编号... [--tail 5] [--tools]     查看最后几条消息
history import 编号... [--separate]             同目录同名合并
history merge 编号1 编号2 [--name 新标题] [--folder 绝对路径]
history imports [关键词]    已导入会话及链接
history verify 会话ID或前缀    核对已导入的会话
history help
默认只读。import / merge 加 --apply 才写入。--all 含 Codex，--file 路径可读取 Bridge v1 JSON。`
const dbPath = join(home, 'state_5.sqlite')
const readDB = () => new DatabaseSync(dbPath, { readOnly: true })
const short = (s) => createHash('sha256').update(s).digest('hex').slice(0, 10)
const date = (t) =>
  t ? new Date(t).toLocaleString('sv-SE', { hour12: false }) : null
const clean = (s) =>
  String(s)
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
  if (!/^[0-9a-f-]{6,64}$/i.test(prefix)) throw Error('请使用列表中的编号')
  const matches = rows.filter((t) => t.code.startsWith(prefix.toLowerCase()))
  if (matches.length !== 1)
    throw Error('编号不存在或不唯一，请重新 show 或使用更长编号 ' + prefix)
  return matches[0]
}
function threadRows() {
  if (!fs.existsSync(dbPath)) return []
  const db = readDB()
  try {
    return db
      .prepare(
        'SELECT id AS code, name, title, cwd, project_id, archived, rollout_path,originator, recency_at_ms FROM threads ORDER BY recency_at_ms DESC',
      )
      .all()
  } finally {
    db.close()
  }
}
// JSON strings may contain U+2028 or U+2029. Only LF delimits JSONL records.
async function* jsonLines(path) {
  let carry = ''
  for await (const chunk of fs.createReadStream(path, { encoding: 'utf8' })) {
    const rows = (carry + chunk).split('\n')
    carry = rows.pop()
    for (const line of rows) if (line.trim()) yield line
  }
  if (carry.trim()) yield carry
}
async function verify(row) {
  if (row.originator !== 'history-bridge')
    throw Error('verify 只适用于本工具生成的会话')
  let count = 0,
    previous = 0,
    pending = null,
    end = 0,
    valid = true
  const lines = jsonLines(row.rollout_path)
  for await (const line of lines) {
    const { type, timestamp, payload: p } = JSON.parse(line)
    if (type === 'session_meta' && p.id !== row.code)
      throw Error('会话文件与索引不一致')
    if (
      type === 'response_item' &&
      p.type === 'message' &&
      ['user', 'assistant'].includes(p.role)
    ) {
      if (pending) valid = false
      pending = {
        text: p.content[0]?.text,
        kind: p.role === 'user' ? 'user_message' : 'agent_message',
      }
    }
    if (
      type === 'event_msg' &&
      p.type === 'item_completed' &&
      ['UserMessage', 'AgentMessage'].includes(p.item?.type)
    ) {
      p.type = p.item.type === 'UserMessage' ? 'user_message' : 'agent_message'
      p.message = p.item.content.map((block) => block.text).join('')
    }
    if (
      type === 'event_msg' &&
      ['user_message', 'agent_message'].includes(p.type)
    ) {
      const ts = Date.parse(timestamp)
      if (
        !pending ||
        pending.text !== p.message ||
        pending.kind !== p.type ||
        !Number.isFinite(ts) ||
        ts < previous
      )
        valid = false
      pending = null
      previous = end = ts
      count++
    }
  }
  if (!valid || !count || pending)
    throw Error('消息序列不一致或存在后续原生会话格式，需单独检查 ' + row.code)
  return {
    id: row.code,
    title: row.name || row.title,
    folder: row.cwd,
    project: row.project_id,
    archived: !!row.archived,
    messages: count,
    last: date(end),
    verified: true,
  }
}
async function main() {
  const {
    values: v,
    positionals: [cmd = 'help', ...args],
  } = parseArgs({
    allowPositionals: true,
    options: {
      'no-open': { type: 'boolean' },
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
  if (cmd === 'stop') {
    if (args.length || Object.keys(v).length) throw Error('stop 无需参数')
    const { stopUI } = await import('./ui.mjs')
    return stopUI()
  }
  if (cmd === 'ui') {
    const extra = Object.keys(v).filter(
      (k) => !['all', 'file', 'no-open'].includes(k),
    )
    if (extra.length) throw Error('ui 不支持 ' + extra.join(', '))
    const { startUI } = await import('./ui.mjs')
    return startUI({
      describe,
      commit,
      verifyIds: async (ids) => {
        const rows = threadRows()
        return Promise.all(ids.map((id) => verify(match(rows, id))))
      },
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
  const dbRows = ['show', 'projects', 'preview'].includes(cmd)
    ? []
    : threadRows()
  const limit = positive(v.limit || '15', 100),
    page = positive(v.page || '1')
  const pageOf = (results) =>
    out({
      total: results.length,
      page,
      pages: Math.ceil(results.length / limit),
      rows: results.slice((page - 1) * limit, page * limit),
    })
  if (cmd === 'imports') {
    const results = dbRows.filter(
      (t) =>
        t.originator === 'history-bridge' &&
        (!v.project ||
          [t.cwd, basename(t.cwd)].some((p) => norm(p) === norm(v.project))) &&
        args.every((q) =>
          norm([t.name, t.title, t.cwd].join(' ')).includes(norm(q)),
        ),
    )
    return pageOf(
      results.map((t) => ({
        id: t.code,
        title: clean(t.name || t.title),
        folder: t.cwd,
        last: date(t.recency_at_ms),
        archived: !!t.archived,
        url: 'codex://threads/' + t.code,
      })),
    )
  }
  if (cmd === 'verify')
    return out(await Promise.all(args.map((s) => verify(match(dbRows, s)))))
  if (
    (v.name !== undefined && cmd !== 'merge') ||
    (v.separate && cmd !== 'import')
  )
    throw Error('仅 merge 支持 --name，仅 import 支持 --separate')
  if (v.folder !== undefined && !v.folder.startsWith('/'))
    throw Error('请提供绝对路径')
  const include = v.all || norm(v.source) === 'codex'
  const items = await catalog(
    (v.file || []).map((f) => resolve(f)),
    { env: { ...process.env, HISTORY_SKIP_CODEX: include ? '0' : '1' } },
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
  if (submit && selected.some((t) => t.source === 'codex') && cmd !== 'merge')
    throw Error('已有 Codex 会话只能用 merge 合并')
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
    dbRows,
    cmd === 'preview' ? positive(v.tail || '3', 20) : 0,
    v.tools,
  )
  if (!v.apply) return out({ readOnly: true, results: report })
  out(await commit(plans, report))
}

function describe(plans, dbRows = threadRows(), tail = 0, tools = false) {
  const ids = new Set(dbRows.map((t) => t.code))
  const report = plans.map((p) => {
    const id = threadId(p.key),
      msgs = p.messages
    const result = {
      id,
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
  return report
}
async function commit(plans, report) {
  if (!fs.existsSync(dbPath)) throw Error('找不到 Codex 数据库')
  let snapshot
  if (report.some((r) => !r.exists)) {
    const base = join(home, 'history-bridge-backups')
    fs.mkdirSync(base, { recursive: true, mode: 0o700 })
    snapshot = fs.mkdtempSync(join(base, 'skill-'))
    const db = readDB()
    try {
      await backup(db, join(snapshot, 'state_5.sqlite'))
    } finally {
      db.close()
    }
    fs.writeFileSync(join(snapshot, 'plan.json'), JSON.stringify(report), {
      mode: 0o600,
    })
  }
  const written = write(plans)
  report.forEach(
    (r, i) =>
      (r.status = written[i].startsWith('已存在') ? '已存在' : '已写入'),
  )
  return { snapshot, results: report }
}
process.umask(0o077)
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
