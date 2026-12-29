import { api, favoritesStore } from '../api'
import type { ClipboardRecord } from '../types'
import { forgetFile } from '../utils/fs'
import { localPathsOf } from '../utils/stale'
import {
  records,
  remoteResults,
  totalCount,
  activeCat,
  selectedIndex,
  filtered,
  page,
  hasMore,
  recount,
  restoreSelection,
  scannedCats
} from './useData'
import { favorites } from './useFavorites'

/**
 * 记录增删（WP5 从 useStore 拆出）：单条删除、批量移除、清空历史。
 *
 * 统一约定：**以界面为准（乐观更新）** —— 宿主侧失败不回滚，只在控制台留痕；
 * records 与 remoteResults 两边一起删（只删一边会让搜索结果"复活"）。
 */

/**
 * 删除一条记录。
 *
 * **以界面为准（乐观删除）**：不再因为宿主接口返回失败就弹"删除失败"、
 * 然后什么都不做 —— 用户点的是界面上的记录，点了就该消失。
 *
 * 最典型的失败场景就是"收藏"分类：那里的记录是**本插件自己的快照**，
 * id 是内容 key，宿主历史库里压根没有这条 id，delete 必然失败；
 * 拿它的返回值卡住界面，等于让"删除"按钮在收藏里完全失效。
 * 宿主那边万一真没删掉，下次打开还在，再删一次即可（失败只在控制台留痕）。
 */
async function deleteRecord(r: ClipboardRecord): Promise<void> {
  const idx = filtered.value.findIndex((x) => x.id === r.id)
  if (activeCat.value === 'star') {
    // 收藏快照由本插件持久化，没有宿主记录可删：改本地即可
    favorites.value = favorites.value.filter((f) => f.id !== r.id)
    favoritesStore.save(favorites.value)
    recount()
  } else {
    records.value = records.value.filter((x) => x.id !== r.id)
    // 远端搜索结果里可能存着同一条（source 按 id 去重，只删一边它会"复活"）
    remoteResults.value = remoteResults.value.filter((x) => x.id !== r.id)
    if (totalCount.value > 0) totalCount.value -= 1
    recount()
    // 通知宿主删除，但不拿它的返回值拦界面
    void api.remove(r.id).catch((e: unknown) => {
      console.warn('[y-clipboard] 宿主侧删除未成功（界面已移除）：', e)
    })
  }
  if (idx >= 0 && idx < filtered.value.length) {
    selectedIndex.value = Math.min(idx, filtered.value.length - 1)
  } else if (filtered.value.length > 0) {
    selectedIndex.value = filtered.value.length - 1
  } else {
    selectedIndex.value = 0
  }
}

/**
 * 本地移除若干条宿主记录。
 *
 * 与 deleteRecord 同源的三条约定：
 *   records 与 remoteResults 两边一起删（只删一边搜索结果会让它"复活"）；
 *   总数跟着减（列表变短、计数不动一样像没生效）；
 *   宿主侧 fire-and-forget，失败不回滚 —— 以界面为准。
 */
function removeRecords(list: ClipboardRecord[]): void {
  if (list.length === 0) return
  const ids = new Set(list.map((r) => r.id))
  const anchorId = filtered.value[selectedIndex.value]?.id ?? null

  records.value = records.value.filter((r) => !ids.has(r.id))
  remoteResults.value = remoteResults.value.filter((r) => !ids.has(r.id))
  // 路径存在与否的缓存是这次会话攒的，这些路径已经随记录一起走了
  for (const r of list) {
    for (const p of localPathsOf(r)) forgetFile(p)
  }
  totalCount.value = Math.max(0, totalCount.value - ids.size)
  recount()
  // 列表变短后按下标会指到别人身上，按身份重新落位
  restoreSelection(anchorId)

  for (const r of list) {
    void api.remove(r.id).catch((e: unknown) => {
      console.warn('[y-clipboard] 宿主侧删除未成功（界面已移除）：', e)
    })
  }
}

/**
 * 清空历史。同样是"以界面为准"：宿主 clear 返回 0（老版本不返回 count）
 * 也照样清空列表 —— 弹了清空却什么都没变，比不弹更让人困惑。
 * 提示里的条数用界面上真实存在的条数，不用宿主的返回值。
 */
async function clearAll(): Promise<void> {
  // 条数以宿主总数为准：列表可能只加载了一部分（HYDRATE_SIZE），
  // 拿 records.length 会提示"清空 500 条"而实际清了 2000 条
  const n = Math.max(records.value.length, totalCount.value)
  void api.clear().catch((e: unknown) => {
    console.warn('[y-clipboard] 宿主侧清空未成功（界面已清空）：', e)
  })
  records.value = []
  page.value = 0
  hasMore.value = false
  totalCount.value = 0
  scannedCats.clear()
  recount()
  api.toast(n > 0 ? `已清空 ${n} 条记录` : '已清空')
}

export { deleteRecord, removeRecords, clearAll }
