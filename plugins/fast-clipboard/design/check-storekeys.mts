/**
 * store 拆分后的装配契约（WP5 验收 + WP7）：
 *   - useStore() 返回的键集合与拆分前基线完全一致（组件零改动）；
 *   - 多次 useStore() 拿到的是同一份模块级单例状态；
 *   - useStore.ts 只是装配层（≤400 行），各领域拆在独立 composable 中。
 */

import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

let pass = 0
let fail = 0

function check(name: string, actual: unknown, expected: unknown): void {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  const ok = a === e
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  期望=${e} 实际=${a}`}`)
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const { useStore } = await import('../src/composables/useStore.ts')

/** 拆分前 useStore() 的返回键基线（57 个） */
const BASELINE_KEYS = [
  'activeCat', 'allVisibleSelected', 'askConfirm', 'cleanProgress', 'cleanStale', 'cleaning',
  'clearAll', 'clearSelection', 'confirmRequest', 'copyRecord', 'copySelected', 'counts',
  'cycleImgScale', 'deleteRecord', 'deleteSelected', 'extendSelection', 'favKey', 'favorites',
  'filtered', 'focusSearch', 'hasMore', 'hydrating', 'imgScale', 'imgScaleLabel', 'init',
  'isSelected', 'listKey', 'loadFirst', 'loadMore', 'loading', 'moveSelection', 'onRowClick',
  'openLink', 'query', 'records', 'remoteSearching', 'requestClearAll', 'revealFile',
  'scanStale', 'searchFocusTick', 'selectAllVisible', 'selectRangeTo', 'selectedCount',
  'selectedIds', 'selectedIndex', 'selectedRecords', 'selectionActive', 'selectionBytes',
  'selectionOverLimit', 'setCat', 'setQuery', 'settleConfirm', 'stopWatching', 'subInputReady',
  'syncLatest', 'toggleSelect', 'toggleStar'
].sort()

const keys = Object.keys(useStore()).sort()
check('useStore() 返回键数量不变（57 个）', keys.length, BASELINE_KEYS.length)
check('useStore() 返回键集合与拆分前基线完全一致', keys, BASELINE_KEYS)
check('没有多余/缺失的键', keys.filter((k) => !BASELINE_KEYS.includes(k)), [])

console.log('\n--- 模块级单例：多次 useStore() 共享同一份状态 ---')
{
  const a = useStore()
  const b = useStore()
  a.activeCat.value = 'star'
  check('分类状态跨调用共享', b.activeCat.value, 'star')
  a.activeCat.value = 'all'
  a.selectedIds.value = new Set(['x'])
  check('多选状态跨调用共享', [...b.selectedIds.value], ['x'])
  a.selectedIds.value = new Set()
  check('filtered/counts 也是同一引用', a.filtered === b.filtered && a.counts === b.counts, true)
}

console.log('\n--- 拆分后的文件规模与职责 ---')
{
  const dir = join(root, 'src', 'composables')
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts'))
  const lines = (f: string): number => readFileSync(join(dir, f), 'utf8').split('\n').length
  check('useStore.ts 已收成装配层（≤400 行）', lines('useStore.ts') <= 400, true)
  for (const f of ['useData.ts', 'useDataSync.ts', 'useSelection.ts', 'useCopy.ts', 'useFavorites.ts', 'useConfirm.ts', 'useRecordOps.ts', 'useStale.ts', 'useFocus.ts']) {
    check(`${f} 已拆出且 ≤450 行`, files.includes(f) && lines(f) <= 450, true)
  }
  const store = readFileSync(join(dir, 'useStore.ts'), 'utf8')
  check('装配层只做聚合：不直接实现 loadFirst / syncLatest / copyRecord', [
    /async function loadFirst/.test(store),
    /async function syncLatest/.test(store),
    /async function copyRecord/.test(store)
  ], [false, false, false])
  check('关键导出仍从 useStore 可达（旧 import 不破）', [
    /export \{ POLL_INTERVAL_MS, IDLE_POLL_INTERVAL_MS \}/.test(store),
    /export \{ SCAN_LIMIT, SCAN_BATCH \} from/.test(store),
    /export type \{ ConfirmChoice, ConfirmRequest, ConfirmAsk \} from/.test(store),
    /export \{ toImgSrc \}/.test(store)
  ], [true, true, true, true])
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败\n`)
if (fail > 0) process.exitCode = 1
