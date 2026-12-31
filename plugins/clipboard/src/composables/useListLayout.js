import { watch } from 'vue'

// 固定行高的列表以「行号 + 行内比例」为锚点。保留未取整的值，避免往返切换时
// 被浏览器的像素取整、滚动上限或活动项的可见性约束永久改变原位置。
export function useListLayout(listRef, props) {
  let anchor
  let restoredTop = null

  function rowHeight() {
    return listRef.value?.querySelector('.clipboard-item')?.getBoundingClientRect().height
  }

  function lastVisibleId() {
    const list = listRef.value
    if (!list?.scrollTop) return
    const end = Math.ceil((list.scrollTop + list.clientHeight) / rowHeight())
    return props.items[Math.min(end, props.items.length) - 1]?.id
  }

  let historyTop = null
  watch(() => props.items, (items, previous) => {
    restoredTop = null
    anchor = null
    historyTop = null
    const top = listRef.value?.scrollTop
    if (!top || !previous.length || !items.length || props.activeTab === 'favorite') return
    const height = rowHeight()
    if (!height) return

    // 刷新前记录首行在视口内的像素偏移。若它已被删除，尽量让下一条留在原位。
    const first = Math.floor(top / height)
    const positions = new Map(items.map((item, index) => [item.id, index]))
    for (let index = first; index < previous.length; index++) {
      const id = previous[index]?.id
      if (id == null || !positions.has(id)) continue
      historyTop = top + (positions.get(id) - index) * height
      break
    }
  })

  watch(() => props.items, () => {
    if (historyTop === null) return
    listRef.value.scrollTop = historyTop
    restoredTop = listRef.value.scrollTop
  }, { flush: 'post' })

  watch(() => props.split, () => {
    const list = listRef.value
    const height = rowHeight()
    if (!height || !list.clientHeight) {
      anchor = null
      return
    }
    if (restoredTop === list.scrollTop && anchor?.activeIndex === props.activeIndex) return
    const top = props.activeIndex * height - list.scrollTop
    anchor = {
      position: list.scrollTop / height,
      activeIndex: props.activeIndex,
      visible: top < list.clientHeight && top + height > 0,
      fullyVisible: top >= 0 && top + height <= list.clientHeight
    }
  })

  watch(() => props.split, () => {
    const list = listRef.value
    const height = rowHeight()
    if (!height || !anchor) return
    let top = anchor.position * height
    const activeTop = anchor.activeIndex * height
    // 原先只露出一部分时，往返切换应能回到原来的像素位置。
    if (anchor.visible && (anchor.fullyVisible || activeTop >= top + list.clientHeight || activeTop + height <= top)) {
      top = Math.min(activeTop, Math.max(top, activeTop + height - list.clientHeight))
    }
    list.scrollTop = top
    restoredTop = list.scrollTop
  }, { flush: 'post' })

  function isRestoredScroll() {
    if (listRef.value.scrollTop === restoredTop) return true
    restoredTop = null
    return false
  }

  return { isRestoredScroll, lastVisibleId }
}
