import { api, favoritesStore, toImgSrc } from '../api'
import type { Category, ClipboardRecord, FavoriteSnapshot, ItemKind } from '../types'
import { webUrlOf } from '../utils/format'
import {
  records,
  activeCat,
  query,
  selectedIndex,
  loading,
  hydrating,
  remoteSearching,
  hasMore,
  counts,
  filtered,
  listKey,
  subInputReady,
  searchFocusTick,
  imgScale,
  imgScaleLabel,
  totalCount,
  loadFirst,
  loadMore,
  setQuery,
  setCat,
  cycleImgScale,
  recount
} from './useData'
import {
  POLL_INTERVAL_MS,
  IDLE_POLL_INTERVAL_MS,
  syncLatest,
  watchFrames,
  idleWatching,
  stopWatching,
  onShown,
  watchWindowShow,
  dbg
} from './useDataSync'
import { focusSearch, cancelFocus } from './useFocus'
import { favorites, favKey, toggleStar, loadFavorites } from './useFavorites'
import { askConfirm, settleConfirm, confirmRequest, type ConfirmAsk } from './useConfirm'
import { deleteRecord, removeRecords, clearAll } from './useRecordOps'
import { cleaning, cleanProgress, scanStale, cleanStale } from './useStale'
import {
  selectedIds,
  selectionActive,
  selectedCount,
  selectedRecords,
  isSelected,
  allVisibleSelected,
  selectionBytes,
  selectionOverLimit,
  toggleSelect,
  selectRangeTo,
  selectAllVisible,
  clearSelection,
  extendSelection,
  moveSelection
} from './useSelection'
import { copyRecord, onRowClick, copySelected } from './useCopy'

/**
 * 插件 store 装配层（WP5 拆分后）。
 *
 * 各领域拆在独立 composable 中（模块级单例，useStore() 只做聚合，返回键集合保持不变）：
 *   - useData        记录状态、过滤计数、加载/翻页、搜索词、分类切换
 *   - useDataSync    实时同步、轮询、窗口唤醒、构建戳自检、诊断日志
 *   - useFocus       搜索框聚焦与重试
 *   - useFavorites   收藏状态与切换
 *   - useRecordOps   记录删除/批量移除/清空
 *   - useStale       失效记录扫描与清理
 *   - useConfirm     插件内确认弹窗状态机
 *   - useSelection   多选状态、区间/全选、选区收拢
 *   - useCopy        单条/批量/富文本复制与整行点击分流
 * 这里只保留跨模块的胶水动作（打开/定位、清空确认、批量删除、初始化）。
 */

export { POLL_INTERVAL_MS, IDLE_POLL_INTERVAL_MS }
export { SCAN_LIMIT, SCAN_BATCH } from './useStale'
export type { ConfirmChoice, ConfirmRequest, ConfirmAsk } from './useConfirm'

/* ------------------------------------------------------------------ */
/* 跨模块的动作                                                        */
/* ------------------------------------------------------------------ */

/**
 * 在文件管理器中定位文件。
 * 成功后退出插件窗口，否则资源管理器会开在插件窗口后面，用户以为没反应。
 */
async function revealFile(path: string): Promise<void> {
  if (!path) return
  try {
    const ok = await api.reveal(path)
    if (!ok) {
      api.toast('无法定位到该路径：' + path)
      return
    }
    api.outPlugin()
  } catch (e) {
    api.toast('定位失败：' + (e instanceof Error ? e.message : String(e)))
  }
}

/**
 * 用系统默认浏览器打开一条链接记录。
 *
 * 与"定位文件"同理，打开成功后必须退出插件：浏览器窗口会开在插件窗口
 * **后面**（插件窗口是置顶的），不退出的话用户以为点了没反应。
 * 内容不可信，所以先经 webUrlOf 过滤协议（只放行 http/https）。
 */
async function openLink(r: ClipboardRecord): Promise<void> {
  const url = webUrlOf(r.content)
  if (!url) {
    api.toast('这条内容不是一个可打开的网址')
    return
  }
  try {
    const ok = api.openExternal(url)
    if (!ok) {
      api.toast('未能打开浏览器：' + url)
      return
    }
    api.outPlugin()
  } catch (e) {
    api.toast('打开失败：' + (e instanceof Error ? e.message : String(e)))
  }
}

/**
 * 「清空历史」按钮走的入口：先在插件内问一句，再调 clearAll。
 * 同样是插件内弹窗（不用 window.confirm）。
 */
