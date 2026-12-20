import {
  at,
  byteLimit,
  decode,
  fileCount,
  fix,
  parseValue,
  report,
  type,
  type Locale,
  type Kind,
  type Issue,
} from './check.ts'
import en from '../examples/en.json'
import zh from '../examples/zh-CN.json'
import fr from '../examples/fr.json'
import ja from '../examples/ja.json'

const $ = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as T
const element = <T extends keyof HTMLElementTagNameMap>(tag: T, text = '', cls = '') => {
  const e = document.createElement(tag)
  e.textContent = text
  e.className = cls
  return e
}
const button = (title: string, run: () => void, cls = '') => {
  const b = element('button', title, cls)
  b.onclick = run
  return b
}
const kinds: Record<Kind, string> = {
  tokens: '占位符',
  missing: '缺少键',
  extra: '多余键',
  type: '类型',
  length: '数组长度',
}
const demo: Locale[] = [
  { name: 'en.json', data: en },
  { name: 'zh-CN.json', data: zh },
  { name: 'fr.json', data: fr },
  { name: 'ja.json', data: ja },
]
let base = demo[0],
  targets = demo.slice(1),
  index = 0,
  page = 0,
  selected = '',
  state = report(base, targets)
let undo: { index: number; item: Locale; path: string } | null = null
let dirty = false,
  editing = false
const search = $<HTMLInputElement>('search'),
  filter = $<HTMLSelectElement>('filter'),
  dialog = $<HTMLDialogElement>('dialog')
const shownPath = (s: string) =>
  JSON.stringify(s)
    .slice(1, -1)
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, (c) => '\\u' + c.charCodeAt(0).toString(16))
const message = (s = '', error = false) => {
  $('msg').textContent = s
  $('msg').classList.toggle('error', error)
}
function discard() {
  return !editing || confirm('放弃尚未保存的输入？')
}
function label(t: string) {
  return element('label', t)
}
function edit(issue: Issue | undefined) {
  editing = false
  const el = $('detail')
  el.replaceChildren()
  if (!issue) {
    el.append(
      element(
        'div',
        state.results[index].issues.length ? '没有符合条件的问题' : '✓  当前译文通过检查',
        'empty',
      ),
    )
    return
  }
  const { path, kind, missing, extra } = issue
  const source = at(base.data, path),
    local = at(targets[index].data, path)
  const tags = element('div', '', 'tags')
  tags.append(element('span', kinds[kind], 'badge ' + kind))
  const tokenLabel = (list: string[]) =>
    list.slice(0, 5).join(' ') + (list.length > 5 ? ' … 共 ' + list.length + ' 个' : '')
  if (missing.length) tags.append(element('span', '缺少 ' + tokenLabel(missing), 'chip minus'))
  if (extra.length) tags.append(element('span', '多出 ' + tokenLabel(extra), 'chip plus'))
  if (kind === 'type') tags.append(element('span', type(local) + ' → ' + type(source), 'chip'))
  if (kind === 'length' && Array.isArray(source) && Array.isArray(local))
    tags.append(element('span', local.length + ' → ' + source.length, 'chip'))
  const plain = typeof source === 'string'
  const present = (v: unknown) =>
    v === undefined ? '（无此键）' : typeof v === 'string' ? v : JSON.stringify(v, null, 2)
  el.append(
    element('code', shownPath(path)),
    tags,
    label('基线　/　' + base.name),
    element('pre', present(source)),
  )
  const actions = element('div', '', 'actions')
  function save(value: Parameters<typeof fix>[2]) {
    try {
      const item = targets[index]
      const data = fix(item.data, path, value)
      undo = { index, item, path }
      targets[index] = { ...item, data }
      state = report(base, targets)
      dirty = true
      render()
      if (state.results[index].issues.some((i) => i.path === path))
        message('修改已保存，当前键仍有问题。', true)
      else message('已更新当前译文，请记得导出。')
    } catch (e) {
      message((e as Error).message, true)
    }
  }
  const name = targets[index].name
  if (kind === 'extra') {
    el.append(label('译文　/　' + name), element('pre', present(local)))
    const remove = button('删除多余键', () => save(undefined), 'primary')
    remove.id = 'remove'
    actions.append(remove)
  } else {
    const input = element('textarea')
    input.id = 'edit'
    input.spellcheck = false
    input.value = local === undefined ? '' : plain ? present(local) : JSON.stringify(local, null, 2)
    input.oninput = () => {
      editing = true
      message('输入尚未保存。')
    }
    const l = label('译文　/　' + name + (plain ? ' · 文本' : ' · JSON'))
    l.htmlFor = 'edit'
    const copy = button('填入基线', () => {
      input.value = present(source)
      editing = true
      input.focus()
      message('请翻译后保存。')
    })
    const apply = button(
      '保存并复查',
      () => {
        try {
          save(plain ? input.value : parseValue(input.value))
        } catch (e) {
          message((e as Error).message, true)
        }
      },
      'primary',
    )
    apply.id = 'apply'
    copy.id = 'copy'
    el.append(l, input)
    actions.append(copy, apply)
  }
  el.append(actions)
}
function render() {
  message()
  $('total').textContent = String(state.total)
  $('base').textContent = '基线  ' + base.name + '　/　' + targets.length + ' 份译文'
  $('tabs').replaceChildren(
    ...state.results.map((r, i) => {
      const b = button('', () => {
        if (i !== index && discard()) {
          index = i
          resetFilters()
          render()
        }
      })
      b.setAttribute('aria-pressed', String(index === i))
      b.append(
        element('strong', r.name),
        element('b', r.issues.length ? String(r.issues.length) : '✓'),
        element('span', r.issues.length ? '项问题' : '已通过'),
      )
      return b
    }),
  )
  $('undo').disabled = !undo
  const all = state.results[index].issues
  const value = filter.value
  filter.replaceChildren(
    new Option('全部类型', ''),
    ...(Object.keys(kinds) as Kind[]).map(
      (k) => new Option(kinds[k] + ' · ' + all.filter((i) => i.kind === k).length, k),
    ),
  )
  filter.value = value
  const q = search.value.toLowerCase()
  const rows = all.filter(
    (i) => (!value || i.kind === value) && shownPath(i.path).toLowerCase().includes(q),
  )
  const pages = Math.max(1, Math.ceil(rows.length / 8))
  page = Math.min(page, pages - 1)
  const slice = rows.slice(page * 8, page * 8 + 8)
  const current = slice.find((i) => i.path === selected) ?? slice[0]
  selected = current?.path ?? ''
  $('summary').textContent = rows.length + ' / ' + all.length + ' 项'
  $('rows').replaceChildren(
    ...slice.map((i) => {
      const b = button(
        '',
        () => {
          if (i.path !== selected && discard()) {
            selected = i.path
            render()
            if (innerWidth <= 900) $('detail').scrollIntoView({ block: 'start' })
          }
        },
        'row',
      )
      b.setAttribute('aria-pressed', String(i === current))
      b.append(element('code', shownPath(i.path)), element('span', kinds[i.kind], 'badge ' + i.kind))
      return b
    }),
  )
  $('page').textContent = page + 1 + ' / ' + pages
  $('prev').disabled = !page
  $('next').disabled = page === pages - 1
  edit(current)
}
function resetFilters() {
  search.value = ''
  filter.value = ''
  selected = ''
  page = 0
}
function replace(items: Locale[]) {
  const next = report(items[0], items.slice(1))
  base = items[0]
  targets = items.slice(1)
  state = next
  index = 0
  undo = null
  dirty = false
  resetFilters()
  render()
}
let oldFilter = '',
  oldQuery = ''
