import { reactive, ref } from 'vue'
import { FAVORITE_STORAGE_KEY } from '../constants/index.js'

const failed = result => result === false || result?.ok === false || result?.success === false || !!result?.error

export function useFavorites() {
  const favorites = ref([])
  let saveQueue = Promise.resolve()
  let mutationVersion = 0
  const pending = new Map()
  let confirmed = []

  const loadFavorites = async () => {
    try {
      const data = await window.ztools.db.promises.get(FAVORITE_STORAGE_KEY)
      if (data && Array.isArray(data.favorites)) {
        favorites.value = data.favorites
      }
    } catch {
      console.error('加载收藏列表失败')
    }
  }

  const persist = async (items) => {
    try {
      const snapshot = JSON.parse(JSON.stringify(items))
      const record = await window.ztools.db.promises.get(FAVORITE_STORAGE_KEY)
      if (failed(record)) return false
      const result = await window.ztools.db.promises.put({
        _id: FAVORITE_STORAGE_KEY,
        _rev: record?._rev,
        favorites: snapshot
      })
      return !failed(result) && (result === true || result?.ok === true || result?.success === true)
    } catch {
      // 宿主错误可能包含剪贴板正文或备注。
      console.error('保存收藏列表失败')
      return false
    }
  }

  // 界面即时更新，写库只在最近一次成功的列表上应用本次变更。
  const saveFavorites = (apply = () => {}) => {
    const version = ++mutationVersion
    if (!pending.size) confirmed = favorites.value.slice()
    pending.set(version, apply)
    apply(favorites.value)

    saveQueue = saveQueue.then(async () => {
      const next = confirmed.slice()
      apply(next)
      const saved = await persist(next)
      pending.delete(version)
      if (saved) {
        confirmed = next
      } else {
        // 只撤销失败版本，按原顺序保留后来操作。收藏页持有原数组引用。
        const restored = confirmed.slice()
        for (const later of pending.values()) later(restored)
        favorites.value.splice(0, favorites.value.length, ...restored)
      }
      return saved
    })
    return saveQueue
  }

  const addFavorite = (item, remark) => {
    // 同一历史可以收藏多次，界面、删除和排序都按本次收藏的对象引用定位。
    const favoriteItem = reactive({ ...item, remark, favoriteTime: Date.now() })
    delete favoriteItem.pinned
    return saveFavorites(list => list.unshift(favoriteItem))
  }

  const deleteFavorites = async (items) => {
    const targets = new Set(items)
    if (!favorites.value.some(item => targets.has(item))) return false
    return saveFavorites(list => {
      const remaining = list.filter(item => !targets.has(item))
      list.splice(0, list.length, ...remaining)
    })
  }

  const deleteFavorite = async (index) => {
    const item = favorites.value[index]
    if (!item) return false
    return deleteFavorites([item])
  }

  const moveFavorite = async (fromIndex, toIndex) => {
    const lastIndex = favorites.value.length - 1
    if (
      !Number.isInteger(fromIndex) ||
      !Number.isInteger(toIndex) ||
      fromIndex < 0 ||
      fromIndex > lastIndex ||
      toIndex < 0 ||
      toIndex > lastIndex ||
      fromIndex === toIndex
    ) {
      return false
    }

    const moved = favorites.value[fromIndex]
    const target = favorites.value[toIndex]
    return saveFavorites(list => {
      const from = list.indexOf(moved)
      if (from < 0) return
      list.splice(from, 1)
      const anchor = list.indexOf(target)
      const to = anchor < 0 ? toIndex : anchor + (fromIndex < toIndex ? 1 : 0)
      list.splice(to, 0, moved)
    })
  }

  return {
    favorites,
    loadFavorites,
    saveFavorites,
    addFavorite,
    deleteFavorite,
    deleteFavorites,
    moveFavorite
  }
}
