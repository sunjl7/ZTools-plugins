import { api } from '../api'
import type { ClipboardRecord } from '../types'
import { buildCopyPlan, formatByteSize, MAX_RICH_BYTES } from '../utils/copyPlan'
import { resolveImageSrc } from '../utils/image'
import { filtered, selectedIndex } from './useData'
import {
  selectedIds,
  selectedRecords,
  clearSelection,
  toggleSelect,
  selectRangeTo,
  setSelectAnchor
} from './useSelection'

/**
 * 复制动作（WP5 从 useStore 拆出）：单条复制、整行点击统一入口、多选批量复制。
 *
 * 载荷计划在 utils/copyPlan，写入/粘贴在 services/clipboardPort（经 api 门面）；
 * 这里只保留业务规则：按内容写优先、id 兜底不撞墙、批量拼接/超限/成败处理。
 */

/**
 * 已经按 id 写回过的宿主记录。
 *
 * 宿主 `writeToClipboard` 写回时会先把原纪录从库里删掉（删了才会让你再看到
 * "最新"的一份），所以**同一个 id 第二次写必然失败**；而 `clipboard:write`
 * 失败了照样 `simulatePaste()` —— 粘出来的就是剪贴板上一条内容。
 * 记住这些 id，第二次不再去撞墙（见 copyRecord）。
 */
const spentIds = new Set<string>()

/**
 * 复制一条记录到系统剪贴板。
 *
 * **按内容写优先**，这是被宿主的实现方式逼出来的：
 *   - `write-content`：写成功才粘贴 → 失败时什么都不会粘，安全；
 *   - `write(id)`：**写失败也粘贴** → 失败时把剪贴板上一条内容粘出去了，
 *     就是用户遇到的"我要的是 A，粘出来是 B"。
 * 而宿主记录并不总是还在库里（写回会删原纪录、过期清理会删旧记录、
 * 图片空间回收会删原图），所以能不依赖 id 就不依赖。
 */
async function copyRecord(r: ClipboardRecord, exit = true): Promise<void> {
  let ok = false
  let why = ''
  // 载荷计划统一在 utils/copyPlan：单条只取"按内容写"的载荷，拿不到再由下面按 id 兜底
  const payload = buildCopyPlan([r], () => null).single
  // 两次尝试各自 try/catch：内容写抛异常（如 IPC 克隆失败）不能跳过按 id 兜底
  if (payload) {
    try {
      ok = await api.writeContent(payload.type, payload.content)
    } catch (e) {
      why = e instanceof Error ? e.message : String(e)
    }
  }

  // 拿不到内容（只能按 id 写）或内容写失败时，退回按 id 写一次。
  // 已经写回过的 id 宿主早删了，不去撞墙 —— 撞墙就是一次必粘的错误粘贴。
  if (!ok && !spentIds.has(r.id)) {
    try {
      ok = await api.write(r.id)
      if (ok) spentIds.add(r.id)
    } catch (e) {
      why = e instanceof Error ? e.message : String(e)
    }
  }

  if (!ok) {
    // 如实告知，并且**不要退出**：这时候退出，用户顺手 Ctrl+V 粘出来的
    // 会是剪贴板里旧的内容，比留在原地更糟。
    api.toast(why ? '复制失败：' + why : '这条记录已经失效，无法写入剪贴板')
    return
  }
  if (exit) api.outPlugin()
}

/**
 * 整行点击的统一入口：
 *   Ctrl/⌘ + 点击 → 切换该条勾选（不复制）
 *   Shift + 点击  → 锚点到该条的区间勾选（不复制）
 *   已在多选模式  → 普通点击等同切换勾选（不复制，避免误触退出插件）
 *   普通模式      → 保持原有行为：复制该条并退出
 */