filter.onfocus = () => {
  oldFilter = filter.value
}
filter.onchange = () => {
  if (!discard()) {
    filter.value = oldFilter
    return
  }
  oldFilter = filter.value
  page = 0
  render()
}
search.onfocus = () => {
  oldQuery = search.value
}
search.oninput = () => {
  if (!discard()) {
    search.value = oldQuery
    return
  }
  oldQuery = search.value
  page = 0
  render()
}
$('prev').onclick = () => {
  if (discard()) {
    page--
    render()
  }
}
$('next').onclick = () => {
  if (discard()) {
    page++
    render()
  }
}
$('undo').onclick = () => {
  if (!undo || !discard()) return
  index = undo.index
  targets[index] = undo.item
  resetFilters()
  selected = undo.path
  undo = null
  state = report(base, targets)
  page = Math.max(0, Math.floor(state.results[index].issues.findIndex((i) => i.path === selected) / 8))
  render()
  message('已撤销上次修改。')
}
$('reset').onclick = () => {
  if ((!dirty && !editing && base === demo[0]) || confirm('恢复示例会替换当前工作区，继续吗？'))
    replace(demo)
}
$('open').onclick = () => {
  $('problem').textContent = ''
  dialog.showModal()
}
$('cancel').onclick = () => dialog.close()
async function read(f: File) {
  try {
    if (f.size > byteLimit) throw Error('文件不能超过 1 MiB')
    return { name: f.name, data: decode(new Uint8Array(await f.arrayBuffer())) }
  } catch (e) {
    throw Error(f.name + ' · ' + (e as Error).message)
  }
}
let job = 0
dialog.onclose = () => {
  job++
  $('start').disabled = false
}
$('start').onclick = async () => {
  const id = ++job
  $('problem').textContent = ''
  $('start').disabled = true
  try {
    const source = $<HTMLInputElement>('source').files?.[0],
      list = Array.from($<HTMLInputElement>('targets').files ?? [])
    if (!source || !list.length || list.length > fileCount)
      throw Error('请指定基线和 1 至 8 个译文文件。')
    const items = await Promise.all([source, ...list].map(read))
    if (id !== job || !dialog.open) return
    if ((dirty || editing) && !confirm('载入后原有修改会被替换，继续吗？')) return
    replace(items)
    dialog.close()
  } catch (e) {
    if (id === job) $('problem').textContent = (e as Error).message
  } finally {
    if (id === job) $('start').disabled = false
  }
}
function download(data: unknown, name: string) {
  if (editing) {
    message('请先保存当前输入，再导出。', true)
    return
  }
  const link = element('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
$('report').onclick = () => download(state, 'alignmint-report.json')
$('export').onclick = () =>
  download(targets[index].data, 'checked-' + targets[index].name.replace(/\.json$/i, '') + '.json')
render()
