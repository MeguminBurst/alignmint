import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parsePack, compare } from '../src/check.ts'
test('paths preserve dots, slashes, empty keys and tildes', () => {
  const b = parsePack('{"a.b":"dot","a":{"b":true},"~x/y":{"":"blank"}}')
  const t = parsePack('{"a":{"b":1},"~x/y":{},"extra":true}')
  assert.deepEqual(
    compare(b, t).map((x) => [x.path, x.kind]),
    [
      ['/a.b', 'missing'],
      ['/a/b', 'type'],
      ['/~0x~1y/', 'missing'],
      ['/extra', 'extra'],
    ],
  )
})
test('compare multisets and syntax, not word order', () => {
  const a = { title: 'Hi {name} {{ name }} {0} {0}', note: '{city} {time}' }
  const b = { title: '{name} {0} {name}', note: '{time} {city}' }
  assert.deepEqual(compare(a, b), [
    { path: '/title', kind: 'tokens', missing: ['{{name}}', '{0}'], extra: ['{name}'] },
  ])
})
test('reject invalid JSON, duplicates, unsafe numbers and oversized packs before editing', () => {
  for (const s of [
    '[1]',
    'null',
    '',
    '{"x":1,"\\u0078":2}',
    '{"a":{"x":2,"x":1}}',
    '{"x":1e400}',
    '{"x":9007199254740993}',
    '{"x":"' + '嗨'.repeat(350000) + '"}',
    '{"x":'.repeat(22) + '0' + '}'.repeat(22),
  ])
    assert.throws(() => parsePack(s))
  assert.equal(parsePack('\uFEFF{"x":{"x":"{}: \\"x\\": 1"}}').x instanceof Object, true)
})
import { fix, at, decode, tokens } from '../src/check.ts'
test('editing missing keys never writes inherited fields or mutates input', () => {
  const p = parsePack('{"constructor":{},"nested":[{"name":"hi"}]}')
  const r = fix(p, '/constructor/__proto__', 'fixed')
  assert.equal(at(r, '/constructor/__proto__'), 'fixed')
  assert.equal(at(p, '/constructor/__proto__'), undefined)
  assert.equal(at(fix(r, '/nested/0/name', 'hey'), '/nested/0/name'), 'hey')
  assert.deepEqual(fix(r, '/constructor/__proto__', undefined), p)
  assert.throws(() => fix(p, '/__proto__/polluted', 'bad'))
  assert.throws(() => fix(p, '/nested/1', 'bad'))
  assert.throws(() => decode(Uint8Array.of(255)))
  assert.deepEqual(tokens('{a} {{0}} {{a} {b}} {{{name}}}'), ['{a}', '{{0}}'])
})
import { spawnSync } from 'node:child_process'
const run = (...args: string[]) =>
  spawnSync(process.execPath, ['src/cli.ts', ...args], { encoding: 'utf8' })
test('CI gate aggregates multiple files and distinguishes failures', () => {
  const en = 'examples/en.json',
    ja = 'examples/ja.json',
    zh = 'examples/zh-CN.json',
    fr = 'examples/fr.json'
  const check = run(en, zh, fr, ja, '--json', '--check')
  assert.equal(check.status, 2)
  const details = JSON.parse(check.stdout)
  assert.equal(details.total, 9)
  assert.deepEqual(
    details.results.map((r: { issues: unknown[] }) => r.issues.length),
    [6, 3, 0],
  )
  assert.equal(run(en, ja, '--check').status, 0)
  assert.equal(run(en, fr).status, 0)
  for (const args of [
    [en],
    [en, en],
    [en, 'no.json'],
    [en, ja, '--typo'],
    [en, ja, '--check', '--check'],
  ])
    assert.equal(run(...args).status, 1)
  assert.equal(run('--help').status, 0)
})
test('ignore rules skip a pointer subtree but not siblings with similar names', () => {
  const equal = run(
    'examples/en.json',
    'examples/fr.json',
    '--ignore=/library',
    '--ignore=/seed/save',
    '--check',
    '--json',
  )
  assert.equal(equal.status, 0)
  assert.equal(JSON.parse(equal.stdout).total, 0)
  assert.equal(run('examples/en.json', 'examples/fr.json', '--ignore=/lib', '--check').status, 2)
  for (const arg of ['--ignore=not-a-path', '--ignore=/~bad', '--ignore='])
    assert.equal(run('examples/en.json', 'examples/fr.json', arg).status, 1)
})
