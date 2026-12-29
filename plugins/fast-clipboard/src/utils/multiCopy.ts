import type { ClipboardRecord, ItemKind } from '../types'

/**
 * 多选批量复制的拼接规则（纯函数，不依赖 Vue / 宿主，方便单测）。
 *
 * 约定：
 *   1. 只有文本类记录（text / link / code / color）参与拼接；
 *      图片记录的 content 往往是整段 data URL / base64，文件记录是路径列表，
 *      拼进文本既没有意义又会把剪贴板撑爆 —— 一律跳过并计数，由调用方如实告知。
 *   2. 拼接顺序 = 记录在列表里的展示顺序（调用方按 filtered 顺序传入）。
 *   3. 每条内容原样保留（不裁剪、不去空行），仅用**单个换行符**连接。
 *   4. 内容为空的文本类记录视为不可复制，计入 skipped。
 */

/** 多条记录拼接时使用的分隔符（固定单个换行，避免不同平台/系统换行差异） */
export const MULTI_COPY_SEPARATOR = '\n'

/** 可以作为文本拼接进剪贴板的分类 */
export function isCopyableTextKind(kind: ItemKind): boolean {
  return kind === 'text' || kind === 'link' || kind === 'code' || kind === 'color'
}

/** 单条记录参与批量拼接的文本；不可参与时返回 null */
export function copyTextOf(r: ClipboardRecord): string | null {
  if (!isCopyableTextKind(r.kind)) return null
  const c = r.content
  if (typeof c !== 'string' || c.length === 0) return null
  return c
}

export interface MultiCopyPlan {
  /** 最终写入剪贴板的文本 */
  text: string
  /** 参与拼接的记录数 */
  copied: number
  /** 被跳过的记录数（图片 / 文件 / 空内容） */
  skipped: number
  /** 被跳过的记录分类（便于提示里说明跳过了什么） */
  skippedKinds: ItemKind[]
}

/** 把选中的记录整理成一次批量复制的文本载荷 */
export function buildMultiCopy(records: ClipboardRecord[]): MultiCopyPlan {
  const parts: string[] = []
  const skippedKinds: ItemKind[] = []
  for (const r of records) {
    const t = copyTextOf(r)
    if (t === null) {
      skippedKinds.push(r.kind)
      continue
    }
    parts.push(t)
  }
  return {
    text: parts.join(MULTI_COPY_SEPARATOR),
    copied: parts.length,
    skipped: skippedKinds.length,
    skippedKinds
  }
}

/* ------------------------------------------------------------------ */
/* 富文本（文字 + 图片混合）批量复制                                    */
/* ------------------------------------------------------------------ */

/**
 * 富文本批量复制的拼接规则：
 *   - 每条选中记录按列表顺序生成一个块（block），文字块与图片块交替排列时
 *     顺序与列表完全一致；
 *   - 文字块：原样保留内容，HTML 转义后把换行转成 <br>，白空间 pre-wrap；
 *   - 图片块：<img src="data:image/...">（或 http(s) 地址），完整嵌入 HTML，
 *     这样粘贴到富文本编辑器 / 聊天窗口 / 邮件时图片直接可见，不依赖原文件；
 *   - 解析不到图片数据（如"过大未保存"的占位文案、本地文件已丢失）的图片
 *     计入 skipped，不生成空图片块；
 *   - 文件记录不参与富文本拼接（仍计入 skipped）。
 *
 * 纯文本降级（text）：只包含文字块，按原顺序用单个换行符连接；
 * 仅图片时为空字符串。
 */

export type RichCopyBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; src: string }

export interface RichCopyPlan {
  /** 完整 HTML 文档（写入系统剪贴板的 CF_HTML） */
  html: string
  /** 纯文本降级（无富文本能力的编辑器粘贴时使用） */
  text: string
  /** 按选中顺序排列的块（供测试/预览核对顺序） */
  blocks: RichCopyBlock[]
  /** 参与拼接的文字块数量 */
  textCount: number
  /** 参与拼接的图片块数量 */
  imageCount: number
  /** 被跳过的记录数 */
  skipped: number
  skippedKinds: ItemKind[]
}

/** HTML 文本/属性转义（内容与属性共用一套，覆盖五个特殊字符） */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function textBlockHtml(text: string): string {
  const body = escapeHtml(text).replace(/\r\n?/g, '\n').replace(/\n/g, '<br>')
  return `<div class="fc-text" style="white-space:pre-wrap;margin:0 0 6px 0;">${body}</div>`
}

function imageBlockHtml(src: string): string {
  return (
    '<div class="fc-image" style="margin:0 0 6px 0;">' +
    `<img src="${escapeHtml(src)}" alt="图片" style="max-width:100%;height:auto;display:block;">` +
    '</div>'
  )
}

// 只保留结构样式（换行 / 图片不溢出）；字体、字号、颜色交给目标编辑器，
// 否则粘进深色主题应用会出现"白底黑字块"的突兀结果。
const RICH_STYLE = 'white-space:pre-wrap;'

/** 图片记录能否取出可嵌入剪贴板 HTML 的图片源（data URL / http(s)） */
export function isEmbeddableImageSrc(src: unknown): src is string {
  return typeof src === 'string' && /^(data:image\/|https?:\/\/)/i.test(src)
}

export function buildRichCopy(
  records: ClipboardRecord[],
  resolveImage: (r: ClipboardRecord) => string | null | undefined
): RichCopyPlan {
  const blocks: RichCopyBlock[] = []
  const parts: string[] = []
  const htmlParts: string[] = []
  const skippedKinds: ItemKind[] = []
  let textCount = 0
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
      if (!isEmbeddableImageSrc(clean)) {
        skippedKinds.push(r.kind)
        continue
      }
      blocks.push({ type: 'image', src: clean })
      htmlParts.push(imageBlockHtml(clean))
      imageCount++
      continue
    }

    const t = copyTextOf(r)
    if (t === null) {
      skippedKinds.push(r.kind)
      continue
    }
    blocks.push({ type: 'text', text: t })
    parts.push(t)
    htmlParts.push(textBlockHtml(t))
    textCount++
  }

  const html =
    '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>' +
    `<div class="fc-rich" style="${RICH_STYLE}">${htmlParts.join('')}</div>` +
    '</body></html>'

  return {
    html,
    text: parts.join(MULTI_COPY_SEPARATOR),
    blocks,
    textCount,
    imageCount,
    skipped: skippedKinds.length,
    skippedKinds
  }
}
