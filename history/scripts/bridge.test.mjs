import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { timeline, plan } from './bridge.mjs'
import { scanHistory, readHistory } from './scanner.mjs'
const a = {
  title: 'A',
  id: '1',
  root: process.cwd(),
  messages: [
    { role: 'user', text: 'hi', ts: 1700000000 },
    { role: 'assistant', text: 'ok', ts: 1700000002 },
  ],
}
const b = {
  ...a,
  id: '2',
  messages: [a.messages[0], { role: 'user', text: 'hi', ts: 1700000001 }],
}
test('stable time and multiplicity', () => {
  assert.deepEqual(
    timeline([a, b]).map((m) => m.text),
    ['hi', 'hi', 'ok'],
  )
  assert.equal(
    timeline([a, { messages: [...a.messages, a.messages[1]] }]).length,
    3,
  )
  assert.equal(timeline([a, a]).length, 2)
})
test('project boundaries', async () => {
  assert.equal((await plan([a, b])).length, 1)
  const c = { ...b, root: tmpdir() }
  assert.equal((await plan([a, c])).length, 2)
  await assert.rejects(plan([a, c], 'merge'))
  assert.equal((await plan([a, c], 'merge', a.root))[0].root, a.root)
  assert.equal((await plan([a, b], 'separate')).length, 2)
})
test('read long source without pruning', async () => {
  const home = mkdtempSync(join(tmpdir(), 'bridge-'))
  try {
    const dir = join(home, '.claude/projects/example')
    mkdirSync(dir, { recursive: true })
    const msg = (text) =>
      JSON.stringify({
        type: 'user',
        cwd: dir,
        sessionId: 'sample',
        message: { role: 'user', content: text },
      }) + '\n'
    writeFileSync(
      join(dir, 'a.jsonl'),
      msg('x'.repeat(700000)) + msg('repeat').repeat(4001),
    )
    const { tasks } = await scanHistory({ home, env: {} })
    const d = await readHistory(tasks[0])
    assert.equal(d.messages[0].text.length, 700000)
    assert.equal(d.messages.length, 4002)
    assert.equal(d.truncated, false)
  } finally {
    rmSync(home, { recursive: true })
  }
})
test('untimed exports retain sequence and share opening exchange', () => {
  const messages = a.messages.map(({ role, text }) => ({ role, text }))
  const result = timeline([
    { messages, updatedAt: 100 },
    { messages: [...messages, { role: 'user', text: 'next' }], updatedAt: 200 },
  ])
  assert.deepEqual(
    result.map((m) => m.text),
    ['hi', 'ok', 'next'],
  )
})

test('Claude side chat remains distinct when the copied transcript reuses its parent id', async () => {
  const home = mkdtempSync(join(tmpdir(), 'bridge-'))
  try {
    const dir = join(home, '.claude/projects/project')
    mkdirSync(dir, { recursive: true })
    const parent = '11111111-2222-4333-8444-555555555555'
    const child = '11111111-2222-4333-8444-666666666666'
    for (const id of [parent, child]) {
      writeFileSync(
        join(dir, id + '.jsonl'),
        JSON.stringify({
          type: 'user',
          cwd: dir,
          sessionId: parent,
          message: { role: 'user', content: 'shared first turn' },
        }) + '\n',
      )
    }
    const { tasks } = await scanHistory({ home, env: {} })
    assert.deepEqual(tasks.map((t) => t.nativeId).sort(), [parent, child])
  } finally {
    rmSync(home, { recursive: true })
  }
})
test('simplified, traditional and spaced coordinator titles combine only inside the same project', async () => {
  const plans = await plan([
    { ...a, title: '统筹AI' },
    { ...b, title: '統籌 AI' },
  ])
  assert.equal(plans.length, 1)
  assert.equal(plans[0].messages.length, 3)
})
