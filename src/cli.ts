import { statSync, readFileSync, realpathSync } from 'node:fs'
import { basename } from 'node:path'
import { decode, report, byteLimit, fileCount } from './check.ts'
const usage =
  'Usage: node dist/alignmint.mjs BASE.json TARGET.json [TARGET.json ...] [--json] [--check] [--ignore=/exact/pointer]'
function load(path: string) {
  try {
    const st = statSync(path)
    if (!st.isFile() || st.size > byteLimit) throw Error('Expected a regular file of at most 1 MiB')
    return { name: basename(path), data: decode(readFileSync(path)) }
  } catch (e) {
    throw Error(JSON.stringify(path) + ': ' + (e as Error).message)
  }
}
function run(args: string[]) {
  if (args.length === 1 && args[0] === '--help') {
    console.log(usage)
    return
  }
  const flags = new Set<string>(),
    files: string[] = [],
    ignored: string[] = []
  let positional = false
  for (const arg of args) {
    if (!positional && arg === '--') {
      positional = true
      continue
    }
    if (positional || !arg.startsWith('-')) files.push(arg)
    else if (arg.startsWith('--ignore=')) ignored.push(arg.slice('--ignore='.length))
    else if (!['--json', '--check'].includes(arg) || flags.has(arg))
      throw Error('Invalid or repeated flag: ' + JSON.stringify(arg))
    else flags.add(arg)
  }
  if (files.length < 2 || files.length > 1 + fileCount) throw Error(usage)
  const input = files.map(load)
  if (new Set(files.map((f) => realpathSync(f))).size !== files.length)
    throw Error('Input files must be distinct')
  if (new Set(input.map((t) => t.name)).size !== files.length)
    input.forEach((t, i) => {
      t.name = '[' + (i + 1) + '] ' + t.name
    })
  const result = report(input[0], input.slice(1), ignored)
  if (flags.has('--json')) console.log(JSON.stringify(result, null, 2))
  else {
    console.log(
      JSON.stringify(result.base) +
        ' → ' +
        result.results.length +
        ' targets, ' +
        result.total +
        ' issues',
    )
    if (ignored.length) console.log('Ignored pointers: ' + JSON.stringify(result.ignored))
    for (const { name, issues } of result.results) {
      console.log('  ' + JSON.stringify(name) + ' (' + issues.length + ')')
      for (const issue of issues)
        console.log(
          '    ' +
            issue.kind +
            ' ' +
            JSON.stringify(issue.path) +
            (issue.kind === 'tokens'
              ? ' missing=' + JSON.stringify(issue.missing) + ' extra=' + JSON.stringify(issue.extra)
              : ''),
        )
    }
  }
  if (flags.has('--check') && result.total) process.exitCode = 2
}
try {
  run(process.argv.slice(2))
} catch (e) {
  console.error('AlignMint: ' + (e as Error).message)
  process.exitCode = 1
}
