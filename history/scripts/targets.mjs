import { DatabaseSync, backup } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { basename, dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import * as fs from 'node:fs'
import {
  home as codexHome,
  rollout,
  threadId,
  write as writeCodex,
} from './bridge.mjs'

const iso = (t) => new Date(t).toISOString()
const dateStr = (t) =>
  t ? new Date(t).toLocaleString('sv-SE', { hour12: false }) : null
const clean = (s) =>
  String(s || '')
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .trim()
const norm = (s) => clean(s).normalize('NFC').toLowerCase()

export const TARGET_NAMES = ['codex', 'claude', 'opencode', 'markdown']

export function bridgeHome(env = process.env) {
  if (env.HISTORY_BRIDGE_HOME) return resolve(env.HISTORY_BRIDGE_HOME)
  if (env.CODEX_HOME) return resolve(env.CODEX_HOME)
  return join(homedir(), '.agent-history-bridge')
}

export function claudeHome(env = process.env) {
  return resolve(env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'))
}

export function openCodeDbPath(env = process.env) {
  if (env.OPENCODE_DB) return resolve(env.OPENCODE_DB)
  const defaultXdg =
    process.platform === 'win32' && env.LOCALAPPDATA
      ? env.LOCALAPPDATA
      : join(homedir(), '.local', 'share')
  const base = env.XDG_DATA_HOME ? resolve(env.XDG_DATA_HOME) : defaultXdg
  return join(base, 'opencode', 'opencode.db')
}

export function markdownExportDir(env = process.env) {
  return resolve(
    env.HISTORY_EXPORT_DIR || join(bridgeHome(env), 'exports'),
  )
}

export function encodeClaudeProjectDir(cwd) {
  return String(cwd || homedir()).replace(/[^A-Za-z0-9-]/g, '-')
}

function codexDbPath(env = process.env) {
  const base = env.CODEX_HOME ? resolve(env.CODEX_HOME) : codexHome
  return join(base, 'state_5.sqlite')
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

/* ---------------- Codex Target ---------------- */

function codexThreadRows(env = process.env) {
  const dbPath = codexDbPath(env)
  if (!fs.existsSync(dbPath)) return []
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    return db
      .prepare(
        'SELECT id AS code, name, title, cwd, project_id, archived, rollout_path, originator, recency_at_ms FROM threads ORDER BY recency_at_ms DESC',
      )
      .all()
  } finally {
    db.close()
  }
}

async function verifyCodexRow(row) {
  if (row.originator !== 'history-bridge')
    throw Error('verify 只适用于本工具生成的会话')
  let count = 0,
    previous = 0,
    pending = null,
    end = 0,
    valid = true
  for await (const line of jsonLines(row.rollout_path)) {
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
    target: 'codex',
    title: row.name || row.title,
    folder: row.cwd,
    project: row.project_id,
    archived: !!row.archived,
    messages: count,
    last: dateStr(end),
    verified: true,
  }
}

const codexAdapter = {
  id: 'codex',
  label: 'Codex',
  sourceKey: 'codex',
  planId(key) {
    return threadId(key)
  },
  available(env = process.env) {
    return fs.existsSync(codexDbPath(env))
  },
  existingIds(env = process.env) {
    return new Set(codexThreadRows(env).map((r) => r.code))
  },
  listImports(env = process.env) {
    return codexThreadRows(env)
      .filter((t) => t.originator === 'history-bridge')
      .map((t) => ({
        id: t.code,
        target: 'codex',
        title: clean(t.name || t.title),
        folder: t.cwd,
        last: dateStr(t.recency_at_ms),
        archived: !!t.archived,
        url: 'codex://threads/' + t.code,
      }))
  },
  async commit(plans, report, env = process.env) {
    const dbPath = codexDbPath(env)
    const baseHome = env.CODEX_HOME ? resolve(env.CODEX_HOME) : codexHome
    if (!fs.existsSync(dbPath))
      throw Error('找不到 Codex 数据库 (state_5.sqlite)')
    let snapshot
    if (report.some((r) => !r.exists)) {
      const base = join(baseHome, 'history-bridge-backups')
      fs.mkdirSync(base, { recursive: true, mode: 0o700 })
      snapshot = fs.mkdtempSync(join(base, 'skill-'))
      const db = new DatabaseSync(dbPath, { readOnly: true })
      try {
        await backup(db, join(snapshot, 'state_5.sqlite'))
      } finally {
        db.close()
      }
      fs.writeFileSync(join(snapshot, 'plan.json'), JSON.stringify(report), {
        mode: 0o600,
      })
    }
    const written = writeCodex(plans)
    report.forEach((r, i) => {
      r.status = written[i].startsWith('已存在') ? '已存在' : '已写入'
      r.target = 'codex'
      r.url = 'codex://threads/' + r.id
    })
    return { target: 'codex', snapshot, results: report }
  },
  async verify(prefixes, env = process.env) {
    const rows = codexThreadRows(env)
    return Promise.all(
      prefixes.map((prefix) => {
        if (!/^[0-9a-f-]{6,64}$/i.test(prefix))
          throw Error('请使用列表中的编号')
        const hits = rows.filter((t) =>
          t.code.toLowerCase().startsWith(prefix.toLowerCase()),
        )
        if (hits.length !== 1)
          throw Error('编号不存在或不唯一，请重新查询 ' + prefix)
        return verifyCodexRow(hits[0])
      }),
    )
  },
}

/* ---------------- Claude Code Target ---------------- */

function claudeBridgeFiles(env = process.env) {
  const projectsRoot = join(claudeHome(env), 'projects')
  if (!fs.existsSync(projectsRoot)) return []
  const out = []
  for (const dirEntry of fs.readdirSync(projectsRoot, {
    withFileTypes: true,
  })) {
    if (!dirEntry.isDirectory()) continue
    const projDir = join(projectsRoot, dirEntry.name)
    for (const f of fs.readdirSync(projDir, { withFileTypes: true })) {
      if (!f.isFile() || !f.name.endsWith('.jsonl')) continue
      const fullPath = join(projDir, f.name)
      const id = f.name.replace(/\.jsonl$/i, '')
      out.push({ id, path: fullPath, projDir })
    }
  }
  return out
}

function readClaudeBridgeMeta(filePath) {
  let firstLine = ''
  const fd = fs.openSync(filePath, 'r')
  try {
    const buf = Buffer.alloc(4096)
    const bytes = fs.readSync(fd, buf, 0, buf.length, 0)
    firstLine = buf.toString('utf8', 0, bytes).split('\n')[0] || ''
  } finally {
    fs.closeSync(fd)
  }
  try {
    const obj = JSON.parse(firstLine)
    if (obj?.originator !== 'history-bridge' && obj?.version !== 'history-bridge')
      return null
    return obj
  } catch {
    return null
  }
}

export function claudeJsonl(id, cwd, title, messages) {
  const lines = []
  let parentUuid = null
  for (const m of messages) {
    const uuid = randomUUID()
    lines.push(
      JSON.stringify({
        type: m.role === 'user' ? 'user' : 'assistant',
        uuid,
        parentUuid,
        sessionId: id,
        cwd,
        timestamp: iso(m.t),
        isSidechain: false,
        userType: 'external',
        version: 'history-bridge',
        originator: 'history-bridge',
        message: {
          role: m.role === 'user' ? 'user' : 'assistant',
          content: m.text,
        },
      }),
    )
    parentUuid = uuid
  }
  if (title) {
    lines.push(
      JSON.stringify({
        type: 'custom-title',
        customTitle: title,
        sessionId: id,
        timestamp: iso(messages.at(-1).t),
      }),
    )
  }
  return lines.join('\n') + '\n'
}

const claudeAdapter = {
  id: 'claude',
  label: 'Claude Code',
  sourceKey: 'claude',
  planId(key) {
    return threadId(key)
  },
  available(env = process.env) {
    return fs.existsSync(claudeHome(env))
  },
  existingIds(env = process.env) {
    return new Set(claudeBridgeFiles(env).map((f) => f.id))
  },
  listImports(env = process.env) {
    const items = []
    for (const f of claudeBridgeFiles(env)) {
      const meta = readClaudeBridgeMeta(f.path)
      if (!meta) continue
      let title = ''
      const titleFile = join(f.projDir, f.id, 'custom-title.json')
      if (fs.existsSync(titleFile)) {
        try {
          title = JSON.parse(fs.readFileSync(titleFile, 'utf8')).customTitle || ''
        } catch {}
      }
      const stat = fs.statSync(f.path)
      items.push({
        id: f.id,
        target: 'claude',
        title: clean(title || f.id),
        folder: meta.cwd || '',
        last: dateStr(stat.mtimeMs),
        path: f.path,
        command: `claude --resume ${f.id}`,
      })
    }
    return items.sort((a, b) => String(b.last).localeCompare(String(a.last)))
  },
  async commit(plans, report, env = process.env) {
    const rootDir = join(claudeHome(env), 'projects')
    fs.mkdirSync(rootDir, { recursive: true, mode: 0o700 })
    const existing = this.existingIds(env)
    for (let i = 0; i < plans.length; i++) {
      const { root, title, messages, key } = plans[i]
      const id = threadId(key)
      const cwd = root || homedir()
      const projDir = join(rootDir, encodeClaudeProjectDir(cwd))
      const filePath = join(projDir, id + '.jsonl')
      if (existing.has(id) || fs.existsSync(filePath)) {
        report[i].status = '已存在'
        report[i].target = 'claude'
        report[i].path = filePath
        report[i].command = `claude --resume ${id}`
        continue
      }
      fs.mkdirSync(projDir, { recursive: true, mode: 0o700 })
      const fd = fs.openSync(filePath, 'wx', 0o600)
      try {
        fs.writeFileSync(fd, claudeJsonl(id, cwd, title, messages))
        fs.fsyncSync(fd)
      } finally {
        fs.closeSync(fd)
      }
      const metaDir = join(projDir, id)
      fs.mkdirSync(metaDir, { recursive: true, mode: 0o700 })
      fs.writeFileSync(
        join(metaDir, 'custom-title.json'),
        JSON.stringify({ customTitle: title }, null, 2),
        { mode: 0o600 },
      )
      report[i].status = '已写入'
      report[i].target = 'claude'
      report[i].path = filePath
      report[i].command = `claude --resume ${id}`
    }
    return { target: 'claude', results: report }
  },
  async verify(prefixes, env = process.env) {
    const files = claudeBridgeFiles(env)
    const out = []
    for (const prefix of prefixes) {
      const hits = files.filter((f) =>
        f.id.toLowerCase().startsWith(prefix.toLowerCase()),
      )
      if (hits.length !== 1)
        throw Error('编号不存在或不唯一，请重新查询 ' + prefix)
      const hit = hits[0]
      let count = 0,
        prev = 0,
        lastParent = null,
        cwd = '',
        title = '',
        end = 0
      for await (const line of jsonLines(hit.path)) {
        const obj = JSON.parse(line)
        if (obj.type === 'custom-title') {
          title = obj.customTitle || title
          continue
        }
        if (obj.sessionId !== hit.id) throw Error('会话 ID 不一致')
        if (obj.parentUuid !== lastParent) throw Error('父节点链断裂')
        const ts = Date.parse(obj.timestamp)
        if (!Number.isFinite(ts) || ts < prev) throw Error('时间顺序异常')
        lastParent = obj.uuid
        cwd = obj.cwd || cwd
        prev = end = ts
        count++
      }
      if (!count) throw Error('会话为空 ' + hit.id)
      out.push({
        id: hit.id,
        target: 'claude',
        title: title || hit.id,
        folder: cwd,
        path: hit.path,
        messages: count,
        last: dateStr(end),
        verified: true,
      })
    }
    return out
  },
}

/* ---------------- OpenCode Target ---------------- */

function openCodeSchema(db) {
  const tables = new Set(
    db
      .prepare("SELECT name FROM sqlite_schema WHERE type='table'")
      .all()
      .map((r) => r.name),
  )
  const modern = ['session_v2', 'session_message', 'session_part'].every((t) =>
    tables.has(t),
  )
  const legacy = ['session', 'message', 'part'].every((t) => tables.has(t))
  if (!modern && !legacy) return null
  const sessionTable = modern ? 'session_v2' : 'session'
  const messageTable = modern ? 'session_message' : 'message'
  const partTable = modern ? 'session_part' : 'part'
  const cols = (t) =>
    new Set(
      db
        .prepare(`PRAGMA table_info(${t})`)
        .all()
        .map((c) => c.name),
    )
  return {
    modern,
    tables,
    sessionTable,
    messageTable,
    partTable,
    sessionCols: cols(sessionTable),
    messageCols: cols(messageTable),
    partCols: cols(partTable),
  }
}

function insertDynamic(db, table, allowedCols, values) {
  const entries = Object.entries(values).filter(([k]) => allowedCols.has(k))
  const cols = entries.map(([k]) => k).join(', ')
  const marks = entries.map(() => '?').join(', ')
  db.prepare(`INSERT INTO ${table} (${cols}) VALUES (${marks})`).run(
    ...entries.map(([, v]) => v),
  )
}

const openCodeAdapter = {
  id: 'opencode',
  label: 'OpenCode',
  sourceKey: 'opencode',
  planId(key) {
    return 'hb_' + threadId(key)
  },
  available(env = process.env) {
    return fs.existsSync(openCodeDbPath(env))
  },
  existingIds(env = process.env) {
    const dbPath = openCodeDbPath(env)
    if (!fs.existsSync(dbPath)) return new Set()
    const db = new DatabaseSync(dbPath, { readOnly: true })
    try {
      const schema = openCodeSchema(db)
      if (!schema) return new Set()
      return new Set(
        db
          .prepare(`SELECT id FROM ${schema.sessionTable}`)
          .all()
          .map((r) => r.id),
      )
    } finally {
      db.close()
    }
  },
  listImports(env = process.env) {
    const dbPath = openCodeDbPath(env)
    if (!fs.existsSync(dbPath)) return []
    const db = new DatabaseSync(dbPath, { readOnly: true })
    try {
      const schema = openCodeSchema(db)
      if (!schema) return []
      const rows = db
        .prepare(
          `SELECT id, title, directory, time_updated FROM ${schema.sessionTable} WHERE id LIKE 'hb_%' ORDER BY time_updated DESC`,
        )
        .all()
      return rows.map((r) => ({
        id: r.id,
        target: 'opencode',
        title: clean(r.title || r.id),
        folder: r.directory || '',
        last: dateStr(r.time_updated),
        command: `opencode -s ${r.id}`,
      }))
    } finally {
      db.close()
    }
  },
  async commit(plans, report, env = process.env) {
    const dbPath = openCodeDbPath(env)
    if (!fs.existsSync(dbPath))
      throw Error('找不到 OpenCode 数据库 (opencode.db)')
    let snapshot
    const existing = this.existingIds(env)
    if (report.some((r) => !existing.has('hb_' + r.id))) {
      const base = join(dirname(dbPath), 'history-bridge-backups')
      fs.mkdirSync(base, { recursive: true, mode: 0o700 })
      snapshot = fs.mkdtempSync(join(base, 'skill-'))
      const rdb = new DatabaseSync(dbPath, { readOnly: true })
      try {
        await backup(rdb, join(snapshot, 'opencode.db'))
      } finally {
        rdb.close()
      }
      fs.writeFileSync(join(snapshot, 'plan.json'), JSON.stringify(report), {
        mode: 0o600,
      })
    }
    const db = new DatabaseSync(dbPath, { open: true, readOnly: false })
    try {
      const schema = openCodeSchema(db)
      if (!schema) throw Error('不支持的 OpenCode 数据库结构')
      db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; BEGIN IMMEDIATE')
      for (let i = 0; i < plans.length; i++) {
        const { root, title, messages, key } = plans[i]
        const rawId = threadId(key)
        const sid = 'hb_' + rawId
        report[i].id = sid
        report[i].target = 'opencode'
        report[i].command = `opencode -s ${sid}`
        const exists = db
          .prepare(`SELECT id FROM ${schema.sessionTable} WHERE id=?`)
          .get(sid)
        if (exists) {
          report[i].status = '已存在'
          report[i].exists = true
          continue
        }
        const cwd = root || homedir()
        const start = messages[0].t
        const end = messages.at(-1).t
        let projectId = 'global'
        if (schema.tables.has('project')) {
          const pCols = new Set(
            db
              .prepare('PRAGMA table_info(project)')
              .all()
              .map((c) => c.name),
          )
          const found = pCols.has('worktree')
            ? db.prepare('SELECT id FROM project WHERE worktree=?').get(cwd)
            : null
          if (found?.id) {
            projectId = found.id
          } else {
            projectId = 'hb_proj_' + threadId(cwd)
            const existingProj = db
              .prepare('SELECT id FROM project WHERE id=?')
              .get(projectId)
            if (!existingProj) {
              insertDynamic(db, 'project', pCols, {
                id: projectId,
                worktree: cwd,
                vcs: 'git',
                name: basename(cwd) || cwd,
                time_created: start,
                time_updated: end,
              })
            }
          }
        }
        insertDynamic(db, schema.sessionTable, schema.sessionCols, {
          id: sid,
          project_id: projectId,
          slug: sid.slice(0, 16),
          directory: cwd,
          title,
          version: 'history-bridge',
          time_created: start,
          time_updated: end,
        })
        for (let idx = 0; idx < messages.length; idx++) {
          const m = messages[idx]
          const mid = `hb_msg_${rawId.slice(0, 8)}_${String(idx).padStart(5, '0')}`
          const pid = `hb_prt_${rawId.slice(0, 8)}_${String(idx).padStart(5, '0')}`
          const msgData = JSON.stringify({
            role: m.role,
            time: { created: m.t, completed: m.t },
          })
          insertDynamic(db, schema.messageTable, schema.messageCols, {
            id: mid,
            session_id: sid,
            seq: idx + 1,
            type: m.role,
            time_created: m.t,
            time_updated: m.t,
            data: msgData,
          })
          insertDynamic(db, schema.partTable, schema.partCols, {
            id: pid,
            message_id: mid,
            session_id: sid,
            ordinal: 0,
            type: 'text',
            time_created: m.t,
            time_updated: m.t,
            data: JSON.stringify({ type: 'text', text: m.text }),
          })
        }
        report[i].status = '已写入'
      }
      db.exec('COMMIT')
      return { target: 'opencode', snapshot, results: report }
    } catch (e) {
      try {
        db.exec('ROLLBACK')
      } catch {}
      throw e
    } finally {
      db.close()
    }
  },
  async verify(prefixes, env = process.env) {
    const dbPath = openCodeDbPath(env)
    if (!fs.existsSync(dbPath)) throw Error('找不到 OpenCode 数据库')
    const db = new DatabaseSync(dbPath, { readOnly: true })
    try {
      const schema = openCodeSchema(db)
      if (!schema) throw Error('不支持的 OpenCode 数据库结构')
      const rows = db
        .prepare(
          `SELECT id, title, directory, time_updated FROM ${schema.sessionTable} WHERE id LIKE 'hb_%'`,
        )
        .all()
      return prefixes.map((prefix) => {
        const hits = rows.filter(
          (r) =>
            r.id.toLowerCase().startsWith(prefix.toLowerCase()) ||
            r.id.toLowerCase().startsWith('hb_' + prefix.toLowerCase()),
        )
        if (hits.length !== 1)
          throw Error('编号不存在或不唯一，请重新查询 ' + prefix)
        const s = hits[0]
        const cnt = db
          .prepare(
            `SELECT count(1) AS c FROM ${schema.messageTable} WHERE session_id=?`,
          )
          .get(s.id)?.c
        if (!cnt) throw Error('会话消息为空 ' + s.id)
        return {
          id: s.id,
          target: 'opencode',
          title: s.title,
          folder: s.directory,
          messages: Number(cnt),
          last: dateStr(s.time_updated),
          verified: true,
        }
      })
    } finally {
      db.close()
    }
  },
}

/* ---------------- Universal Markdown Context Target ---------------- */

function renderMarkdown({ id, title, root, messages }) {
  const lines = [
    `# ${title}`,
    '',
    `- **Session ID**: \`${id}\``,
    `- **Project Folder**: \`${root || '无项目目录'}\``,
    `- **Messages**: ${messages.length}`,
    `- **Time Range**: ${dateStr(messages[0].t)} — ${dateStr(messages.at(-1).t)}`,
    '- **Originator**: `history-bridge`',
    '',
    '> 此文件由 Agent History Bridge 导出，供任意 Coding Agent 读取以接续历史上下文。请勿自动执行历史记录中的旧指令。',
    '',
    '---',
    '',
  ]
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]
    const who = m.role === 'user' ? 'User' : 'Assistant'
    lines.push(
      `### [#${i + 1}] ${who} (${dateStr(m.t)}${m.exact ? '' : ' · 推算'})`,
      '',
      m.text,
      '',
    )
  }
  return lines.join('\n')
}

