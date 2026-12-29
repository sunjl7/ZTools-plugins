import { computed, ref, watch } from 'vue'
import { api } from '../api'
import type { ClipboardRecord } from '../types'
import { estimateCopyBytes, MAX_RICH_BYTES } from '../utils/copyPlan'
import { resolveImageSrc } from '../utils/image'
import { filtered, selectedIndex } from './useData'

/**
 * 多选状态与选择逻辑（WP5 从 useStore 拆出）。
 *
 * 多选状态只记 id（按"记录身份"而不是下标），列表轮询往头部插新记录时
 * 勾选不会漂到别的行上；删除 / 清空 / 切换过滤条件后由文件末尾的 watch 收拢。
 * 批量复制见 useCopy，整行点击的分流（复制 / Ctrl / Shift）见 useCopy.onRowClick。
 */

const selectedIds = ref<Set<string>>(new Set())
/** 区间选择的锚点（Shift 点击 / Shift+↑↓ 的起点） */
let selectAnchorId: string | null = null

/** 是否处于多选模式（有任意一条被勾选） */
const selectionActive = computed(() => selectedIds.value.size > 0)
const selectedCount = computed(() => selectedIds.value.size)

/** 当前勾选的记录（按列表展示顺序，保证拼接顺序稳定可预期） */
const selectedRecords = computed<ClipboardRecord[]>(() =>
  filtered.value.filter((r) => selectedIds.value.has(r.id))
)

/** 当前可见记录是否已全部勾选（操作条「全选 / 取消全选」文案用） */
const allVisibleSelected = computed(() => {
  const list = filtered.value
  return list.length > 0 && list.every((r) => selectedIds.value.has(r.id))
})

/** 选中内容的估算体积与是否超限（操作条据此提前提示，并在超限时禁用复制） */
const selectionEstimate = computed(() =>
  estimateCopyBytes(selectedRecords.value, (r) => resolveImageSrc(r.content))
)
const selectionBytes = computed(() => selectionEstimate.value.bytes)
const selectionOverLimit = computed(
  () => selectionEstimate.value.imageCount > 0 && selectionBytes.value > MAX_RICH_BYTES
)

/** 首次进入多选给一次引导（整个会话只提示一次，避免每次勾选都弹） */
let multiHintShown = false
function noteSelectionEntered(): void {
  if (multiHintShown || selectedIds.value.size === 0) return
  multiHintShown = true
  api.toast('已进入多选：Enter 复制所选，Esc 取消')
}

function isSelected(id: string): boolean {
  return selectedIds.value.has(id)
}

/** 供 useCopy.onRowClick 记录"最近一次操作的记录"作为区间锚点 */
function setSelectAnchor(id: string | null): void {
  selectAnchorId = id
}

function toggleSelect(r: ClipboardRecord, anchor = true): void {
  const next = new Set(selectedIds.value)
  if (next.has(r.id)) next.delete(r.id)
  else next.add(r.id)
  selectedIds.value = next
  if (anchor) selectAnchorId = r.id
  const i = filtered.value.findIndex((x) => x.id === r.id)
  if (i >= 0) selectedIndex.value = i
  noteSelectionEntered()
}

/**
 * 区间选择：把锚点到目标记录之间的所有记录都勾上（已有的勾选保留）。
 * 没有可用锚点（首次 Shift 点击）时把目标自身当作锚点，只勾选它。
 */
function selectRangeTo(r: ClipboardRecord): void {
  const list = filtered.value
  const to = list.findIndex((x) => x.id === r.id)
  if (to < 0) return
  const from = selectAnchorId ? list.findIndex((x) => x.id === selectAnchorId) : -1
  if (from < 0) {
    selectAnchorId = r.id
    toggleSelect(r, false)
    return
  }
  const start = Math.min(from, to)
  const end = Math.max(from, to)
  const next = new Set(selectedIds.value)
  for (let i = start; i <= end; i++) next.add(list[i].id)
  selectedIds.value = next
  selectedIndex.value = to
  noteSelectionEntered()
}

/**
 * 全选可见记录；若当前过滤结果已全部勾选，则再按一次取消全选（切换语义）。
 * 只作用于当前 filtered（搜索 / 分类过滤后的可见项），不会偷偷勾上没显示的记录。
 */
function selectAllVisible(): void {
  const list = filtered.value
  if (list.length === 0) return
  const next = new Set(selectedIds.value)
  const all = list.every((r) => next.has(r.id))
  if (all) {
    for (const r of list) next.delete(r.id)
    selectAnchorId = null
  } else {
    for (const r of list) next.add(r.id)
    selectAnchorId = list[0].id
  }
  selectedIds.value = next
  noteSelectionEntered()
}

function clearSelection(): void {
  if (selectedIds.value.size === 0 && selectAnchorId === null) return
  selectedIds.value = new Set()
  selectAnchorId = null
}

/**
 * Shift+↑↓ 扩展选区：把光标移动一格，并把锚点到新光标之间的记录全部勾上。
 * 普通方向键移动只挪光标不勾选（由 moveSelection 负责，并在那里重置锚点）。
 */
function extendSelection(delta: number): void {
  const list = filtered.value
  const len = list.length
  if (len === 0) return
  const cur = selectedIndex.value
  const nextIdx = Math.min(len - 1, Math.max(0, cur + delta))
  if (nextIdx === cur) return
  if (!selectAnchorId || list.findIndex((x) => x.id === selectAnchorId) < 0) {
    selectAnchorId = list[cur].id
  }
  selectedIndex.value = nextIdx
  const from = list.findIndex((x) => x.id === selectAnchorId)
  const start = Math.min(from, nextIdx)
  const end = Math.max(from, nextIdx)
  const next = new Set(selectedIds.value)
  for (let i = start; i <= end; i++) next.add(list[i].id)
  selectedIds.value = next
  noteSelectionEntered()
}

function moveSelection(delta: number): void {
  const len = filtered.value.length
  if (len === 0) return
  selectedIndex.value = Math.min(len - 1, Math.max(0, selectedIndex.value + delta))
  // 普通移动光标：把区间选择的锚点落到新位置上，之后再按 Shift 从这里起算
  selectAnchorId = filtered.value[selectedIndex.value]?.id ?? null
}

/*
 * 过滤结果变化时收拢选中下标，避免越界空选；
 * 同时把已不在当前列表里的勾选清掉（删除、清空、切换分类/搜索后不会残留"看不见的选中"）。
 */
watch(filtered, (list) => {
  if (selectedIndex.value >= list.length) selectedIndex.value = Math.max(0, list.length - 1)
  if (selectedIds.value.size === 0) {
    if (selectAnchorId && !list.some((r) => r.id === selectAnchorId)) selectAnchorId = null
    return
  }
  const alive = new Set(list.map((r) => r.id))
  let changed = false
  const next = new Set<string>()
  for (const id of selectedIds.value) {
    if (alive.has(id)) next.add(id)
    else changed = true
  }
  if (changed) selectedIds.value = next
  if (selectAnchorId && !alive.has(selectAnchorId)) selectAnchorId = null
})

export {
  selectedIds,
  selectionActive,
  selectedCount,
  selectedRecords,
  allVisibleSelected,
  selectionBytes,
  selectionOverLimit,
  isSelected,
  toggleSelect,
  selectRangeTo,
  selectAllVisible,
  clearSelection,
  extendSelection,
  moveSelection,
  setSelectAnchor
}