function onRowClick(r: ClipboardRecord, e?: MouseEvent): void {
  const i = filtered.value.findIndex((x) => x.id === r.id)
  if (i >= 0) selectedIndex.value = i
  if (e && (e.ctrlKey || e.metaKey)) {
    toggleSelect(r)
    return
  }
  if (e && e.shiftKey) {
    selectRangeTo(r)
    return
  }
  if (selectedIds.value.size > 0) {
    toggleSelect(r)
    return
  }
  setSelectAnchor(r.id)
  void copyRecord(r)
}

/**
 * 复制当前勾选的所有记录。
 *
 * 规则（详见 utils/copyPlan.ts / utils/multiCopy.ts）：
 *   - 只选了一条：直接走 copyRecord —— 图片 / 文件仍保持原来的语义，不降级成文本；
 *   - 选中多条：按列表顺序把文本类内容（text/link/code/color）用单个换行符 `\n` 拼接，
 *     图片 / 文件 / 空内容跳过并计数，成功后 toast 如实说明跳过几条；
 *   - 含图片：写入富文本剪贴板（文字块 / 图片块按列表顺序），总量超过上限时拦截；
 *   - 一条可复制内容都没有：提示且不退出、不覆盖剪贴板；
 *   - 写入失败：提示且不退出（与单条复制同一条约定：退出后顺手粘贴会更糟）。
 */
async function copySelected(exit = true): Promise<void> {
  const list = selectedRecords.value
  if (list.length === 0) {
    api.toast('没有选中任何记录')
    return
  }
  if (list.length === 1) {
    await copyRecord(list[0], exit)
    clearSelection()
    return
  }

  // 按列表展示顺序生成载荷（utils/copyPlan）：文字块与图片块交替时顺序与列表一致
  const plan = buildCopyPlan(list, (r) => resolveImageSrc(r.content))
  const copied = plan.textCount + plan.imageCount
  if (copied === 0) {
    api.toast('所选记录里没有可复制的内容（图片无法读取或文件不支持批量复制）')
    return
  }

  // 含图片且总量超过上限：提前拦截，不写剪贴板、不清选区、不退出
  if (plan.overLimit) {
    api.toast(
      `所选图片合计约 ${formatByteSize(plan.bytes)}，超过 ${formatByteSize(MAX_RICH_BYTES)} 上限，请分批复制`
    )
    return
  }

  // 纯文字：沿用宿主 writeContent('text')（宿主负责隐藏窗口 + 模拟粘贴）
  if (plan.imageCount === 0) {
    let ok = false
    let why = ''
    try {
      ok = await api.writeContent('text', plan.text, true)
    } catch (e) {
      why = e instanceof Error ? e.message : String(e)
    }
    if (!ok) {
      api.toast(why ? '批量复制失败：' + why : '批量复制失败，剪贴板未写入')
      return
    }
    if (plan.skipped > 0) {
      api.toast(`已复制 ${plan.textCount} 条，跳过 ${plan.skipped} 条图片/文件`)
    }
    clearSelection()
    if (exit) api.outPlugin()
    return
  }

  // 含图片：写入富文本剪贴板（HTML 中文字块 / 图片块按列表顺序排列，同时带纯文本降级）
  let written = false
  let pasted = true
  let why = ''
  try {
    const res = await api.writeRich(plan.html, plan.text)
    written = res.written
    pasted = res.pasted
  } catch (e) {
    why = e instanceof Error ? e.message : String(e)
  }
  if (!written) {
    api.toast(why ? '批量复制失败：' + why : '批量复制失败：当前环境不支持写入富文本剪贴板')
    return
  }
  if (plan.skipped > 0) {
    api.toast(
      `已复制 ${copied} 条（文字 ${plan.textCount}、图片 ${plan.imageCount}），跳过 ${plan.skipped} 条图片/文件`
    )
  }
  clearSelection()
  // 粘贴模拟失败时网关已把窗口找回并提示手动 Ctrl+V，这里不能再退出把窗口关掉
  if (exit && pasted) api.outPlugin()
}

export { copyRecord, onRowClick, copySelected }
