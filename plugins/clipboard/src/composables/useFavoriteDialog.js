import { ref } from 'vue'

const createDialog = (item = null) => ({
  show: !!item,
  item,
  remark: '',
  saving: false,
  saveFailed: false
})

export function useFavoriteDialog() {
  const favoriteDialog = ref(createDialog())

  const openFavoriteDialog = (item) => {
    favoriteDialog.value = createDialog(item)
  }

  const confirmFavorite = async (addFn, remark = favoriteDialog.value.remark) => {
    const dialog = favoriteDialog.value
    if (!dialog.item || dialog.saving) return false
    dialog.remark = remark
    dialog.saving = true
    dialog.saveFailed = false
    let saved
    try {
      saved = await addFn(dialog.item, remark.trim()) === true
    } catch {
      saved = false
    }
    // 旧请求只能更新发起它的弹窗。
    dialog.saving = false
    dialog.saveFailed = !saved
    if (saved && favoriteDialog.value === dialog) favoriteDialog.value = createDialog()
    return saved
  }

  const cancelFavoriteDialog = () => {
    if (!favoriteDialog.value.saving) favoriteDialog.value = createDialog()
  }

  return {
    favoriteDialog,
    openFavoriteDialog,
    confirmFavorite,
    cancelFavoriteDialog
  }
}