async function requestClearAll(ask: ConfirmAsk = askConfirm): Promise<void> {
  const n = Math.max(records.value.length, totalCount.value)
  if (n === 0) {
    api.toast('已经没有历史了')
    return
  }
  const choice = await ask({
    title: `清空全部 ${n} 条历史？`,
    lines: ['收藏的内容会保留', '清空后无法恢复'],
    okText: '清空',
    danger: true
  })
  if (choice !== 'ok') return
  await clearAll()
}

/**
 * 删除全部勾选的记录（多选模式下 Delete 的动作）。
 *
 * 单条：沿用 deleteRecord（收藏分类只删本地快照）；
 * 多条：先在插件内确认（破坏性操作），再一次性移除；
 * 收藏分类下的批量删除只改本地收藏、不通知宿主（与 deleteRecord 同一条约定）。
 */
async function deleteSelected(ask: ConfirmAsk = askConfirm): Promise<void> {
  const list = selectedRecords.value
  if (list.length === 0) return
  if (list.length === 1) {
    await deleteRecord(list[0])
    clearSelection()
    return
  }
  const choice = await ask({
    title: `删除选中的 ${list.length} 条记录？`,
    lines: ['删除后无法恢复'],
    okText: `删除 ${list.length} 条`,
    danger: true
  })
  if (choice !== 'ok') return
  if (activeCat.value === 'star') {
    const ids = new Set(list.map((f) => f.id))
    favorites.value = favorites.value.filter((f) => !ids.has(f.id))
    favoritesStore.save(favorites.value)
    recount()
  } else {
    removeRecords(list)
  }
  clearSelection()
}

/* ------------------------------------------------------------------ */
/* 初始化                                                              */
/* ------------------------------------------------------------------ */

declare const __BUILD_STAMP__: string

let inited = false

function init(): void {
  if (inited) return
  inited = true

  dbg(`init: 页面加载 stamp=${typeof __BUILD_STAMP__ === 'string' ? __BUILD_STAMP__ : '(dev)'} href=${typeof location !== 'undefined' ? location.href : ''}`)

  loadFavorites()

  // 注册宿主子输入框。失败（宿主版本差异 / 非插件环境）时页面会显示自带搜索框兜底
  subInputReady.value = api.setSubInput(setQuery, '搜索剪贴板历史')

  /**
   * 宿主说"插件进来了"。**不能只信这个** —— 同指令重入时宿主会直接跳过它
   * （见 onShown 的注释），所以这里和 visibilitychange / focus 一并接。
   */
  api.onPluginEnter(() => {
    dbg('onPluginEnter（宿主）')
    onShown('enter')
  })
  // 渲染进程侧的"窗口又出现了"：这一路不依赖宿主的生命周期事件
  watchWindowShow()
  // 最快的一路：动画帧停摆后恢复（窗口刚出现的那一帧就能察觉）
  watchFrames()
  // 退出插件：取消尚未执行的重试，轮询继续保持（别彻底停，见 idleWatching）
  api.onPluginOut(() => {
    dbg('onPluginOut（宿主）→ idleWatching')
    cancelFocus()
    idleWatching()
  })

  /**
   * 宿主推送（`clipboard.onChange` → 主进程 `sendPluginMessage('clipboard-change')`）。
   * 它只发给 `pluginManager.pluginView`（当前那个视图），实际并不总能收到 ——
   * 表现就是"插件开着，新复制的内容不出现，退出再进就好了"。
   * 所以这里只当它是**加速器**：收到就立刻同步一次，收不到另有下面的轮询兜底。
   */
  api.onChange(() => {
    dbg('onChange（宿主推送）→ sync')
    void syncLatest()
  })

  void loadFirst()
}

export function useStore() {
  return {
    records, favorites, activeCat, query, selectedIndex,
    loading, hydrating, remoteSearching, hasMore, counts, filtered, listKey,
    subInputReady, searchFocusTick, focusSearch,
    imgScale, imgScaleLabel, cycleImgScale,
    cleaning, cleanProgress,
    init, loadFirst, loadMore, setQuery, setCat,
    copyRecord, deleteRecord, toggleStar, clearAll, requestClearAll, moveSelection,
    selectedIds, selectionActive, selectedCount, selectedRecords, isSelected,
    allVisibleSelected, selectionBytes, selectionOverLimit,
    toggleSelect, selectRangeTo, selectAllVisible, clearSelection, extendSelection,
    onRowClick, copySelected, deleteSelected,
    revealFile, openLink, favKey,
    scanStale, cleanStale,
    confirmRequest, askConfirm, settleConfirm,
    syncLatest, stopWatching
  }
}

export type Store = ReturnType<typeof useStore>

/** 供 ClipboardItem 使用的图片 src 转换（避免组件直接依赖 api 内部） */
export { toImgSrc }
export type { Category, ItemKind, FavoriteSnapshot }
