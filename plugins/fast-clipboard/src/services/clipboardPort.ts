/**
 * 剪贴板写入 / 粘贴网关。
 *
 * 全项目**只有这里**直接碰宿主剪贴板 API、preload 富文本通道与模拟按键：
 *   - 宿主原生写入（text / image / file / 按 id 写回）→ clipboard.writeContent / write
 *   - 富文本写入（文字 + 图片混合）→ preload services.writeRichClipboard
 *   - 粘贴时序：隐藏窗口 → 等窗口真正隐藏/失焦 → 模拟 Ctrl/⌘+V
 *   - 粘贴失败：把窗口找回来并提示手动粘贴（不再"写进去了但没粘出来"地沉默）
 *
 * window / document / 延时函数都通过 env 注入（默认在调用时读取全局），方便 stub 单测。
 */

export interface ClipboardEnv {
  ztools?: {
    clipboard?: {
      writeContent?: (
        data: { type: string; content: string | string[] },
        paste?: boolean
      ) => Promise<{ success?: boolean } | null | undefined> | { success?: boolean } | null | undefined
      write?: (
        id: string,
        paste?: boolean
      ) => Promise<{ success?: boolean } | null | undefined> | { success?: boolean } | null | undefined
    }
    hideMainWindow?: () => unknown
    showMainWindow?: () => unknown
    simulateKeyboardTap?: (key: string, ...mods: string[]) => unknown
  }
  services?: { writeRichClipboard?: (p: { html: string; text: string }) => boolean }
  doc?: { hidden?: boolean; visibilityState?: string; hasFocus?: () => boolean } | null
  platform?: string
  sleep?: (ms: number) => Promise<void>
  notify?: (msg: string) => void
}

export interface RichWriteResult {
  /** 是否已写入系统剪贴板 */
  written: boolean
  /** 是否成功模拟了 Ctrl/⌘+V（written 为 false 时恒为 false） */
  pasted: boolean
}

/** 轮询窗口隐藏的步长与次数上限（合计 ≤ 240ms，替代原先写死的 150ms 固定延时） */
export const PASTE_POLL_STEP_MS = 48
export const PASTE_POLL_TRIES = 5

function readEnv(overrides: Partial<ClipboardEnv> = {}): ClipboardEnv {
  const w = (typeof window !== 'undefined' ? window : {}) as unknown as Record<string, unknown>
  const base: ClipboardEnv = {
    ztools: w.ztools as ClipboardEnv['ztools'],
    services: w.services as ClipboardEnv['services'],
    doc: typeof document !== 'undefined' ? (document as unknown as ClipboardEnv['doc']) : null,
    platform: typeof navigator !== 'undefined' ? navigator.platform : '',
    sleep: (ms: number) => new Promise((r) => setTimeout(r, ms))
  }
  return { ...base, ...overrides }
}

/** 富文本通道是否可用（preload 的 writeRichClipboard 存在即可） */
export function hasRichChannel(env: Partial<ClipboardEnv> = {}): boolean {
  return typeof readEnv(env).services?.writeRichClipboard === 'function'
}

/** 宿主原生写入：text / image / file */
export async function writeNative(
  type: 'text' | 'image' | 'file',
  content: string | string[],
  paste = true,
  env: Partial<ClipboardEnv> = {}
): Promise<boolean> {
  const fn = readEnv(env).ztools?.clipboard?.writeContent
  if (typeof fn !== 'function') return false
  // 脱掉 Vue 响应式 Proxy / 只保留可结构化克隆的原始值：
  // 宿主经 contextBridge + ipcRenderer.invoke 走结构化克隆，Proxy 数组会抛
  // DataCloneError "An object could not be cloned."（文件记录的 r.files 就是这种情况）
  const plain: string | string[] = Array.isArray(content)
    ? content.map((x) => String(x))
    : String(content)
  const res = await fn({ type, content: plain }, paste)
  return (res as { success?: boolean } | null | undefined)?.success !== false
}

export function writeText(
  content: string,
  paste = true,
  env: Partial<ClipboardEnv> = {}
): Promise<boolean> {
  return writeNative('text', content, paste, env)
}

export function writeImage(
  content: string,
  paste = true,
  env: Partial<ClipboardEnv> = {}
): Promise<boolean> {
  return writeNative('image', content, paste, env)
}

