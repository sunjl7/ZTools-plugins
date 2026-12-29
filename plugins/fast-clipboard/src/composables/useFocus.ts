import { api } from '../api'
import { query, searchFocusTick, subInputReady } from './useData'

/**
 * 搜索框聚焦（WP5 从 useStore 拆出）。
 *
 * 为什么必须在 onPluginEnter 里抢焦点：宿主 process 模式的顺序是
 *   setExpendHeight → pluginView.webContents.focus() → 派发 PluginEnter
 * 也就是说宿主**先**把焦点给了插件页面，**后**才通知"插件已进入"。
 * 页面挂载时那次 setSubInput(isFocus=true) 必然被随后的 view.focus() 抢走，
 * 所以挂载时聚焦没用，必须在进入事件里补；窗口显示、渲染层 ack 也会再抢一次，
 * 因此要按 FOCUS_RETRIES 重试。退出插件时取消尚未执行的重试，避免空抢焦点。
 */
const FOCUS_RETRIES = [0, 120, 320]

let focusTimers: Array<ReturnType<typeof setTimeout>> = []

function cancelFocus(): void {
  for (const t of focusTimers) clearTimeout(t)
  focusTimers = []
}

/** 焦点交给页面内搜索框（宿主子输入框用不了时的兜底） */
function focusOwnInput(): void {
  subInputReady.value = false
  searchFocusTick.value++
}

/** 打开插件时调用：把焦点抢到搜索框上 */
function focusSearch(): void {
  if (!subInputReady.value) {
    searchFocusTick.value++
    return
  }
  cancelFocus()
  for (const delay of FOCUS_RETRIES) {
    focusTimers.push(
      setTimeout(() => {
        // 已有关键词：聚焦并全选，否则新输入会被拼到旧词后面（如 "vue" + "re" → "vuerre"）
        const ok = query.value.trim() ? api.selectSubInput() : api.focusSubInput()
        // 宿主注册了子输入框却不肯给焦点：退回页面内搜索框，别让用户没处打字
        if (!ok) focusOwnInput()
      }, delay)
    )
  }
}

export { focusSearch, focusOwnInput, cancelFocus }
