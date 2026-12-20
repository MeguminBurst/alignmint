import { launch } from '../scripts/chrome.mjs'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
mkdirSync('docs', { recursive: true })
const b = await launch()
try {
  const p = await b.newPage({ offline: true, viewport: { width: 1400, height: 960 } }),
    errors = []
  p.setDefaultTimeout(3500)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url())
  })
  await p.goto(new URL('../dist/AlignMint.html', import.meta.url).href)
  const number = async (n) => assert.equal(await p.innerText('#total'), String(n))
  await number(9)
  await p.screenshot({ path: 'docs/preview.jpg', quality: 93 })
  await p.fill('#edit', '你好，{name}')
  await p.click('#apply')
  await number(8)
  await p.click('#undo')
  await number(9)
  p.on('dialog', (d) => d.accept())
  await p.fill('#search', 'sunlight')
  assert.equal(await p.locator('.row').count(), 1)
  await p.fill('#search', '')
  await p.selectOption('#filter', 'tokens')
  assert.equal(await p.locator('.row').count(), 3)
  await p.selectOption('#filter', '')
  const repair = async (path, value, n) => {
    await p.locator('.row').filter({ hasText: path }).click()
    if (value === undefined) await p.click('#remove')
    else {
      await p.fill('#edit', value)
      await p.click('#apply')
    }
    await number(n)
  }
  await repair('/library/welcome', '欢迎回来，{name}', 8)
  await repair('/library/shared', '由 {{gardener}} 分享', 7)
  await repair('/seed/sunlight', '日照', 6)
  await repair('/swap/request', '申请 {count} 袋种子', 5)
  await repair('/swap/archived', undefined, 4)
  await repair('/preferences/reminders', 'true', 3)
  const exportPath = async () => {
    const dl = p.waitForEvent('download')
    await p.click('#export')
    return (await dl).path()
  }
  const correctedZh = await exportPath()
  await p.click('#tabs button:nth-child(2)')
  await repair('/library/available', '{0} sachets sur {1} disponibles', 2)
  await repair('/library/filters', '["Tous","De saison","Enregistrés"]', 1)
  await repair('/seed/save', 'Ajouter au jardin', 0)
  const correctedFr = await exportPath()
  const gate = spawnSync(
    process.execPath,
    [
      'dist/alignmint.mjs',
      'examples/en.json',
      correctedZh,
      correctedFr,
      'examples/ja.json',
      '--check',
      '--json',
    ],
    { encoding: 'utf8' },
  )
  assert.equal(gate.status, 0, gate.stderr)
  assert.equal(JSON.parse(gate.stdout).total, 0)
  console.log('9 → 0: checked both exported translations with the bundled CLI.')
  await p.click('#open')
  const file = (name, content) => ({ name, mimeType: 'application/json', buffer: Buffer.from(content) })
  await p.setInputFiles('#source', file('en.json', '{"a.b":"Hi {name}","deep":{"s":true}}'))
  await p.setInputFiles('#targets', [
    file('jp.json', '{"a.b":"<img src=x>","deep":{"s":"false"}}'),
    file('fr.json', '{}'),
  ])
  await p.click('#start')
  await p.waitForSelector('dialog', { state: 'hidden' })
  await number(4)
  assert.equal(await p.locator('#detail img').count(), 0)
  await p.fill('#edit', 'こんにちは、{name}')
  await p.click('#apply')
  await number(3)
  await p.fill('#edit', 'oops')
  await p.click('#apply')
  await number(3)
  await p.fill('#edit', 'false')
  await p.click('#apply')
  await number(2)
  async function save(selector) {
    const dl = p.waitForEvent('download')
    await p.click(selector)
    return JSON.parse(readFileSync(await (await dl).path(), 'utf8'))
  }
  assert.deepEqual(await save('#export'), { 'a.b': 'こんにちは、{name}', deep: { s: false } })
  assert.equal((await save('#report')).total, 2)
  await p.click('#open')
  await p.setInputFiles('#source', file('bad.json', '{'))
  await p.setInputFiles('#targets', file('x.json', '{}'))
  await p.click('#start')
  await p.waitForSelector('#problem:not(:empty)')
  await number(2)
  await p.keyboard.press('Escape')
  await p.click('#tabs button:nth-child(2)')
  for (const width of [1000, 810, 400, 320]) {
    await p.setViewportSize({ width, height: 844 })
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
      'overflow at ' + width,
    )
  }
  assert.deepEqual(errors, [])
  console.log('Offline import, validation, repair, undo, exports, responsive layout passed.')
} finally {
  await b.close()
}