export function writeFile(
  files: string[],
  paste = true,
  env: Partial<ClipboardEnv> = {}
): Promise<boolean> {
  return writeNative('file', files, paste, env)
}

/**
 * 按宿主记录 id 写回。
 * 宿主实现里**写失败也会粘贴**，调用方必须先按内容写、仅在拿不到内容时兜底（见 useStore.copyRecord）。
 */
export async function writeById(
  id: string,
  paste = true,
  env: Partial<ClipboardEnv> = {}
): Promise<boolean> {
  const fn = readEnv(env).ztools?.clipboard?.write
  if (typeof fn !== 'function') return false
  const res = await fn(id, paste)
  return (res as { success?: boolean } | null | undefined)?.success !== false
}

function isWindowHidden(doc: ClipboardEnv['doc']): boolean {
  // 没有 document（纯 Node 单测）：无需等待
  if (!doc) return true
  if (doc.hidden === true) return true
  if (doc.visibilityState === 'hidden') return true
  // 拿不到可见性状态时退回焦点判断：失去焦点说明前一个应用已经拿回焦点
  if (typeof doc.hasFocus === 'function') {
    try {
      return doc.hasFocus() === false
    } catch {
      return false
    }
  }
  return false
}

/**
 * 等插件窗口真正隐藏 / 失去焦点后再粘贴。
 * 最多轮询 PASTE_POLL_TRIES 次（每次 PASTE_POLL_STEP_MS），窗口已经隐藏则立即返回。
 */
export async function waitWindowHidden(env: Partial<ClipboardEnv> = {}): Promise<void> {
  const e = readEnv(env)
  if (!e.doc) return
  if (isWindowHidden(e.doc)) return
  for (let i = 0; i < PASTE_POLL_TRIES; i++) {
    await e.sleep!(PASTE_POLL_STEP_MS)
    if (isWindowHidden(e.doc)) return
  }
}

/**
 * 隐藏插件窗口 → 等焦点回到前一个应用 → 模拟 Ctrl/⌘+V。
 * @returns 是否发出并成功执行了模拟按键（拿不到 API / 调用抛错 / 返回 false 都算失败）
 */
export async function pasteOut(env: Partial<ClipboardEnv> = {}): Promise<boolean> {
  const e = readEnv(env)
  const zt = e.ztools
  if (!zt) return false
  try {
    if (typeof zt.hideMainWindow === 'function') await zt.hideMainWindow()
  } catch {
    /* 隐藏失败不阻止后续尝试：至少还能把粘贴发出去 */
  }
  await waitWindowHidden(e)
  if (typeof zt.simulateKeyboardTap !== 'function') return false
  const isMac = /mac/i.test(e.platform || '')
  try {
    const res = zt.simulateKeyboardTap('v', isMac ? 'meta' : 'ctrl')
    return res !== false
  } catch {
    return false
  }
}

/**
 * 写富文本剪贴板（HTML + 纯文本降级）并按需粘贴。
 *
 * - 通道不存在或写入失败：{ written: false, pasted: false }（不动剪贴板、不隐藏窗口）；
 * - 写入成功但粘贴失败：若宿主提供 showMainWindow，则把窗口找回并提示手动 Ctrl+V，
 *   返回 { written: true, pasted: false }，调用方据此**不要退出插件**（否则刚找回的窗口又被关掉）。
 */
export async function writeRich(
  html: string,
  text: string,
  env: Partial<ClipboardEnv> = {}
): Promise<RichWriteResult> {
  const e = readEnv(env)
  let written = false
  try {
    const svc = e.services
    if (svc?.writeRichClipboard && typeof html === 'string' && html) {
      written = svc.writeRichClipboard({ html, text }) === true
    }
  } catch {
    written = false
  }
  if (!written) return { written: false, pasted: false }

  const pasted = await pasteOut(e)
  if (!pasted) {
    let shown = false
    try {
      if (typeof e.ztools?.showMainWindow === 'function') {
        await e.ztools.showMainWindow()
        shown = true
      }
    } catch {
      shown = false
    }
    if (shown) e.notify?.('已写入剪贴板，请到目标窗口按 Ctrl+V')
  }
  return { written: true, pasted }
}
