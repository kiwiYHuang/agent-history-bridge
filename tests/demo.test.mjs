import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

test('install, list, preview, dry-run, merge, verify and retry in a temporary home', (t) => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const home = mkdtempSync(join(tmpdir(), 'history-demo-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const options = {
    cwd: root,
    env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: home },
  }
  execFileSync(process.execPath, ['install.mjs'], options)
  const cli = join(home, '.agents/skills/history/scripts/cli.mjs')
  const run = (...args) =>
    JSON.parse(execFileSync(process.execPath, [cli, ...args], options))
  const demo = ['--file', 'examples/demo.json']
  const list = run('show', ...demo)
  assert.equal(list.total, 2)
  const ids = list.rows.map((x) => x.id).sort()
  assert.deepEqual(ids, ['37febdfe77', '73d1601664'])
  assert.equal(run('preview', ids[0], ...demo).results[0].tail.length, 2)
  const args = ['merge', ...ids, ...demo, '--folder', home, '--target', 'codex']
  const dry = run(...args)
  assert.equal(dry.readOnly, true)
  assert.equal(dry.results[0].count, 4)
  const file = join(home, 'state_5.sqlite')
  assert.ok(!existsSync(file))
  const db = new DatabaseSync(file)
  db.exec(`
    CREATE TABLE threads(id PRIMARY KEY,rollout_path,created_at,updated_at,source,model_provider,
      cwd,title,sandbox_policy,approval_mode,has_user_event,first_user_message,created_at_ms,
      updated_at_ms,recency_at,recency_at_ms,name,project_id,originator,preview,archived);
    CREATE TABLE projects(id PRIMARY KEY,name,position,created_at_ms,updated_at_ms);
    CREATE TABLE project_roots(project_id,position,path);
  `)
  db.close()
  const first = run(...args, '--apply')
  assert.ok(existsSync(join(first.snapshot, 'state_5.sqlite')))
  assert.equal(first.results[0].id, dry.results[0].id)
  const [verified] = run('verify', first.results[0].id, '--target', 'codex')
  assert.equal(verified.messages, 4)
  assert.ok(verified.project)
  assert.equal(run(...args, '--apply').results[0].exists, true)
  assert.equal(run('imports', '--target', 'codex').total, 1)
})
