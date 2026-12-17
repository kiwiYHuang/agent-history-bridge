import { DatabaseSync } from 'node:sqlite'
import { randomUUID, createHash } from 'node:crypto'
import { join, resolve, isAbsolute, basename, dirname } from 'node:path'
import { homedir } from 'node:os'
import * as fs from 'node:fs'
import { scanHistory, readHistory } from './scanner.mjs'

export const home = resolve(process.env.CODEX_HOME || join(homedir(), '.codex'))
const hash = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex')
const folder = (p) =>
  p && isAbsolute(p) && fs.statSync(p, { throwIfNoEntry: false })?.isDirectory()
    ? fs.realpathSync(p)
    : ''
const stamp = (x) =>
  typeof x === 'string' && !Number(x)
    ? Date.parse(x)
    : Number(x) * (Number(x) < 1e11 ? 1000 : 1)
const iso = (t) => new Date(t).toISOString()

export async function catalog(files, options = {}) {
  const tasks = files.length ? [] : (await scanHistory(options)).tasks
  for (const f of files) {
    const data = JSON.parse(fs.readFileSync(f, 'utf8'))
    if (data.version !== 1 || !Array.isArray(data.tasks))
      throw Error('需要 Bridge v1 JSON')
    if (data.failed?.length)
      console.error('來源匯出失敗數量', data.failed.length)
    tasks.push(
      ...data.tasks.map((t, i) => ({
        ...t,
        _ref: null,
        id: hash([t.source, t.id || i, t.messages]),
      })),
    )
  }
  return tasks.map((t) => {
    const path = t.projectPath || t.cwd || ''
    const updatedAt = t._ref
      ? t.updatedAt
      : stamp(t.updatedAt) ||
        (Array.isArray(t.messages)
          ? t.messages.reduce(
              (latest, m) =>
                Math.max(latest, stamp(m?.ts ?? m?.timestamp ?? m?.time) || 0),
              0,
            )
          : 0)
    return {
      ...t,
      path,
      updatedAt,
      root: folder(path) || folder(t.cwd),
      title: String(t.title || t.id).trim(),
    }
  })
}

export function timeline(sessions) {
  const seen = new Map(),
    rows = [],
    copies = new Set()
  // Bridge v1 exports may only carry session timestamps. Compare whole opening
  // exchanges before dropping a shared prefix, never isolated repeated words.
  const untimed = []
  for (const s of sessions) {
    const counts = new Map()
    let last = 0
    const part = s.messages.map((m) => {
      if (!['assistant', 'user'].includes(m.role) || typeof m.text !== 'string')
        throw Error('無法辨識訊息格式')
      const ts = stamp(m.ts ?? m.timestamp ?? m.time)
      const exact = Number.isFinite(ts) && ts > 0
      if (exact) last = Math.floor(ts)
      const text =
        m.text + (m.tools?.length ? '\n\n[工具] ' + m.tools.join(', ') : '')
      return { role: m.role, text, t: last, exact }
    })
    const fingerprint = hash(part)
    if (copies.has(fingerprint)) continue
    copies.add(fingerprint)
    const fallback = part.find((m) => m.t)?.t || stamp(s.updatedAt) || 1
    let skip = 0
    if (part.every((m) => !m.exact)) {
      for (const prior of untimed) {
        let i = 0
        while (
          i < part.length &&
          i < prior.length &&
          prior[i].role === part[i].role &&
          prior[i].text === part[i].text
        )
          i++
        if (i >= 2) skip = Math.max(skip, i)
      }
      untimed.push(part)
    }
    for (const m of part.slice(skip)) {
      m.t ||= fallback
      if (m.exact) {
        const key = hash([m.t, m.role, m.text.replace(/\r\n/g, '\n')])
        const n = (counts.get(key) || 0) + 1
        counts.set(key, n)
        if (n <= (seen.get(key) || 0)) continue
        seen.set(key, n)
      }
      rows.push(m)
    }
  }
  return rows.sort((a, b) => a.t - b.t)
}

export function titleKey(title) {
  return title
    .normalize('NFC')
    .toLowerCase()
    .replace(/統籌|統筹|统籌/g, '统筹')
    .replace(/([\p{Script=Han}])\s+(?=ai\b)/gu, '$1')
}

export async function plan(
  tasks,
  mode = 'same',
  target = '',
  name = '',
  partial = false,
) {
  const groups = new Map()
  if (target && !folder(target)) throw Error('目的資料夾不存在')
  for (const t of tasks) {
    const k =
      mode === 'merge'
        ? 'all'
        : mode === 'separate'
          ? t
          : JSON.stringify([
              t.root || t.path || t.group || '',
              titleKey(t.title),
            ])
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(t)
  }
  const out = []
  for (const group of groups.values()) {
    const roots = new Set(group.map((t) => t.root).filter(Boolean))
    if (!target && roots.size > 1)
      throw Error('跨專案合併請指定 --folder 目的資料夾')
    const root = folder(target) || [...roots][0] || ''
    const title = name || group[0].title
    const sessions = []
    for (const t of group) {
      const d = t._ref ? await readHistory(t) : t
      if (d.truncated && !partial)
        throw Error(t.title + ' 來源標示不完整，接受才加 --allow-partial')
      if (!d.messages?.length) throw Error('空白會話 ' + t.title)
      sessions.push({ ...d, updatedAt: t.updatedAt })
    }
    sessions.sort(
      (a, b) => (stamp(a.updatedAt) || 0) - (stamp(b.updatedAt) || 0),
    )
    const messages = timeline(sessions)
    const key = hash([root, title, group.map((t) => t.id).sort(), messages])
    out.push({
      root,
      title,
      messages,
      key,
      count: group.length,
      sourceIds: group.map((t) => t.id),
      partial: sessions.some((s) => s.truncated),
    })
  }
  return out
}

