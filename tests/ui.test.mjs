import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

test(
  'local UI requires its launch key, binds preview to a scan and stops on close',
  { timeout: 15000 },
  async (t) => {
    const home = mkdtempSync(join(tmpdir(), 'history-web-'))
    const server = spawn(
      process.execPath,
      [
        'history/scripts/cli.mjs',
        'ui',
        'shop',
        '--file',
        'examples/demo.json',
        '--no-open',
      ],
      {
        cwd: fileURLToPath(new URL('../', import.meta.url)),
        env: { ...process.env, HOME: home, CODEX_HOME: home },
      },
    )
    t.after(() => {
      server.kill()
      rmSync(home, { recursive: true, force: true })
    })
    const url = new URL(String((await once(server.stdout, 'data'))[0]).trim())
    assert.equal(url.hostname, '127.0.0.1')
    const token = url.hash.slice(1)
    const request = (
      path,
      body = {},
      origin = url.origin,
      authorization = token,
    ) =>
      fetch(url.origin + '/' + path, {
        method: 'POST',
        headers: { origin, authorization },
        body: JSON.stringify(body),
      })
    const post = async (...args) => (await request(...args)).json()
    const html = await (await fetch(url.origin)).text()
    assert(!html.includes(token))
    assert.equal((await request('list', {}, url.origin, 'other')).status, 403)
    assert.equal(
      (await request('commit', {}, 'https://example.org')).status,
      403,
    )
    const { revision, rows, query } = await post('list')
    assert.equal(query, 'shop')
    assert.equal(rows.length, 2)
    const selection = { revision, mode: 'same', ids: [0, 1] }
    const { report, id } = await post('preview', selection)
    assert.equal(report[0].count, 4)
    assert.equal(
      (await post('messages', { id, revision, index: 0, offset: 0 })).length,
      4,
    )
    assert.ok((await post('commit', { id: 'invalid', revision })).error)
    await post('list')
    assert.ok((await post('commit', { id, revision })).error)
    assert.deepEqual(readdirSync(home), ['.history-bridge-ui.json'])
    const done = once(server, 'exit')
    assert.ok((await post('close')).closed)
    assert.equal((await done)[0], 0)
    assert.deepEqual(readdirSync(home), [])
  },
)

test('UI is opt-in, single instance and stoppable across processes', { timeout: 15000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'history-stop-'))
  const opts = {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env: { ...process.env, HOME: home, CODEX_HOME: home },
  }
  const cli = 'history/scripts/cli.mjs'
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], {
    ...opts, encoding: 'utf8', timeout: 3000,
  })
  t.after(() => rmSync(home, { recursive: true, force: true }))
  assert.equal(run('show', '--file', 'examples/demo.json').status, 0)
  assert.match(run('stop').stdout, /未运行/)
  assert.deepEqual(readdirSync(home), [])
  for (const crash of [true, false]) {
    const server = spawn(process.execPath, [cli, 'ui', '--no-open'], opts)
    t.after(() => server.kill())
    const done = once(server, 'exit')
    const url = new URL(String((await once(server.stdout, 'data'))[0]).trim())
    assert.match(run('ui', '--no-open').stderr, /已运行/)
    if (crash) server.kill('SIGKILL')
    else assert.match(run('stop').stdout, /已停止/)
    await done
    await assert.rejects(fetch(url.origin))
  }
  assert.match(run('stop').stdout, /未运行/)
  assert.deepEqual(readdirSync(home), [])
})
