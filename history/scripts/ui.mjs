import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { catalog, plan } from './bridge.mjs'

const nonce = () => randomBytes(32).toString('hex')

export function startUI({
  describe,
  commit,
  verifyIds,
  files,
  query,
  include,
  open,
}) {
  const token = nonce()
  const html = readFileSync(new URL('./ui.html', import.meta.url))
  const js = readFileSync(new URL('./ui-client.js', import.meta.url))
  let origin,
    tasks,
    revision,
    preview,
    busy = false,
    timer
  const stop = () => {
    clearTimeout(timer)
    server.close()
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
      req.headers.authorization !== token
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
        send({ closed: true })
        stop()
        return
      }
      if (req.url === '/list') {
        preview = null
        revision = nonce()
        const all = body.all ?? include
        tasks = await catalog(files, {
          env: { ...process.env, HISTORY_SKIP_CODEX: all ? '0' : '1' },
        })
        tasks.sort((a, b) => b.updatedAt - a.updatedAt)
        return send({
          revision,
          query,
          all,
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
        const selected = [...new Set(body.ids)].map((i) => {
          if (!Number.isInteger(i) || !tasks[i]) throw Error('无效编号')
          return tasks[i]
        })
        const merging = body.mode === 'merge'
        if (merging && selected.length < 2)
          throw Error('手动合并至少需要两条会话')
        if (!merging && selected.some((t) => t.source === 'codex'))
          throw Error('已选 Codex 会话，请选择手动合并')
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
        const report = describe(plans)
        preview = { plans, report, id: nonce() }
        return send({ id: preview.id, report })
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
        const { plans, report } = preview
        preview = null
        const result = await commit(plans, report)
        try {
          await verifyIds(report.map((r) => r.id))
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
