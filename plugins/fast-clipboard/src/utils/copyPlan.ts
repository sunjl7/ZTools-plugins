import type { ClipboardRecord, ItemKind } from '../types'
import {
  buildRichCopy,
  copyTextOf,
  isEmbeddableImageSrc,
  type RichCopyBlock
} from './multiCopy'

/**
 * 复制载荷计划（纯函数，不依赖 Vue / 宿主）。
 *
 * 统一回答两个问题：这次复制**装什么**（单条按内容写 / 多条纯文字 / 多条含图片富文本），
 * 以及**装得下吗**（富文本总大小上限）。写入与粘贴交给 services/clipboardPort。
 *
 * 规则（与 utils/multiCopy.ts 保持一致）：
 *   - 单条（records.length === 1）：mode = 'single'，只给出按内容写的载荷；
 *     拿不到内容时 single = null，由调用方按 id 兜底。
 *   - 多条且没有可嵌入图片：mode = 'text'，纯文字按列表顺序用单个换行连接。
 *   - 多条且含可嵌入图片：mode = 'rich'，按列表顺序生成文字块 / 图片块。
 *   - 图片嵌入后总量超过上限：overLimit = true，调用方必须拦截（不写剪贴板）。
 */

/** 富文本剪贴板总大小上限：多张 base64 图片很容易把单次 HTML 撑到几十 MB */
export const MAX_RICH_BYTES = 24 * 1024 * 1024

/** 单条记录的"按内容写"载荷 */
export interface SingleCopyPayload {
  type: 'text' | 'image' | 'file'
  content: string | string[]
}

export interface CopyPlan {
  mode: 'single' | 'text' | 'rich'
  /** 按列表顺序排列的块（单条时为空，供预览/核对顺序） */
  blocks: RichCopyBlock[]
  /** 纯文本载荷（富文本时为文字部分的降级文本） */
  text: string
  /** 富文本 HTML（仅 mode === 'rich' 时有值） */
  html: string
  textCount: number
  imageCount: number
  skipped: number
  skippedKinds: ItemKind[]
  /** 估算的写入字节数（UTF-8） */
  bytes: number
  /** 含图片且超过大小上限 → 调用方不得写入剪贴板 */
  overLimit: boolean
  /** 单条复制的按内容写载荷（多条时为 null） */
  single: SingleCopyPayload | null
}

/** 一条图片记录的 content 是不是真的图片数据（不是"过大未保存"之类的占位文案） */
export function isRealImageData(c: string): boolean {
  if (!c) return false
  if (/^data:image\//i.test(c)) return true
  // 裸 base64（够长才可能是一张图）
  if (/^[A-Za-z0-9+/=\s]{256,}$/.test(c)) return true
  return /\.(png|jpe?g|gif|webp|bmp|ico)$/i.test(c.trim())
}

/**
 * 把一条记录整理成"按内容写回"的载荷。拿不到内容时返回 null
 * —— 那种情况只能退回宿主 id 那条路（超大图只留了占位文案之类）。
 */
export function contentPayload(r: ClipboardRecord): SingleCopyPayload | null {
  if (r.kind === 'file') {
    // 复制成普通数组：r.files 来自响应式记录，直接传给宿主 IPC 会因 Proxy 不可克隆报错
    return r.files && r.files.length > 0 ? { type: 'file', content: [...r.files] } : null
  }
  if (r.kind === 'image') {
    return isRealImageData(r.content) ? { type: 'image', content: r.content } : null
  }
  return r.content ? { type: 'text', content: r.content } : null
}

const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null

/** UTF-8 字节数（窄字符逐位算，长串交给原生编码器） */
export function utf8Length(s: string): number {
  if (encoder) return encoder.encode(s).length
  let n = 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x80) n += 1
    else if (c < 0x800) n += 2
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      n += 4
      i++
    } else n += 3
  }
  return n
}

/**
 * 估算一次富文本/纯文本写入的字节数（不拼接 HTML，避免为"只想知道多大"分配整段字符串）。
 * 每个块额外加一点标签开销，用于选中时实时提示与超限判断。
 */
export function estimateCopyBytes(
  records: ClipboardRecord[],
  resolveImage: (r: ClipboardRecord) => string | null | undefined
): { bytes: number; imageCount: number } {
  let bytes = 0
  let imageCount = 0
  for (const r of records) {
    if (r.kind === 'image') {
      let src: string | null | undefined
      try {
        src = resolveImage(r)
      } catch {
        src = null
      }
      const clean = typeof src === 'string' ? src.trim() : ''
      if (!isEmbeddableImageSrc(clean)) continue
      bytes += utf8Length(clean) + 256
      imageCount++
      continue
    }
    const t = copyTextOf(r)
    if (t === null) continue
    bytes += utf8Length(t) + 128
  }
  return { bytes, imageCount }
}

/** 字节数 → 友好的 MB 文案（如 12.3 MB） */
export function formatByteSize(bytes: number): string {
  return (bytes / 1024 / 1024).toFixed(1) + ' MB'
}

function emptyPlan(): CopyPlan {
  return {
    mode: 'single',
    blocks: [],
    text: '',
    html: '',
    textCount: 0,
    imageCount: 0,
    skipped: 0,
    skippedKinds: [],
    bytes: 0,
    overLimit: false,
    single: null
  }
}

/**
 * 生成一次复制的载荷计划。
 * @param limit 富文本大小上限（默认 MAX_RICH_BYTES，便于测试注入小值）
 */
export function buildCopyPlan(
  records: ClipboardRecord[],
  resolveImage: (r: ClipboardRecord) => string | null | undefined,
  limit: number = MAX_RICH_BYTES
): CopyPlan {
  if (records.length === 0) return emptyPlan()

  if (records.length === 1) {
    const payload = contentPayload(records[0])
    return {
      ...emptyPlan(),
      text: payload && payload.type === 'text' ? (payload.content as string) : '',
      single: payload
    }
  }

  const rich = buildRichCopy(records, resolveImage)
  const est = estimateCopyBytes(records, resolveImage)
  const hasImage = rich.imageCount > 0
  return {
    mode: hasImage ? 'rich' : 'text',
    blocks: rich.blocks,
    text: rich.text,
    html: rich.html,
    textCount: rich.textCount,
    imageCount: rich.imageCount,
    skipped: rich.skipped,
    skippedKinds: rich.skippedKinds,
    bytes: est.bytes,
    overLimit: hasImage && est.bytes > limit,
    single: null
  }
}
