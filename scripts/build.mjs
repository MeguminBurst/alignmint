import { build } from 'esbuild'
import { readFileSync as read, writeFileSync as write, mkdirSync } from 'node:fs'
mkdirSync('dist', { recursive: true })
const bundle = (
  await build({
    entryPoints: ['src/app.ts'],
    write: false,
    bundle: true,
    minify: true,
    format: 'iife',
    charset: 'utf8',
    target: 'es2022',
  })
).outputFiles[0].text
const page = read('src/index.html', 'utf8')
  .replace('<!--css-->', () => '<style>' + read('src/styles.css', 'utf8') + '</style>')
  .replace('<!--app-->', () => '<script>' + bundle.replace(/<\/script/gi, '<\\/script') + '</script>')
write('dist/AlignMint.html', page)
await build({
  entryPoints: ['src/cli.ts'],
  outfile: 'dist/alignmint.mjs',
  platform: 'node',
  format: 'esm',
  bundle: true,
  charset: 'utf8',
})
