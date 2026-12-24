import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { readFileSync, mkdirSync, writeFileSync, rmSync, linkSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { catalog, plan } from './bridge.mjs'
import { bridgeHome, detectTarget, getAdapter, listTargets } from './targets.mjs'

const nonce = () => randomBytes(32).toString('hex')

const stateFile = () => join(bridgeHome(), '.history-bridge-ui.json')

function currentUI() {
  const state = stateFile()
  let info
  try {
    info = JSON.parse(readFileSync(state, 'utf8'))
  } catch (e) {
    if (e.code === 'ENOENT') return
    throw e
  }
  const { pid, port, key } = info
  if (
    !Number.isInteger(pid) ||
    pid <= 0 ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !/^[a-f0-9]{64}$/.test(key)
  )
    throw Error('无效的界面状态文件')
  try {
    process.kill(pid, 0) // Only check liveness. Never terminate by stored PID.
    return info
  } catch (e) {
    if (e.code !== 'ESRCH') throw e
    forget(key)
  }
}

function forget(key) {
  const state = stateFile()
  try {
    if (JSON.parse(readFileSync(state, 'utf8')).key === key) rmSync(state)
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
}

export async function stopUI() {
  const info = currentUI()
  if (!info) return console.log('图形界面未运行')
  const origin = 'http://127.0.0.1:' + info.port
  const response = await fetch(origin + '/close', {
    method: 'POST',
    headers: { origin, authorization: info.key },
    body: '{}',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
  if (response.status === 409) throw Error('操作进行中，请完成后再停止')
  if (!response.ok || !(await response.json()).closed)
    throw Error('无法确认界面已停止')
  console.log('图形界面已停止，端口已释放')
}

export function startUI({
  describe,
  commit,
  verifyIds,
  defaultTarget = detectTarget(),
  targets = listTargets(),
  files,
  query,
  include,
  open,
}) {
  if (currentUI()) throw Error('界面已运行。请先执行 history stop 再启动')
  const key = nonce()
  const token = nonce()
  const html = readFileSync(new URL('./ui.html', import.meta.url))
  const js = readFileSync(new URL('./ui-client.js', import.meta.url))
  const homeDir = bridgeHome()
  const state = stateFile()
  let origin,
    tasks,
    revision,
    preview,
    busy = false,
    timer
  const stop = () => {
    clearTimeout(timer)
    server.close()
    forget(key)
  }
  function touch() {
    clearTimeout(timer)
    timer = setTimeout(stop, 60 * 60 * 1000).unref()
  }
  const server = createServer(async (req, res) => {
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    )
    if ('http://' + req.headers.host !== origin) return res.writeHead(403).end()
    if (req.method === 'GET' && req.url === '/')
      return res
        .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        .end(html)
    if (req.method === 'GET' && req.url === '/client.js')
      return res
        .writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' })
        .end(js)
    if (
      req.method !== 'POST' ||
      req.headers.origin !== origin ||
      (req.headers.authorization !== token &&
        !(req.url === '/close' && req.headers.authorization === key))
    )
      return res.writeHead(403).end()
    res.setHeader('Content-Type', 'application/json')
    if (busy)
      return res
        .writeHead(409)
        .end(JSON.stringify({ error: '正在处理其他操作，请稍后重试' }))
    busy = true
    touch()
    const send = (value) => res.end(JSON.stringify(value))
    try {
      let raw = ''
      req.setEncoding('utf8')
      for await (const piece of req) {
        raw += piece
        if (raw.length > 1024 * 1024) throw Error('请求过大')
      }
      const body = JSON.parse(raw)
      if (req.url === '/close') {
        res.setHeader('Connection', 'close')
        stop()
        send({ closed: true })
        return
      }
      if (req.url === '/list') {
        preview = null
        revision = nonce()
        const targetAgent = body.targetAgent
          ? getAdapter(body.targetAgent).id
          : defaultTarget
        const all = body.all ?? (include || targetAgent !== 'codex')
        tasks = await catalog(files, {
          env: { ...process.env, HISTORY_SKIP_CODEX: all ? '0' : '1' },
        })
        tasks.sort((a, b) => b.updatedAt - a.updatedAt)
        return send({
          revision,
          query,
          all,
          defaultTarget: targetAgent,
          targets,
          rows: tasks.map(
            ({ title, source, path, root, updatedAt, archived }, id) => ({
              id,
              title,
              source,
              path,
              root,
              updatedAt,
              archived,
            }),
          ),
        })
      }
      if (!tasks || revision !== body.revision)
        throw Error('列表已更新，请重新扫描')
      if (req.url === '/preview') {
        preview = null
        if (
          !Array.isArray(body.ids) ||
          !body.ids.length ||
          !['same', 'merge', 'separate'].includes(body.mode)
        )
          throw Error('请先选择会话和合并方式')
        const targetAgent = body.targetAgent
          ? getAdapter(body.targetAgent).id
          : defaultTarget
        const adapter = getAdapter(targetAgent)
        const selected = [...new Set(body.ids)].map((i) => {
          if (!Number.isInteger(i) || !tasks[i]) throw Error('无效编号')
          return tasks[i]
        })
        const merging = body.mode === 'merge'
        if (merging && selected.length < 2)
          throw Error('手动合并至少需要两条会话')
        if (
          !merging &&
          adapter.sourceKey &&
          selected.some((t) => t.source === adapter.sourceKey)
        )
          throw Error(`已选 ${adapter.label} 会话，请选择手动合并`)
        const roots = new Set(selected.map((t) => t.root).filter(Boolean))
        if (body.target && (!merging || !roots.has(body.target)))
          throw Error('目标必须是已选会话的有效目录')
        if (merging && roots.size > 1 && !body.target)
          throw Error('跨项目合并请选择目标目录')
        const plans = await plan(
          selected,
          body.mode,
          body.target || '',
          merging ? String(body.name || '').trim() : '',
          body.partial === true,
        )
        const report = describe(plans, targetAgent)
        preview = { plans, report, targetAgent, id: nonce() }
        return send({ id: preview.id, target: targetAgent, report })
      }
      if (!preview || preview.id !== body.id)
        throw Error('预览已失效，请重新预览')
      if (req.url === '/messages') {
        if (
          !Number.isInteger(body.index) ||
          !Number.isInteger(body.offset) ||
          body.offset < 0
        )
          throw Error('无效页码')
        const messages = preview.plans[body.index].messages
        return send(messages.slice(body.offset, body.offset + 30))
      }
      if (req.url === '/commit') {
        const { plans, report, targetAgent } = preview
        preview = null
        const result = await commit(plans, report, targetAgent)
        try {
          await verifyIds(
            report.map((r) => r.id),
            targetAgent,
          )
        } catch (e) {
          result.warning = '已写入，但校验未完成。' + e.message
        }
        return send(result)
      }
      throw Error('未知操作')
    } catch (e) {
      send({ error: e.message })
    } finally {
      busy = false
    }
  })
  server.listen(0, '127.0.0.1', () => {
    origin = 'http://127.0.0.1:' + server.address().port
    // Publish atomically so simultaneous launches cannot leave two listeners.
    const tmp = state + '.' + process.pid
    try {
      mkdirSync(homeDir, { recursive: true, mode: 0o700 })
      const info = { pid: process.pid, port: server.address().port, key }
      writeFileSync(tmp, JSON.stringify(info), { flag: 'wx', mode: 0o600 })
      linkSync(tmp, state)
    } catch (e) {
      server.close()
      console.error(e.code === 'EEXIST' ? '界面已运行' : e.message)
      process.exitCode = 1
      return
    } finally {
      rmSync(tmp, { force: true })
    }
    process.once('exit', () => forget(key))
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    const url = origin + '/#' + token
    console.log(url)
    touch()
    if (open) {
      const cmd =
        process.platform === 'darwin'
          ? 'open'
          : process.platform === 'win32'
            ? 'explorer.exe'
            : 'xdg-open'
      const child = spawn(cmd, [url], { stdio: 'ignore', detached: true })
      child.on('error', () => console.error('请在本机打开上面的链接'))
      child.unref()
    }
  })
}
