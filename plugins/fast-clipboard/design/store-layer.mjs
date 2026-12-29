/**
 * 读取整个 store 层（src/composables/*.ts）拼接后的源码。
 *
 * WP5 把原来的单文件 useStore 拆成 useData / useDataSync / useSelection / useCopy /
 * useFavorites / useConfirm / useRecordOps / useStale / useFocus / useStore(装配)。
 * 契约测试关心的是"这段保护逻辑是否还存在"，不应绑死在某个文件名上 ——
 * 统一读整层源码，断言表达式保持原样（顺序敏感的断言比较的两个片段都在同一文件内）。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export function storeLayerSource(root) {
  const dir = join(root, 'src', 'composables')
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.ts'))
    .sort()
  return files.map((f) => readFileSync(join(dir, f), 'utf8')).join('\n')
}