export function rollout(id, cwd, messages, provider) {
  const lines = []
  const add = (t, type, payload) =>
    lines.push(JSON.stringify({ timestamp: iso(t), type, payload }))
  const event = (t, type, fields) => add(t, 'event_msg', { type, ...fields })
  add(messages[0].t, 'session_meta', {
    id,
    timestamp: iso(messages[0].t),
    cwd,
    originator: 'history-bridge',
    cli_version: '0.178.0',
    source: 'vscode',
    model_provider: provider,
  })
  let turn, prev
  function end() {
    if (turn)
      event(prev.t, 'task_complete', {
        turn_id: turn,
        last_agent_message: prev.role === 'assistant' ? prev.text : null,
        completed_at: Math.floor(prev.t / 1000),
      })
  }
  for (const m of messages) {
    const { role, text, t } = m
    const user = role === 'user'
    if (user || !turn) {
      end()
      turn = randomUUID()
      event(t, 'task_started', {
        turn_id: turn,
        started_at: Math.floor(t / 1000),
      })
    }
    add(t, 'response_item', {
      type: 'message',
      role,
      content: [{ type: user ? 'input_text' : 'output_text', text }],
    })
    event(
      t,
      user ? 'user_message' : 'agent_message',
      user
        ? { message: text, images: [], local_images: [], text_elements: [] }
        : { message: text },
    )
    prev = m
  }
  end()
  return lines.join('\n') + '\n'
}

export function threadId(key) {
  return key.replace(
    /^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/,
    '$1-$2-4$3-8$4-$5',
  )
}

export function write(plans) {
  if (!fs.existsSync(join(home, 'state_5.sqlite')))
    throw Error('找不到 Codex state_5.sqlite，請先啟動支援的 Codex 版本')
  const db = new DatabaseSync(join(home, 'state_5.sqlite'), {
    open: true,
    readOnly: false,
  })
  const files = [],
    ids = []
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; BEGIN IMMEDIATE')
    const run = (sql, ...args) => db.prepare(sql).run(...args)
    const one = (sql, ...args) => db.prepare(sql).get(...args)
    const provider =
      one(
        "SELECT model_provider FROM threads WHERE source IN ('cli','vscode') ORDER BY updated_at DESC LIMIT 1",
      )?.model_provider || 'openai'
    for (const { root, title, messages, key } of plans) {
      const id = threadId(key)
      if (one('SELECT id FROM threads WHERE id=?', id)) {
        ids.push('已存在 ' + id)
        continue
      }
      const start = messages[0].t,
        end = messages.at(-1).t
      const date = iso(start)
      const path = join(
        home,
        'sessions',
        ...date.slice(0, 10).split('-'),
        'rollout-' +
          date.slice(0, 19).replaceAll(':', '-') +
          '-' +
          id +
          '.jsonl',
      )
      const cwd = root || homedir()
      let project = null
      if (root) {
        if (!folder(root)) throw Error('原資料夾已移除')
        project = one(
          'SELECT project_id FROM project_roots WHERE path=?',
          root,
        )?.project_id
        if (!project) {
          project = randomUUID()
          const now = Date.now()
          run(
            'INSERT INTO projects(id,name,position,created_at_ms,updated_at_ms) SELECT ?,?,COALESCE(MAX(position),-1)+1,?,? FROM projects',
            project,
            basename(root) || root,
            now,
            now,
          )
          run(
            'INSERT INTO project_roots(project_id,position,path) VALUES (?,0,?)',
            project,
            root,
          )
        }
      }
      fs.mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
      const fd = fs.openSync(path, 'wx', 0o600)
      files.push(path)
      try {
        fs.writeFileSync(fd, rollout(id, cwd, messages, provider))
        fs.fsyncSync(fd)
      } finally {
        fs.closeSync(fd)
      }
      const first = messages.find((m) => m.role === 'user')?.text || ''
      run(
        `INSERT INTO threads(id,rollout_path,created_at,updated_at,source,model_provider,cwd,title,sandbox_policy,approval_mode,has_user_event,first_user_message,created_at_ms,updated_at_ms,recency_at,recency_at_ms,name,project_id,originator,preview)
      VALUES (?,?,?,?,'vscode',?,?,?,'{"type":"read-only"}','on-request',1,?,?,?,?,?,?,?,'history-bridge',?)`,
        id,
        path,
        Math.floor(start / 1000),
        Math.floor(end / 1000),
        provider,
        cwd,
        title,
        first,
        start,
        end,
        Math.floor(end / 1000),
        end,
        title,
        project,
        first.slice(0, 200),
      )
      ids.push(id)
    }
    db.exec('COMMIT')
    return ids
  } catch (e) {
    try {
      db.exec('ROLLBACK')
    } catch {}
    for (const p of files) fs.rmSync(p, { force: true })
    throw e
  } finally {
    db.close()
  }
}
