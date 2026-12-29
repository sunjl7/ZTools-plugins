import { ref } from 'vue'

/**
 * 插件内确认弹窗（WP5 从 useStore 拆出）。
 *
 * 确认一律在插件窗口内问，**不用 window.confirm**：
 * 在 Electron 里 `confirm` 弹的是系统级原生窗口，会跳到插件窗口外面、样式与
 * 主题无关、还挡住整个屏幕 —— 在一个 500px 的面板里这么做很突兀。
 * 这里改成状态机：谁想问都往这里登记，App 负责画，结果回到 Promise。
 */

/** 弹窗结果：ok = 主操作；alt = 次操作（更保守的那一档）；cancel = 取消 */
export type ConfirmChoice = 'ok' | 'alt' | 'cancel'

export interface ConfirmRequest {
  /** 主问句 */
  title: string
  /** 补充说明，逐行展示 */
  lines: string[]
  /** 主按钮文案 */
  okText: string
  /** 次按钮文案；没有就不显示这一档 */
  altText?: string
  /** 主操作是破坏性的 → 红色 */
  danger?: boolean
}

export type ConfirmAsk = (req: ConfirmRequest) => ConfirmChoice | Promise<ConfirmChoice>

const confirmRequest = ref<ConfirmRequest | null>(null)
let confirmResolve: ((c: ConfirmChoice) => void) | null = null

/** 问一句，等用户点按钮。没人接手（自动化测试）会一直挂着，所以必须注入 ask */
function askConfirm(req: ConfirmRequest): Promise<ConfirmChoice> {
  // 只保留一个弹窗：上一个没回答就又来一个，旧的直接按取消处理，
  // 否则它的 Promise 永远悬着、await 的那条链路再也不会往下走
  if (confirmResolve) {
    const prev = confirmResolve
    confirmResolve = null
    prev('cancel')
  }
  confirmRequest.value = req
  return new Promise<ConfirmChoice>((resolve) => {
    confirmResolve = resolve
  })
}

/** 弹窗/键盘把结果送回来 */
function settleConfirm(choice: ConfirmChoice): void {
  confirmRequest.value = null
  const resolve = confirmResolve
  confirmResolve = null
  if (resolve) resolve(choice)
}

export { confirmRequest, askConfirm, settleConfirm }
