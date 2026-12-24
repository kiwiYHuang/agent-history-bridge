import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const cli = join(root, 'history/scripts/cli.mjs')
const demo = ['--file', 'examples/demo.json']

function makeRun(env) {
  return (...args) =>
    JSON.parse(
      execFileSync(process.execPath, [cli, ...args], {
        cwd: root,
        env: { ...process.env, ...env },
      }),
    )
}

test('Claude Code target: merge, write JSONL + custom-title, verify, imports, idempotent retry', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'history-claude-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const claudeDir = join(home, '.claude')
  const run = makeRun({
    HOME: home,
    USERPROFILE: home,
    CLAUDE_CONFIG_DIR: claudeDir,
    CODEX_HOME: '',
  })

  const targetsInfo = run('targets')
  assert.equal(targetsInfo.defaultTarget, 'claude')

  const list = run('show', ...demo)
  const ids = list.rows.map((r) => r.id).sort()
  const res = run(
    'merge',
    ...ids,
    ...demo,
    '--folder',
    home,
    '--name',
    'Claude Handoff',
    '--target',
    'claude',
    '--apply',
  )
  assert.equal(res.target, 'claude')
  assert.equal(res.results[0].status, '已写入')
  assert.ok(existsSync(res.results[0].path))
  assert.match(res.results[0].command, /^claude --resume /)

  const [verified] = run('verify', res.results[0].id, '--target', 'claude')
  assert.equal(verified.verified, true)
  assert.equal(verified.messages, 4)
  assert.equal(verified.title, 'Claude Handoff')

  const imports = run('imports', '--target', 'claude')
  assert.equal(imports.total, 1)
  assert.equal(imports.rows[0].title, 'Claude Handoff')

  const retry = run(
    'merge',
    ...ids,
    ...demo,
    '--folder',
    home,
    '--name',
    'Claude Handoff',
    '--target',
    'claude',
    '--apply',
  )
  assert.equal(retry.results[0].status, '已存在')
})

test('OpenCode target: supports modern session_v2 schema with backup and verify', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'history-opencode-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const ocDir = join(home, 'opencode')
  mkdirSync(ocDir, { recursive: true })
  const dbPath = join(ocDir, 'opencode.db')
  const db = new DatabaseSync(dbPath)
  db.exec(`
    CREATE TABLE project(id PRIMARY KEY, worktree, vcs, name, time_created, time_updated);
    CREATE TABLE session_v2(id PRIMARY KEY, project_id, slug, directory, title, version, time_created, time_updated);
    CREATE TABLE session_message(id PRIMARY KEY, session_id, seq, type, time_created, time_updated, data);
    CREATE TABLE session_part(id PRIMARY KEY, message_id, session_id, ordinal, type, time_created, time_updated, data);
  `)
  db.close()

  const run = makeRun({
    HOME: home,
    USERPROFILE: home,
    OPENCODE_DB: dbPath,
    CLAUDE_CONFIG_DIR: '',
    CODEX_HOME: '',
  })

  const targetsInfo = run('targets')
  assert.equal(targetsInfo.defaultTarget, 'opencode')

  const list = run('show', ...demo)
  const ids = list.rows.map((r) => r.id).sort()
  const res = run(
    'merge',
    ...ids,
    ...demo,
    '--folder',
    home,
    '--name',
    'OpenCode Handoff',
    '--target',
    'opencode',
    '--apply',
  )
  assert.equal(res.target, 'opencode')
  assert.equal(res.results[0].status, '已写入')
  assert.ok(existsSync(join(res.snapshot, 'opencode.db')))
  assert.match(res.results[0].command, /^opencode -s hb_/)

  const [verified] = run('verify', res.results[0].id, '--target', 'opencode')
  assert.equal(verified.verified, true)
  assert.equal(verified.messages, 4)

  const imports = run('imports', '--target', 'opencode')
  assert.equal(imports.total, 1)
})

test('Markdown target: universal export for any agent with verify and imports', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'history-md-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const run = makeRun({
    HOME: home,
    USERPROFILE: home,
    HISTORY_BRIDGE_HOME: home,
    CLAUDE_CONFIG_DIR: '',
    OPENCODE_DB: '',
    CODEX_HOME: '',
  })

  const list = run('show', ...demo)
  const ids = list.rows.map((r) => r.id).sort()
  const res = run(
    'merge',
    ...ids,
    ...demo,
    '--folder',
    home,
    '--name',
    'Universal Context',
    '--target',
    'markdown',
    '--apply',
  )
  assert.equal(res.target, 'markdown')
  assert.equal(res.results[0].status, '已写入')
  assert.ok(existsSync(res.results[0].path))
  const md = readFileSync(res.results[0].path, 'utf8')
  assert.match(md, /^# Universal Context/m)

  const [verified] = run('verify', res.results[0].id, '--target', 'markdown')
  assert.equal(verified.verified, true)
  assert.equal(verified.messages, 4)

  const imports = run('imports', '--target', 'markdown')
  assert.equal(imports.total, 1)
})