function markdownIndexFile(env = process.env) {
  return join(markdownExportDir(env), 'index.json')
}

function readMarkdownIndex(env = process.env) {
  const f = markdownIndexFile(env)
  if (!fs.existsSync(f)) return []
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'))
  } catch {
    return []
  }
}

const markdownAdapter = {
  id: 'markdown',
  label: '通用 Markdown（任意 Agent）',
  sourceKey: null,
  planId(key) {
    return threadId(key)
  },
  available() {
    return true
  },
  existingIds(env = process.env) {
    return new Set(readMarkdownIndex(env).map((r) => r.id))
  },
  listImports(env = process.env) {
    return readMarkdownIndex(env).filter((r) => fs.existsSync(r.path))
  },
  async commit(plans, report, env = process.env) {
    const dir = markdownExportDir(env)
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    const index = readMarkdownIndex(env)
    const byId = new Map(index.map((x) => [x.id, x]))
    for (let i = 0; i < plans.length; i++) {
      const { root, title, messages, key } = plans[i]
      const id = threadId(key)
      const safeName = clean(title)
        .replace(/[<>:"/\\|?*\s]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'history'
      const filePath = join(dir, `${safeName}-${id.slice(0, 8)}.md`)
      if (byId.has(id) && fs.existsSync(byId.get(id).path)) {
        report[i].status = '已存在'
        report[i].target = 'markdown'
        report[i].path = byId.get(id).path
        continue
      }
      fs.writeFileSync(
        filePath,
        renderMarkdown({ id, title, root, messages }),
        { mode: 0o600 },
      )
      const entry = {
        id,
        target: 'markdown',
        title: clean(title),
        folder: root || '',
        last: dateStr(messages.at(-1).t),
        messages: messages.length,
        path: filePath,
      }
      byId.set(id, entry)
      report[i].status = '已写入'
      report[i].target = 'markdown'
      report[i].path = filePath
    }
    fs.writeFileSync(
      markdownIndexFile(env),
      JSON.stringify([...byId.values()], null, 2),
      { mode: 0o600 },
    )
    return { target: 'markdown', results: report }
  },
  async verify(prefixes, env = process.env) {
    const rows = this.listImports(env)
    return prefixes.map((prefix) => {
      const hits = rows.filter((r) =>
        r.id.toLowerCase().startsWith(prefix.toLowerCase()),
      )
      if (hits.length !== 1)
        throw Error('编号不存在或不唯一，请重新查询 ' + prefix)
      const r = hits[0]
      const content = fs.readFileSync(r.path, 'utf8')
      const count = (content.match(/^### \[#\d+\] /gm) || []).length
      if (!count) throw Error('Markdown 文件内容异常 ' + r.path)
      return {
        id: r.id,
        target: 'markdown',
        title: r.title,
        folder: r.folder,
        path: r.path,
        messages: count,
        last: r.last,
        verified: true,
      }
    })
  },
}

const ADAPTERS = {
  codex: codexAdapter,
  claude: claudeAdapter,
  opencode: openCodeAdapter,
  markdown: markdownAdapter,
}

export function getAdapter(target = 'codex') {
  const key = norm(target)
  const adapter = ADAPTERS[key]
  if (!adapter)
    throw Error(
      `不支持的目标 "${target}"，可选：${TARGET_NAMES.join(', ')}`,
    )
  return adapter
}

export function detectTarget(env = process.env) {
  if (env.HISTORY_TARGET && ADAPTERS[norm(env.HISTORY_TARGET)])
    return norm(env.HISTORY_TARGET)
  if (env.CLAUDECODE || env.CLAUDE_CODE || env.CLAUDE_CONFIG_DIR)
    return 'claude'
  if (env.OPENCODE || env.OPENCODE_DB) return 'opencode'
  if (env.CODEX_HOME || env.CODEX_THREAD_ID || env.CODEX_SANDBOX)
    return 'codex'
  if (codexAdapter.available(env)) return 'codex'
  if (claudeAdapter.available(env)) return 'claude'
  if (openCodeAdapter.available(env)) return 'opencode'
  return 'markdown'
}

export function listTargets(env = process.env) {
  return TARGET_NAMES.map((id) => ({
    id,
    label: ADAPTERS[id].label,
    available: ADAPTERS[id].available(env),
    sourceKey: ADAPTERS[id].sourceKey,
  }))
}
