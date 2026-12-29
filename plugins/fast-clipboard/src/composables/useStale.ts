import { computed, ref } from 'vue'
import { api } from '../api'
import type { ClipboardRecord } from '../types'
import { clearFileCache } from '../utils/fs'
import { staleVerdict } from '../utils/stale'
import { PAGE_SIZE, records, totalCount } from './useData'
import { removeRecords } from './useRecordOps'
import { askConfirm, type ConfirmAsk } from './useConfirm'

/**
 * 清理失效历史（WP5 从 useStore 拆出）：扫描原文件已不存在的记录、确认后批量清理。
 */

/**
 * 一次清理最多检查多少条历史。
 *
 * 宿主的 getHistory 本身就是"全量取出再切片"，放大 pageSize 不增加宿主的开销，
 * 但 IPC 序列化的量会跟着涨（一条含 data URL 的图片记录能有几百 KB），
 * 所以设个上限，宁可少清一点也不要在这里卡住界面。
 */
export const SCAN_LIMIT = 2000

/**
 * 每批判定多少条之后让出一帧。
 *
 * 存在性查询是**同步**调用（preload 里直接读 fs），上千次连着问会把主线程
 * 钉死 —— 分批 + 让出一帧，界面才有机会显示进度、也不至于像卡死。
 */
export const SCAN_BATCH = 40

/** 清理进度：0~1（null = 没在扫） */
const cleanProgress = ref<number | null>(null)

const cleaning = computed(() => cleanProgress.value !== null)

interface StaleScan {
  /** 实际检查了多少条历史 */
  scanned: number
  /** 原文件全没了：整条废掉 */
  stale: ClipboardRecord[]
  /** 缺了一部分文件：还有几个活着，但整条复制已经会失败 */
  partial: ClipboardRecord[]
  /** 判断不了（未知）的条数 —— 不清理 */
  unknown: number
}

function nextFrame(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0))
}

/**
 * 扫一遍历史，找出"原文件已经不在了"的记录。
 *
 * 扫描前清空路径缓存：缓存是这次会话里攒的，磁盘早变了，照着缓存判定
 * 会把刚失效的记录漏掉。
 */
async function scanStale(): Promise<StaleScan> {
  // 取全量（受上限保护），而不是只扫已加载的那一页 —— 用户要的是"清干净"
  const want = Math.min(Math.max(totalCount.value, records.value.length, PAGE_SIZE), SCAN_LIMIT)
  const res = await api.getHistory(1, want)
  const list = res.items

  clearFileCache()
  const stale: ClipboardRecord[] = []
  const partial: ClipboardRecord[] = []
  let unknown = 0
  cleanProgress.value = 0
  try {
    for (let i = 0; i < list.length; i++) {
      const v = staleVerdict(list[i])
      if (v === 'stale') stale.push(list[i])
      else if (v === 'partial') partial.push(list[i])
      else if (v === 'unknown') unknown++
      if ((i + 1) % SCAN_BATCH === 0) {
        cleanProgress.value = (i + 1) / Math.max(1, list.length)
        await nextFrame()
      }
    }
    return { scanned: list.length, stale, partial, unknown }
  } finally {
    cleanProgress.value = null
  }
}

/**
 * 清理失效历史：扫一遍 → 弹窗问 → 按选择删。
 *
 * 两档是刻意分开的：
 *   - 全没了的（stale）删掉毫无争议；
 *   - 只缺一部分的（partial）还有文件活着，清掉整条等于把那几个一起丢了。
 * 所以默认给的是"全部清理"，同时留一个"只清理完全失效的"退路 —— 由用户选，
 * 不替他决定。（`ask` 可注入，测试与"无界面环境"直接给答案。）
 *
 * 收藏是用户主动留下的、且是本插件自己的快照，不在清理范围内。
 */
async function cleanStale(ask: ConfirmAsk = askConfirm): Promise<void> {
  if (cleaning.value) return

  let scan: StaleScan
  try {
    scan = await scanStale()
  } catch (e) {
    api.toast('扫描失败：' + (e instanceof Error ? e.message : String(e)))
    return
  }

  const total = scan.stale.length + scan.partial.length
  if (total === 0) {
    api.toast(
      scan.scanned > 0 ? `没有发现失效记录（已检查 ${scan.scanned} 条）` : '暂无历史记录'
    )
    return
  }

  const lines: string[] = []
  if (scan.stale.length > 0) lines.push(`${scan.stale.length} 条的原文件已经全部不在了`)
  if (scan.partial.length > 0) {
    lines.push(`${scan.partial.length} 条只有部分文件还在（卡片上标着"已不存在"）`)
  }
  if (scan.unknown > 0) lines.push(`另有 ${scan.unknown} 条读不到原位置，已保留`)
  if (scan.scanned >= SCAN_LIMIT) lines.push(`本次只检查了最近 ${SCAN_LIMIT} 条历史`)
  lines.push('清理后无法恢复；收藏的内容不受影响')

  const choice = await ask({
    title: `发现 ${total} 条失效记录`,
    lines,
    okText: `清理 ${total} 条`,
    // 只有两档都非空时才有"退一步"的必要
    altText: scan.stale.length > 0 && scan.partial.length > 0 ? `只清理 ${scan.stale.length} 条` : undefined,
    danger: true
  })
  if (choice === 'cancel') return

  const target = choice === 'alt' ? scan.stale : [...scan.stale, ...scan.partial]
  removeRecords(target)
  api.toast(`已清理 ${target.length} 条失效记录`)
}

export { cleanProgress, cleaning, scanStale, cleanStale }
