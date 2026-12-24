const $ = (id) => document.getElementById(id)
const el = (tag, text, cls = '') => {
  const x = document.createElement(tag)
  x.textContent = text
  x.className = cls
  return x
}
const token = location.hash.slice(1) || sessionStorage.getItem('history')
if (location.hash) {
  sessionStorage.setItem('history', token)
  history.replaceState(null, '', '/')
}
const picked = new Set()
let includeAll = false,
  revision,
  rows = [],
  visible = [],
  preview,
  only = false,
  working = false
async function api(method, body = {}) {
  const r = await fetch('/' + method, {
    method: 'POST',
    headers: { Authorization: token || '' },
    body: JSON.stringify({ revision, ...body }),
  })
  if (r.status === 403) throw Error('请用启动时的完整链接打开页面。')
  const result = await r.json()
  if (result.error) throw Error(result.error)
  return result
}
function note(text = '') {
  $('note').textContent = text
}
function controls() {
  if (!$('preview')) return
  $('preview').disabled = working || !picked.size
  $('commit').disabled = working || !preview
}
async function run(fn) {
  if (working) return
  working = true
  document
    .querySelectorAll('button,select,input')
    .forEach((t) => (t.disabled = true))
  try {
    await fn()
  } catch (e) {
    note(
      e.message === 'Failed to fetch'
        ? '服务已关闭或超时，请重新启动 history ui。'
        : e.message,
    )
  } finally {
    working = false
    document
      .querySelectorAll('button,select,input')
      .forEach((t) => (t.disabled = false))
    controls()
    document
      .querySelectorAll('button[data-end]')
      .forEach((b) => (b.disabled = true))
  }
}
function empty(box, title, body) {
  const div = el('div', '', 'empty')
  div.append(el('b', title), el('span', body))
  $(box).replaceChildren(div)
}
function reset() {
  preview = null
  note()
  controls()
  empty(
    'view',
    picked.size ? '已选 ' + picked.size + ' 条对话' : '还没有选择对话',
    picked.size
      ? '确认导入目标与方式后，点击「生成预览」核对内容和目标目录。'
      : '勾选要导入的对话，支持跨来源、跨项目选择。',
  )
  $('options').hidden = $('mode').value !== 'merge'
  const target = $('target'),
    old = target.value
  target.replaceChildren(new Option('自动匹配原目录', ''))
  for (const p of new Set(
    [...picked].map((id) => rows[id].root).filter(Boolean),
  ))
    target.add(new Option(p, p, false, p === old))
}
function count() {
  $('count').textContent =
    '已选 ' + picked.size + ' · 显示 ' + visible.length + ' 条'
  $('chosen').textContent = only ? '返回列表' : '只看已选'
}
function render() {
  const words = $('search').value.toLowerCase().trim().split(/\s+/)
  visible = rows.filter((t) =>
    only
      ? picked.has(t.id)
      : (!$('source').value || $('source').value === t.source) &&
        (!$('project').value ||
          $('project').value === (t.root || t.path || '无目录')) &&
        words.every((q) =>
          [t.title, t.source, t.path, t.root]
            .join(' ')
            .toLowerCase()
            .includes(q),
        ),
  )
  count()
  const fragment = document.createDocumentFragment()
  for (const t of visible) {
    const label = el('label', ''),
      input = el('input', ''),
      info = el('span', '', 'info')
    input.type = 'checkbox'
    input.checked = picked.has(t.id)
    input.onchange = () => {
      input.checked ? picked.add(t.id) : picked.delete(t.id)
      reset()
      if (only) render()
      else count()
    }
    const title = el('strong', t.title, 'clip'),
      path = el('small', t.root || '无项目 · ' + (t.path || '缺少目录'), 'clip')
    title.title = t.title
    path.title = path.textContent
    const meta = el(
      'small',
      t.updatedAt ? new Date(t.updatedAt).toLocaleString() : '时间未知',
    )
    meta.prepend(el('span', t.source + (t.archived ? ' · 已归档' : ''), 'tag'))
    info.append(title, meta, path)
    label.append(input, info)
    fragment.append(label)
  }
  $('list').replaceChildren(fragment)
  if (!visible.length)
    empty(
      'list',
      '没有匹配的对话',
      only ? '返回列表以选择对话。' : '尝试更改关键词或筛选条件。',
    )
}
function scan(initial = false) {
  if (!initial && picked.size && !confirm('重新扫描会清除已选会话，继续吗？')) {
    $('all').checked = includeAll
    return
  }
  return run(async () => {
    reset()
    empty('list', '正在扫描本机历史…', '文件较多时可能需要几秒钟。')
    let data
    try {
      data = await api(
        'list',
        initial
          ? {}
          : { all: $('all').checked, targetAgent: $('targetAgent').value },
      )
    } catch (e) {
      rows = []
      picked.clear()
      visible = []
      count()
      reset()
      empty('list', '无法加载会话', '请重新扫描或重新启动服务。')
      throw e
    }
    revision = data.revision
    rows = data.rows
    only = false
    picked.clear()
    $('all').checked = includeAll = data.all
    if (initial && Array.isArray(data.targets)) {
      const sel = $('targetAgent')
      sel.replaceChildren()
      for (const t of data.targets) {
        const label = t.available ? t.label : `${t.label}（未检测到）`
        sel.add(new Option(label, t.id, false, t.id === data.defaultTarget))
      }
    }
    if (initial) $('search').value = data.query
    for (const [id, label, values] of [
      ['source', '全部来源', rows.map((t) => t.source)],
      ['project', '全部项目', rows.map((t) => t.root || t.path || '无目录')],
    ]) {
      const select = $(id)
      select.replaceChildren(new Option(label, ''))
      for (const v of [...new Set(values)].sort()) select.add(new Option(v, v))
    }
    render()
    reset()
  })
}
$('scan').onclick = () => scan()
$('all').onchange = () => scan()
$('targetAgent').onchange = () => reset()
for (const id of ['source', 'search', 'project'])
  $(id).oninput = () => {
    only = false
    render()
  }
