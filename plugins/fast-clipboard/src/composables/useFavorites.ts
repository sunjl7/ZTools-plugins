import { computed, ref } from 'vue'
import { favoritesStore, contentId } from '../api'
import type { ClipboardRecord, FavoriteSnapshot } from '../types'

/**
 * 收藏（WP5 从 useStore 拆出）。
 *
 * 收藏是用户主动留下的快照，独立持久化（favoritesStore），不随宿主历史清理；
 * 这里只负责收藏状态与切换，不碰记录列表。
 *
 * 与 useData 的关系：useData 需要 favorites / favIds / favoriteRecords 来过滤和计数，
 * 但 toggleStar 又要触发 recount —— 为避免循环依赖，由 useData 在加载时通过
 * setRecountHook 注册 recount，这里调用钩子即可。
 */

const favorites = ref<FavoriteSnapshot[]>([])

const favIds = computed(() => new Set(favorites.value.map((f) => f.id)))

/** 收藏在记录列表中的 key（同内容同分类视为同一条） */
function favKey(r: ClipboardRecord): string {
  return contentId(r.kind, r.files ? r.files.join('|') : r.content)
}

/** star 分类下的"记录"：直接由收藏快照构造，删除原记录也不丢 */
const favoriteRecords = computed<ClipboardRecord[]>(() =>
  favorites.value.map((f) => ({
    id: f.id,
    kind: f.kind,
    rawType: f.kind,
    content: f.content,
    files: f.files,
    createdAt: f.createdAt,
    raw: null
  }))
)

/** 由 useData 注册：收藏变化后重算侧栏计数 */
let recountHook: () => void = () => {}

export function setRecountHook(fn: () => void): void {
  recountHook = fn
}

/** 从持久化恢复收藏（init 时调用一次） */
function loadFavorites(): void {
  favorites.value = favoritesStore.load()
}

function toggleStar(r: ClipboardRecord): void {
  const key = favKey(r)
  if (favIds.value.has(key)) {
    favorites.value = favorites.value.filter((f) => f.id !== key)
  } else {
    const snap: FavoriteSnapshot = {
      id: key,
      kind: r.kind,
      content: r.content,
      files: r.files,
      createdAt: r.createdAt || Date.now()
    }
    favorites.value = [snap, ...favorites.value].slice(0, 200)
  }
  favoritesStore.save(favorites.value)
  recountHook()
}

export { favorites, favIds, favoriteRecords, favKey, toggleStar, loadFavorites }
