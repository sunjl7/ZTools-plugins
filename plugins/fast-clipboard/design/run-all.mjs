/**
 * 测试总入口：顺序跑 design/check-*.mts，逐套件汇总结果。
 *   node design/run-all.mjs
 * 任一失败 → 退出码 1，并在末尾列出失败套件（替代原来超长的单行 npm test 串联）。
 */
import { readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const suites = readdirSync(join(root, 'design'))
  .filter((f) => /^check-.*\.mts$/.test(f))
  .sort()

const failed = []
for (const file of suites) {
  process.stdout.write(`\n===== ${file} =====\n`)
  const res = spawnSync(
    process.execPath,
    ['--experimental-strip-types', '--import', './design/ts-register.mjs', join('design', file)],
    { cwd: root, stdio: 'inherit' }
  )
  if (res.status !== 0) failed.push(file)
}

console.log('\n================ 测试汇总 ================')
console.log(`套件：${suites.length} 个，通过 ${suites.length - failed.length}，失败 ${failed.length}`)
if (failed.length > 0) {
  for (const f of failed) console.log(`  FAIL ${f}`)
  process.exitCode = 1
}