$('chosen').onclick = () => {
  only = !only
  render()
}
$('select').onclick = () => {
  visible.forEach((t) => picked.add(t.id))
  reset()
  render()
}
$('clear').onclick = () => {
  picked.clear()
  only = false
  reset()
  render()
}
for (const id of ['mode', 'name', 'target', 'partial']) $(id).oninput = reset
async function page(box, index, offset, total) {
  const messages = await api('messages', { id: preview.id, index, offset })
  const nav = el('nav', '')
  const jump = (label, to) => {
    const b = el('button', label, 'link')
    if (to < 0 || to >= total || to === offset) {
      b.dataset.end = '1'
      b.disabled = true
    }
    b.onclick = () =>
      run(async () => {
        await page(box, index, to, total)
        box.scrollIntoView({ block: 'start' })
      })
    return b
  }
  nav.append(
    jump('上一页', offset - 30),
    el('small', Math.floor(offset / 30) + 1 + ' / ' + Math.ceil(total / 30)),
    jump('下一页', offset + 30),
  )
  const last = Math.floor((total - 1) / 30) * 30
  nav.append(
    jump(offset === last ? '最早' : '最新', offset === last ? 0 : last),
  )
  box.replaceChildren()
  if (total > 30) box.append(nav)
  for (const m of messages) {
    box.append(
      el(
        'small',
        (m.role === 'user' ? '用户' : '助手') +
          ' · ' +
          new Date(m.t).toLocaleString() +
          (m.exact ? '' : '（推算）'),
      ),
      el('pre', m.text, m.role),
    )
  }
}
$('preview').onclick = () =>
  run(async () => {
    reset()
    note('正在读取全文并整理时间线…')
    const merge = $('mode').value === 'merge'
    const data = await api('preview', {
      ids: [...picked],
      mode: $('mode').value,
      targetAgent: $('targetAgent').value,
      name: $('name').value,
      target: merge ? $('target').value : '',
      partial: $('partial').checked,
    })
    preview = data
    note()
    const total = data.report.reduce((n, r) => n + r.count, 0)
    const added = data.report.filter((r) => !r.exists).length
    $('view').replaceChildren(
      el(
        'strong',
        `目标：${data.target} · 预计新增 ${added} 条会话 · 共 ${total.toLocaleString()} 则消息`,
      ),
    )
    for (const [index, r] of data.report.entries()) {
      const d = el('details', ''),
        s = el('summary', r.title + (r.exists ? ' · 已存在' : ''))
      s.append(
        el(
          'small',
          r.sources.length +
            ' 个来源 → ' +
            r.count +
            ' 则消息 · ' +
            (r.folder || '无项目'),
        ),
        el(
          'small',
          r.first +
            ' — ' +
            r.last +
            (r.estimated ? ' · 推算时间 ' + r.estimated + ' 条' : '') +
            (r.partial ? ' · 不完整' : ''),
        ),
      )
      const box = el('div', '')
      d.append(s, box)
      $('view').append(d)
      d.ontoggle = () => {
        if (d.open && !box.childElementCount && !working)
          run(() => page(box, index, 0, r.count))
      }
      if (data.report.length === 1) {
        d.open = true
        await page(box, index, 0, r.count)
      }
    }
    if (!added) note('全部已存在，确认后可查看原会话链接或路径，不会重复创建。')
  })
$('commit').onclick = () =>
  run(async () => {
    const id = preview.id
    preview = null
    note('正在导入并校验…')
    const result = await api('commit', { id })
    note(result.warning || '')
    $('view').replaceChildren(
      el(
        'strong',
        result.warning
          ? `导入完成（${result.target}），请检查校验提示`
          : `导入完成（${result.target}），校验通过`,
      ),
    )
    for (const r of result.results) {
      const p = el('div', r.status + ' · ', 'result')
      if (r.url) {
        const link = el('a', r.title)
        link.href = r.url
        p.append(link)
      } else {
        p.append(el('strong', r.title))
      }
      p.append(el('small', 'ID · ' + r.id))
      if (r.command) p.append(el('code', r.command, 'cmd'))
      if (r.path) p.append(el('small', '文件 · ' + r.path))
      $('view').append(p)
    }
    if (result.snapshot)
      $('view').append(el('small', '索引备份 · ' + result.snapshot))
  })
$('close').onclick = () =>
  run(async () => {
    await api('close')
    sessionStorage.removeItem('history')
    document.body.replaceChildren(
      el('main', '本地服务已关闭，可安全关闭此页。'),
    )
  })
scan(true)
