export type Value = string | number | boolean | null | Value[] | Pack
export interface Pack {
  [key: string]: Value
}
export type Kind = 'missing' | 'extra' | 'type' | 'length' | 'tokens'
export interface Issue {
  path: string
  kind: Kind
  missing: string[]
  extra: string[]
}
export const byteLimit = 1024 * 1024
export function type(x: unknown) {
  return x === null ? 'null' : Array.isArray(x) ? 'array' : typeof x
}
export function parseValue(text: string): Value {
  if (new TextEncoder().encode(text).length > byteLimit) throw Error('文件不能超过 1 MiB')
  text = text.replace(/^\uFEFF/, '')
  // JSON.parse validates the syntax. Its object result alone would lose duplicate keys.
  let value: Value
  try {
    value = JSON.parse(text)
  } catch {
    throw Error('JSON 格式错误，请检查引号、括号和逗号')
  }
  const stack: Set<string>[] = []
  let nodes = 0
  for (const m of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}\[\]]|[^\s,:\[\]{}"]+/g)) {
    const t = m[0]
    if (t === '}' || t === ']') {
      stack.pop()
      continue
    }
    if (t.startsWith('"') && t.endsWith(':')) {
      const key: string = JSON.parse(t.slice(0, -1))
      if (key.length > 128) throw Error('单个键名不能超过 128 个 UTF-16 码元')
      const keys = stack.at(-1)!
      if (keys.has(key)) throw Error('同一对象中有重复键 ' + JSON.stringify(key))
      keys.add(key)
      continue
    }
    if (++nodes > 10000) throw Error('每个语言包至多包含 10,000 个值')
    if (t === '{' || t === '[') {
      stack.push(new Set())
      if (stack.length > 20) throw Error('对象和数组嵌套不能超过 20 层')
    } else if (
      /^[0-9-]/.test(t) &&
      (!Number.isFinite(Number(t)) || Math.abs(Number(t)) > Number.MAX_SAFE_INTEGER)
    )
      throw Error('数字超出支持范围')
  }
  return value
}
export function parsePack(text: string): Pack {
  const v = parseValue(text)
  if (type(v) !== 'object') throw Error('语言包根节点必须是 JSON 对象')
  return v as Pack
}
export function decode(bytes: Uint8Array): Pack {
  if (bytes.length > byteLimit) throw Error('文件不能超过 1 MiB')
  let input: string
  try {
    input = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw Error('文件必须采用 UTF-8 编码')
  }
  return parsePack(input)
}
function join(path: string, key: string) {
  return path + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1')
}
export function tokens(s: string) {
  const pattern = /(?<!\{)(\{\{?)\s*([_\p{L}][\p{L}\p{N}_.-]*|[0-9]+)\s*(\}\}?)(?!\})/gu
  return Array.from(s.matchAll(pattern))
    .filter((m) => m[1].length === m[3].length)
    .map((m) => m[1] + m[2] + m[3])
}
function difference(left: string[], right: string[]) {
  const counts = new Map<string, number>()
  for (const t of right) counts.set(t, (counts.get(t) ?? 0) + 1)
  return left.filter((t) => {
    const n = counts.get(t) ?? 0
    if (!n) return true
    counts.set(t, n - 1)
    return false
  })
}
export function compare(base: Pack, target: Pack, ignored: ReadonlySet<string> = new Set()): Issue[] {
  const issues: Issue[] = []
  function visit(a: Value | undefined, b: Value | undefined, path: string) {
    if (ignored.has(path)) return
    const add = (kind: Kind, missing: string[] = [], extra: string[] = []) =>
      issues.push({ path, kind, missing, extra })
    if (a === undefined) add('extra')
    else if (b === undefined) add('missing')
    else if (type(a) !== type(b)) add('type')
    else if (typeof a === 'string' && typeof b === 'string') {
      const l = tokens(a),
        r = tokens(b),
        missing = difference(l, r),
        extra = difference(r, l)
      if (missing.length || extra.length) add('tokens', missing, extra)
    } else if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) add('length')
      else a.forEach((v, i) => visit(v, b[i], join(path, String(i))))
    } else if (a && typeof a === 'object') {
      const l = a as Pack,
        r = b as Pack
      for (const k of new Set([...Object.keys(l), ...Object.keys(r)]))
        visit(
          Object.hasOwn(l, k) ? l[k] : undefined,
          Object.hasOwn(r, k) ? r[k] : undefined,
          join(path, k),
        )
    }
  }
  visit(base, target, '')
  return issues
}
function parts(path: string) {
  if (!path.startsWith('/') || /~(?![01])/.test(path)) throw Error('无效的 JSON Pointer')
  return path
    .slice(1)
    .split('/')
    .map((s) => s.replaceAll('~1', '/').replaceAll('~0', '~'))
}
function descend(root: Pack, keys: string[]) {
  let node: Value | undefined = root
  for (const key of keys) {
    if (
      !node ||
      typeof node !== 'object' ||
      !Object.hasOwn(node, key) ||
      (Array.isArray(node) && key === 'length')
    )
      return undefined
    node = (node as Pack)[key]
  }
  return node
}
export function at(root: Pack, path: string) {
  return descend(root, parts(path))
}
export function fix(target: Pack, path: string, value: Value | undefined): Pack {
  const copy = structuredClone(target)
  const keys = parts(path),
    key = keys.pop()!,
    parent = descend(copy, keys)
  if (!parent || typeof parent !== 'object') throw Error('找不到父节点')
  if (Array.isArray(parent)) {
    if (value === undefined || !/^(0|[1-9]\d*)$/.test(key) || +key >= parent.length)
      throw Error('无效的数组下标')
    parent[+key] = value
  } else if (value === undefined) delete parent[key]
  else
    Object.defineProperty(parent, key, { value, writable: true, enumerable: true, configurable: true })
  return parsePack(JSON.stringify(copy))
}
export const fileCount = 8
export interface Locale {
  name: string
  data: Pack
}
export function report(base: Locale, targets: Locale[], ignored: string[] = []) {
  if (!targets.length || targets.length > fileCount) throw Error('请选择 1 至 8 个译文文件')
  const names = [base, ...targets].map((f) => f.name)
  if (new Set(names).size !== names.length) throw Error('语言包文件名必须互不相同')
  const rules = new Set(ignored)
  for (const path of rules) parts(path)
  const results = targets.map((t) => ({ name: t.name, issues: compare(base.data, t.data, rules) }))
  return {
    base: base.name,
    ignored: [...rules],
    total: results.reduce((n, r) => n + r.issues.length, 0),
    results,
  }
}
