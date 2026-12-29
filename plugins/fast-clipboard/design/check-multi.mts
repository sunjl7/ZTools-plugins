/**
 * 多选批量复制 回归测试
 *   node --experimental-strip-types --import ./design/ts-register.mjs design/check-multi.mts
 *
 * 守四件事：
 *   1. 拼接规则：只拼文本类（text/link/code/color），按列表顺序、单个 \n 分隔，
 *      图片 / 文件 / 空内容跳过并计数；
 *   2. 交互语义：勾选框 / Ctrl 点击 / Shift 区间 / Ctrl+A / Shift+↑↓ / Esc 取消 /
 *      Enter 批量复制，且普通点击仍保持"复制并退出"；
 *   3. 批量复制的成败处理：成功才退出、失败不退出不覆盖剪贴板、单条选中保持原语义；
 *   4. 界面契约：四种卡片都有勾选框，App 有操作条与快捷键，选区随列表变化收拢。
 */

import { storeLayerSource } from './store-layer.mjs'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

let pass = 0
let fail = 0

function check(name: string, actual: unknown, expected: unknown): void {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  const ok = a === e
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  期望=${e} 实际=${a}`}`)
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = (p: string): string => readFileSync(join(root, 'src', p), 'utf8')

/* ------------------------------------------------------------------ */
/* 一、纯函数：拼接规则                                                 */
/* ------------------------------------------------------------------ */

const {
  buildMultiCopy,
  buildRichCopy,
  MULTI_COPY_SEPARATOR,
  isCopyableTextKind,
  isEmbeddableImageSrc
} = await import('../src/utils/multiCopy.ts')

const rec = (id: string, kind: string, content: string, extra: Record<string, unknown> = {}) => ({
  id,
  kind,
  rawType: kind,
  content,
  createdAt: 0,
  raw: null,
  ...extra
})

console.log('--- 拼接规则 ---')
check('分隔符是单个换行', MULTI_COPY_SEPARATOR, '\n')
check('文本类包含 text/link/code/color', ['text', 'link', 'code', 'color'].every((k) => isCopyableTextKind(k)), true)
check('图片 / 文件不可拼接', [isCopyableTextKind('image'), isCopyableTextKind('file')], [false, false])

{
  const p = buildMultiCopy([
    rec('1', 'text', '第一条'),
    rec('2', 'link', 'https://example.com'),
    rec('3', 'code', 'const a = 1\nconst b = 2'),
    rec('4', 'color', '#ff8800')
  ])
  check('四条文本按传入顺序用 \\n 拼接', p.text, '第一条\nhttps://example.com\nconst a = 1\nconst b = 2\n#ff8800')
  check('copied = 4', p.copied, 4)
  check('skipped = 0', p.skipped, 0)
}

{
  const p = buildMultiCopy([
    rec('1', 'text', 'A'),
    rec('2', 'image', 'data:image/png;base64,xxx'),
    rec('3', 'file', 'C:/a.txt', { files: ['C:/a.txt'] }),
    rec('4', 'text', '')
  ])
  check('图片 / 文件 / 空文本被跳过', p.text, 'A')
  check('copied = 1', p.copied, 1)
  check('skipped = 3', p.skipped, 3)
  check('skippedKinds 如实记录', p.skippedKinds, ['image', 'file', 'text'])
}

{
  const p = buildMultiCopy([rec('1', 'image', 'data:image/png;base64,xxx')])
  check('全是图片时 copied = 0（调用方据此不写剪贴板）', p.copied, 0)
  check('全是图片时 text 为空', p.text, '')
}

{
  const p = buildMultiCopy([rec('1', 'code', 'line1\n')])
  check('单条内容原样保留（不裁剪尾部换行）', p.text, 'line1\n')
}

/* ------------------------------------------------------------------ */
/* 一·B、富文本（文字 + 图片混合）拼接规则                               */
/* ------------------------------------------------------------------ */

console.log('\n--- 富文本混合拼接规则 ---')

{
  const imgSrc = (r: { content: string }) => r.content
  const p = buildRichCopy(
    [
      rec('1', 'text', '第一段 <b>文字</b>'),
      rec('2', 'image', 'data:image/png;base64,IMG_A'),
      rec('3', 'text', 'line1\nline2'),
      rec('4', 'image', 'data:image/jpeg;base64,IMG_B')
    ],
    imgSrc
  )
  check('块顺序与选中顺序完全一致', p.blocks.map((b) => b.type), ['text', 'image', 'text', 'image'])
  check('文字/图片计数', [p.textCount, p.imageCount, p.skipped], [2, 2, 0])
  check('纯文本降级只含文字，按顺序换行连接', p.text, '第一段 <b>文字</b>\nline1\nline2')
  const iText1 = p.html.indexOf('第一段 &lt;b&gt;文字&lt;/b&gt;')
  const iImgA = p.html.indexOf('data:image/png;base64,IMG_A')
  const iText2 = p.html.indexOf('line1<br>line2')
  const iImgB = p.html.indexOf('data:image/jpeg;base64,IMG_B')
  check('HTML 中四块都存在', [iText1, iImgA, iText2, iImgB].every((i) => i >= 0), true)
  check('HTML 中顺序：文字1 → 图片A → 文字2 → 图片B', iText1 < iImgA && iImgA < iText2 && iText2 < iImgB, true)
  check('文字做 HTML 转义（不注入标签）', /&lt;b&gt;/.test(p.html), true)
  check('换行转成 <br>', /line1<br>line2/.test(p.html), true)
  check('图片块使用 img 标签', (p.html.match(/<img /g) ?? []).length, 2)
  check('图片 alt 为图片', /alt="图片"/.test(p.html), true)
  check('HTML 是完整文档并声明 UTF-8', /^<!DOCTYPE html>/.test(p.html) && /<meta charset="utf-8">/.test(p.html), true)
  check('HTML 不带硬编码字体/字号/颜色（交给目标编辑器）', /font-family|font-size|#1f2329/.test(p.html), false)
  check('HTML 保留白空间结构样式', /white-space:pre-wrap/.test(p.html), true)
}

{
  const p = buildRichCopy(
    [
      rec('1', 'image', 'data:image/png;base64,ONE'),
      rec('2', 'image', 'data:image/png;base64,TWO'),
      rec('3', 'image', '[图片] 过大未保存'),
      rec('4', 'file', 'C:/a.txt', { files: ['C:/a.txt'] })
    ],
    (r) => (r.content.startsWith('data:image') ? r.content : null)
  )
  check('多张图片全部保留且顺序一致', p.blocks.map((b) => (b.type === 'image' ? b.src : '')), [
    'data:image/png;base64,ONE',
    'data:image/png;base64,TWO'
  ])
  check('取不到数据的图片与文件计入跳过', [p.imageCount, p.skipped, p.skippedKinds], [2, 2, ['image', 'file']])
  check('仅图片时纯文本降级为空', p.text, '')
  check('仅图片时 HTML 仍有两张图', (p.html.match(/<img /g) ?? []).length, 2)
  check('HTML 中两张图顺序：ONE 在 TWO 前', p.html.indexOf('ONE') < p.html.indexOf('TWO'), true)
}

{
  check('图片源只接受 data:image/ 与 http(s)', [
    isEmbeddableImageSrc('data:image/png;base64,AA'),
    isEmbeddableImageSrc('https://a.com/x.png'),
    isEmbeddableImageSrc('file:///C:/a.png'),
    isEmbeddableImageSrc('[图片] 过大未保存')
  ], [true, true, false, false])
}

/* ------------------------------------------------------------------ */
/* 复制计划（copyPlan）与图片缓存 LRU 的纯函数测试已拆到 check-copyplan.mts（WP7） */
/* ------------------------------------------------------------------ */
const { MAX_RICH_BYTES } = await import('../src/utils/copyPlan.ts')

/* ------------------------------------------------------------------ */
/* 二、界面契约                                                         */
/* ------------------------------------------------------------------ */

console.log('\n--- 界面契约 ---')
const app = src('App.vue')
const vlist = src('components/VirtualList.vue')
const bar = src('components/SelectionBar.vue')
const storeSrc = storeLayerSource(root)
const box = src('components/SelectBox.vue')
const item = src('components/ClipboardItem.vue')
const codeCard = src('components/CodeCard.vue')
const fileCard = src('components/FileCard.vue')
const imageCard = src('components/ImageCard.vue')

check('App 渲染多选操作条', /<SelectionBar \/>/.test(app), true)
check('含已选条数展示', /已选 \{\{ store\.selectedCount\.value \}\} 条/.test(bar), true)
check('含批量复制按钮', /store\.copySelected\(\)/.test(bar), true)
check('含全选与取消按钮', /store\.selectAllVisible\(\)/.test(bar) && /store\.clearSelection\(\)/.test(bar), true)
check('操作条只在多选模式出现', /v-if="store\.selectionActive\.value"/.test(bar), true)

check('VirtualList 收 isChecked 判定', /isChecked:\s*\(r:\s*ClipboardRecord\)\s*=>\s*boolean/.test(vlist), true)
check('四种卡片都传 checked', (vlist.match(/:checked="isChecked\(row\.rec\)"/g) ?? []).length, 4)
check('四种卡片都转发 toggle-select', (vlist.match(/@toggle="emit\('toggle-select', row\.rec\)"/g) ?? []).length, 4)
check('VirtualList 声明带鼠标事件的 copy', /copy:\s*\[record:\s*ClipboardRecord,\s*e:\s*MouseEvent\]/.test(vlist), true)
check('App 把点击交给 onRowClick', /@copy="\(r, e\) => store\.onRowClick\(r, e\)"/.test(app), true)

// 迁移说明（WP4 抽卡片外壳）：勾选框 / 整行点击 / sel·picked 类名统一收进 CardShell，
// 收藏·删除（及可选打开/预览）统一收进 CardOps。四张卡片只保留自己的内容排版，
// 并核对每张卡片都确实用了这两个共享组件、仍透传 copy / toggle 事件。
const shell = src('components/CardShell.vue')
const ops = src('components/CardOps.vue')
for (const [label, s] of [
  ['ClipboardItem', item],
  ['CodeCard', codeCard],
  ['FileCard', fileCard],
  ['ImageCard', imageCard]
] as const) {
  check(`${label} 使用共享卡片外壳 CardShell`, /import CardShell from '\.\/CardShell\.vue'/.test(s) && /<CardShell/.test(s), true)
  check(`${label} 有 checked 属性`, /checked:\s*boolean/.test(s), true)
  check(`${label} 把勾选/复制事件透传给外壳`, /@toggle="emit\('toggle'\)"/.test(s) && /@copy="\(e\) => emit\('copy', e\)"/.test(s), true)
  check(`${label} 仍声明 copy / toggle 事件`, /copy:\s*\[e:\s*MouseEvent\]/.test(s) && /toggle:\s*\[\]/.test(s), true)
  check(`${label} 有已勾选样式 picked`, /\.(item|ccard|fcard|card)\.picked\s*\{[\s\S]{0,120}--accent/.test(s), true)
  check(`${label} 使用共享操作区 CardOps`, /import CardOps from '\.\/CardOps\.vue'/.test(s) && /<CardOps/.test(s), true)
}
check('CardShell 引入 SelectBox（四卡片共用一份勾选框接入）', /import SelectBox from '\.\/SelectBox\.vue'/.test(shell), true)
check('CardShell 渲染勾选框并转发 toggle', /<SelectBox[^>]*@toggle="emit\('toggle'\)"/.test(shell), true)
check('CardShell 整行点击带事件', /@click="emit\('copy', \$event\)"/.test(shell), true)
check('CardShell 根节点带 sel / picked 类', /:class="\[rootClass, \{ sel: selected, picked: checked \}\]"/.test(shell), true)
check('CardShell 的勾选框定位样式收在一处（行内居中 / 图片卡左上角叠加）', /<SelectBox[^>]*class="pick-row"[^>]*:overlay="overlay"/.test(shell) && /\.pick-row\.overlay\s*\{[^}]*position:\s*absolute/.test(shell), true)
check('CardOps 收藏/删除按钮点击均不冒泡', /@click\.stop="emit\('star'\)"/.test(ops) && /@click\.stop="emit\('remove'\)"/.test(ops), true)
check('CardOps 提供行内/图片叠加两套按钮样式', /\.ops\.overlay\s*\{/.test(ops) && /--ops-opacity/.test(ops), true)
check('卡片 hover 通过 --ops-opacity 驱动操作区显隐（scoped 样式不跨界）', ['ClipboardItem', 'CodeCard', 'FileCard', 'ImageCard'].every((n) => /--ops-opacity:\s*1/.test(src(`components/${n}.vue`))), true)
check('SelectBox 点击不冒泡', /@click\.stop="emit\('toggle'\)"/.test(box), true)
check('SelectBox 有 checkbox 语义', /role="checkbox"/.test(box) && /:aria-checked="checked"/.test(box), true)

check('Ctrl/⌘+A 全选可见记录', /e\.key\.toLowerCase\(\) === 'a'[\s\S]{0,120}store\.selectAllVisible\(\)/.test(app), true)
check('Shift+↑↓ 扩展选区', /e\.shiftKey\) store\.extendSelection\(1\)/.test(app) && /e\.shiftKey\) store\.extendSelection\(-1\)/.test(app), true)
check('多选模式下 Enter 批量复制', /if \(store\.selectionActive\.value\) \{\s*void store\.copySelected\(\)/.test(app), true)
check('多选模式下 Esc 先取消选择', /if \(store\.selectionActive\.value\) store\.clearSelection\(\)\s*else api\.outPlugin\(\)/.test(app), true)
check('多选模式下 Space 切换当前条勾选', /store\.selectionActive\.value\) \{\s*e\.preventDefault\(\)\s*store\.toggleSelect\(rec\)/.test(app), true)
check('Ctrl 点击 / Shift 点击在 onRowClick 里分流', /e\.ctrlKey \|\| e\.metaKey/.test(storeSrc) && /e\.shiftKey\) \{\s*selectRangeTo\(r\)/.test(storeSrc), true)
check('多选模式下普通点击只切换勾选、不复制', /if \(selectedIds\.value\.size > 0\) \{\s*toggleSelect\(r\)\s*return\s*\}/.test(storeSrc), true)
check('选区随过滤结果收拢（删除/清空后不残留）', /const alive = new Set\(list\.map\(\(r\) => r\.id\)\)/.test(storeSrc), true)
const apiSrc = src('api.ts')
const portSrc = src('services/clipboardPort.ts')
const preloadSrc = readFileSync(join(root, 'src-ztools/preload/services.js'), 'utf8')
check('预加载服务提供 writeRichClipboard', /writeRichClipboard\(payload\)/.test(preloadSrc), true)
check('富文本通过 Electron clipboard.write 写入 HTML', preloadSrc.includes('electronClipboard.write(data)') && preloadSrc.includes('html: payload.html'), true)
// 迁移说明：writeRich 的签名随 WP3 改为返回 { written, pasted }（粘贴失败要能留窗提示），
// 原先断言写在 api.ts 里的隐藏窗口/模拟按键时序，整体搬到唯一的写入网关 clipboardPort.ts。
check('api 暴露 writeRich（host），返回写入/粘贴两个结果', /async writeRich\(html: string, text: string\): Promise<RichWriteResult>/.test(apiSrc), true)
check('api.writeRich 委托给剪贴板网关', /portWriteRich\(html, text, \{ notify/.test(apiSrc), true)
check('写入/粘贴时序只在剪贴板网关：隐藏窗口后再模拟粘贴', /hideMainWindow\(\)[\s\S]{0,900}simulateKeyboardTap\('v'/.test(portSrc), true)
check('网关集中全部剪贴板原语（writeContent / write / writeRichClipboard）', portSrc.includes('writeContent') && portSrc.includes('clipboard?.write') && portSrc.includes('writeRichClipboard'), true)
check('copySelected 使用 buildCopyPlan 构建载荷', /buildCopyPlan\(list, \(r\) => resolveImageSrc\(r\.content\)\)/.test(storeSrc), true)
check('含图片时走 api.writeRich', /api\.writeRich\(plan\.html, plan\.text\)/.test(storeSrc), true)
check('纯文字仍走 api.writeContent(text)', /plan\.imageCount === 0[\s\S]{0,260}api\.writeContent\('text', plan\.text, true\)/.test(storeSrc), true)
check('操作条按文字/图片数量给出摘要', /文字 \$\{text\}/.test(bar) && /图片 \$\{image\}/.test(bar), true)
check('操作条常驻固定高度（不因多选出现而挤压列表）', /class="modebar"[\s\S]{0,140}v-if="store\.selectionActive\.value"/.test(bar), true)
check('普通模式显示快捷键提示', /modehint[^<]*Enter 复制/.test(bar), true)
check('全选按钮文案随全选状态切换', /allVisibleSelected\.value \? '取消全选' : '全选'/.test(bar), true)
check('超限时复制按钮禁用并给出原因', /:disabled="store\.selectionOverLimit\.value"/.test(bar) && /MAX_RICH_BYTES/.test(bar), true)
check('侧栏提示随多选模式切换', /selectionActive\.value \? 'Esc 取消多选' : 'Enter 复制 · Esc 退出'/.test(src('components/Sidebar.vue')), true)
check('多选 Delete 删除选中项（普通模式仍删光标项）', /if \(store\.selectionActive\.value\) void store\.deleteSelected\(\)\s*else if \(selectedRecord\.value\) void store\.deleteRecord/.test(app), true)
check('全局快捷键排除输入框/文本域/可编辑区域', /HTMLTextAreaElement/.test(app) && /isContentEditable/.test(app), true)
check('勾选框有读屏标签', /:aria-label=/.test(box), true)
check('首次进入多选只提示一次', /已进入多选：Enter 复制所选，Esc 取消/.test(storeSrc) && /if \(multiHintShown \|\|/.test(storeSrc), true)

/* ------------------------------------------------------------------ */
/* 三、行为：选择逻辑 + 批量复制                                        */
/* ------------------------------------------------------------------ */

const items: Array<Record<string, unknown>> = [
  { id: 'h1', type: 'text', content: '第一条文本', timestamp: 5_000 },
  { id: 'h2', type: 'text', content: 'https://example.com/a', timestamp: 4_000 },
  { id: 'h3', type: 'file', files: [{ path: 'C:/a.txt', name: 'a.txt' }], timestamp: 3_000 },
  { id: 'h4', type: 'text', content: '#ff8800', timestamp: 2_000 },
  { id: 'h5', type: 'image', content: '[图片] 过大未保存', timestamp: 1_000 }
]

let writeCalls: string[] = []
let writeContentCalls: Array<{ type: string; content: unknown }> = []
let contentSucceeds = true
let outPluginCalls = 0
let toasts: string[] = []
let richWrites: Array<{ html: string; text: string }> = []
let richSucceeds = true
let hideCalls = 0
let showWindowCalls = 0
let keyTapOk = true
let keyTaps: Array<{ key: string; mods: string[] }> = []
const mem = new Map<string, string>()

const ztoolsStub = {
  setSubInput: () => true,
  subInputFocus: () => true,
  subInputSelect: () => true,
  onPluginEnter: () => true,
  onPluginOut: () => undefined,
  outPlugin: () => {
    outPluginCalls++
  },
  hideMainWindow: async () => {
    hideCalls++
    return true
  },
  showMainWindow: async () => {
    showWindowCalls++
    return true
  },
  simulateKeyboardTap: (key: string, ...mods: string[]) => {
    keyTaps.push({ key, mods })
    return keyTapOk
  },
  showToast: (m: string) => {
    toasts.push(m)
  },
  clipboard: {
    async getHistory(_page: number, pageSize: number) {
      return { items: items.slice(0, pageSize), total: items.length, page: 1, pageSize }
    },
    async getStatus() {
      return { isRunning: true, itemCount: items.length }
    },
    onChange: () => undefined,
    delete: async (id: string) => {
      const i = items.findIndex((it) => it.id === id)
      if (i >= 0) items.splice(i, 1)
      return { success: true }
    },
    clear: async () => ({ count: 0 }),
    async write(id: string) {
      writeCalls.push(id)
      const i = items.findIndex((it) => it.id === id)
      if (i < 0) return { success: false }
      items.splice(i, 1)
      return { success: true }
    },
    async writeContent(data: { type: string; content: unknown }) {
      writeContentCalls.push(data)
      return { success: contentSucceeds }
    }
  },
  dbStorage: {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k)
  },
  isDarkColors: () => false,
  getThemeInfo: () => ({ primaryColor: '#5B8DEF' })
}

// preload 的富文本剪贴板通道：记录写入的 HTML / 文本，由 richSucceeds 控制成败
const servicesStub = {
  writeRichClipboard: (payload: { html: string; text: string }) => {
    richWrites.push(payload)
    return richSucceeds
  }
}

;(globalThis as any).window = { ztools: ztoolsStub, services: servicesStub }

const { useStore } = await import('../src/composables/useStore.ts')
const s = useStore()
s.init()
await new Promise((r) => setTimeout(r, 80))

const reset = (): void => {
  writeCalls = []
  writeContentCalls = []
  toasts = []
  outPluginCalls = 0
  contentSucceeds = true
  richWrites = []
  richSucceeds = true
  hideCalls = 0
  showWindowCalls = 0
  keyTapOk = true
  keyTaps = []
}

const byId = (id: string) => s.filtered.value.find((r) => r.id === id)!
const has = (id: string) => s.selectedIds.value.has(id)
const ev = (mods: { ctrlKey?: boolean; shiftKey?: boolean; metaKey?: boolean } = {}) =>
  ({ ctrlKey: false, shiftKey: false, metaKey: false, ...mods }) as unknown as MouseEvent

check('初始没有多选', s.selectionActive.value, false)

console.log('\n--- 勾选与区间选择 ---')
s.toggleSelect(byId('h1'))
s.toggleSelect(byId('h2'))
check('toggleSelect 后进入多选', s.selectionActive.value, true)
check('已选 2 条', s.selectedCount.value, 2)
check('isSelected 判定正确', [s.isSelected('h1'), s.isSelected('h2'), s.isSelected('h3')], [true, true, false])

// 列表顺序：h1,h2,h3,h4,h5
s.clearSelection()
s.selectRangeTo(byId('h2')) // 无锚点：只勾自己，并记作锚点
check('无锚点 Shift 点击只勾目标', s.filtered.value.filter((r) => s.isSelected(r.id)).map((r) => r.id), ['h2'])
s.selectRangeTo(byId('h4'))
check('锚点到目标区间全部勾上', s.filtered.value.filter((r) => s.isSelected(r.id)).map((r) => r.id), ['h2', 'h3', 'h4'])
check('区间选择后光标落在目标条', s.selectedIndex.value, 3)

s.clearSelection()
s.selectedIndex.value = 0
s.extendSelection(1)
s.extendSelection(1)
check('Shift+↓ 两次从 h1 扩到 h3', s.filtered.value.filter((r) => s.isSelected(r.id)).map((r) => r.id), ['h1', 'h2', 'h3'])
check('光标同步到下一条', s.selectedIndex.value, 2)

s.clearSelection()
s.selectAllVisible()
check('全选可见记录', s.selectedCount.value, 5)
s.selectAllVisible()
check('再按一次取消全选', s.selectedCount.value, 0)

console.log('\n--- 点击语义 ---')
s.clearSelection()
reset()
s.onRowClick(byId('h1'), ev({ ctrlKey: true }))
check('Ctrl 点击：只勾选不复制', [s.isSelected('h1'), writeContentCalls.length, outPluginCalls], [true, 0, 0])
s.onRowClick(byId('h2'), ev({ shiftKey: true }))
check('Shift 点击：从锚点 h1 连选到 h2', [s.isSelected('h1'), s.isSelected('h2'), writeContentCalls.length], [true, true, 0])
reset()
s.onRowClick(byId('h1'), ev()) // 已在多选模式，普通点击 = 切换勾选
check('多选模式下普通点击不复制、不退出', [s.isSelected('h1'), writeContentCalls.length, outPluginCalls], [false, 0, 0])
s.clearSelection()
reset()
s.onRowClick(byId('h1'), ev())
await new Promise((r) => setTimeout(r, 20))
check('普通模式点击仍复制并退出（兼容旧行为）', [writeContentCalls.length, writeContentCalls[0]?.content, outPluginCalls], [1, '第一条文本', 1])

console.log('\n--- 批量复制：拼接顺序与分隔符 ---')
s.clearSelection()
// 反着勾：先 h2 再 h1，输出仍按列表顺序 h1 → h2
s.toggleSelect(byId('h2'))
s.toggleSelect(byId('h1'))
reset()
await s.copySelected()
check('只写一次文本内容', writeContentCalls.length, 1)
check('类型为 text', writeContentCalls[0].type, 'text')
check('按列表顺序用 \\n 拼接（与勾选顺序无关）', writeContentCalls[0].content, '第一条文本\nhttps://example.com/a')
check('成功后退出插件', outPluginCalls, 1)
check('成功后清空选区', s.selectedCount.value, 0)
check('无多余提示', toasts.length, 0)

console.log('\n--- 混合选择：图片 / 文件跳过并如实提示 ---')
s.toggleSelect(byId('h1'))
s.toggleSelect(byId('h3')) // file
s.toggleSelect(byId('h5')) // image
reset()
await s.copySelected()
check('只拼接文本类', writeContentCalls[0]?.content, '第一条文本')
check('提示跳过 2 条', toasts[0], '已复制 1 条，跳过 2 条图片/文件')
check('仍正常退出', outPluginCalls, 1)

console.log('\n--- 只有图片/文件：不写剪贴板、不退出、保留选区 ---')
s.clearSelection()
s.toggleSelect(byId('h3'))
s.toggleSelect(byId('h5'))
reset()
await s.copySelected()
check('没有调用 writeContent', writeContentCalls.length, 0)
check('没有按 id 写', writeCalls.length, 0)
check('没有退出', outPluginCalls, 0)
check('给出提示', toasts.length, 1)
check('选区保留（用户可继续调整）', s.selectedCount.value, 2)

console.log('\n--- 只选一条：保持单条复制语义 ---')
s.clearSelection()
s.toggleSelect(byId('h3')) // 文件记录
reset()
await s.copySelected()
check('单条文件仍按 file 类型写', writeContentCalls[0]?.type, 'file')
check('传的是完整路径列表', writeContentCalls[0]?.content, ['C:/a.txt'])
check('成功退出并清空选区', [outPluginCalls, s.selectedCount.value], [1, 0])

s.clearSelection()
s.toggleSelect(byId('h5')) // 图片（占位文案，只能按 id 写）
reset()
await s.copySelected()
check('单条图片走原 copyRecord 的兜底路径', writeCalls.join(','), 'h5')
check('成功退出', outPluginCalls, 1)

console.log('\n--- 写入失败：提示且不退出、不清选区 ---')
s.clearSelection()
s.toggleSelect(byId('h1'))
s.toggleSelect(byId('h2'))
reset()
contentSucceeds = false
await s.copySelected()
check('提示批量复制失败', toasts.length, 1)
check('没有退出插件', outPluginCalls, 0)
check('选区保留', s.selectedCount.value, 2)
contentSucceeds = true

console.log('\n--- 富文本批量复制：多张图片 + 文字混合保持顺序 ---')
// 把两张真实 data URL 的图片记录放进宿主历史（新记录在列表上方）
items.unshift({ id: 'img1', type: 'image', content: 'data:image/png;base64,IMG_ONE', timestamp: 20_000 })
items.unshift({ id: 'img2', type: 'image', content: 'data:image/png;base64,IMG_TWO', timestamp: 21_000 })
await s.syncLatest()
check('两张图片被识别为 image 分类', [byId('img1').kind, byId('img2').kind], ['image', 'image'])

s.clearSelection()
// 顺序由列表展示顺序决定：img2 → img1 → ... → h1 → h4
s.toggleSelect(byId('h1'))
s.toggleSelect(byId('img1'))
s.toggleSelect(byId('h4'))
s.toggleSelect(byId('img2'))
const pickedOrder = s.filtered.value.filter((r) => s.isSelected(r.id))
check('选中顺序 = 列表展示顺序', pickedOrder.map((r) => r.id).slice(0, 4), ['img2', 'img1', 'h1', 'h4'])
reset()
await s.copySelected()
check('混合内容走富文本写入（只写一次）', richWrites.length, 1)
check('没有退化成纯文本写入', [writeContentCalls.length, writeCalls.length], [0, 0])
const rich = richWrites[0]
check('纯文本降级只含文字（按顺序）', rich.text, '第一条文本\n#ff8800')
{
  const idx = [
    rich.html.indexOf('data:image/png;base64,IMG_TWO'),
    rich.html.indexOf('data:image/png;base64,IMG_ONE'),
    rich.html.indexOf('第一条文本'),
    rich.html.indexOf('#ff8800')
  ]
  check('HTML 内四块都存在', idx.every((i) => i >= 0), true)
  check('HTML 内顺序与列表一致：图2 → 图1 → 文字 → 颜色', idx[0] < idx[1] && idx[1] < idx[2] && idx[2] < idx[3], true)
  check('两张图片都进入 HTML', (rich.html.match(/<img /g) ?? []).length, 2)
}
check('写入后隐藏插件窗口', hideCalls, 1)
check('隐藏后模拟 Ctrl+V 粘贴', keyTaps.length === 1 && keyTaps[0].key === 'v' && keyTaps[0].mods.join(',') === 'ctrl', true)
check('成功后退出插件并清空选区', [outPluginCalls, s.selectedCount.value], [1, 0])

console.log('\n--- 只选多张图片 ---')
s.clearSelection()
s.toggleSelect(byId('img1'))
s.toggleSelect(byId('img2'))
reset()
await s.copySelected()
check('纯图片多选也走富文本', richWrites.length, 1)
check('纯文本降级为空', richWrites[0].text, '')
check('两张图按列表顺序（img2 在 img1 前）', richWrites[0].html.indexOf('IMG_TWO') < richWrites[0].html.indexOf('IMG_ONE'), true)
check('成功退出并清空选区', [outPluginCalls, s.selectedCount.value], [1, 0])

console.log('\n--- 文字 + 取不到数据的图片：退回纯文本并提示跳过 ---')
s.clearSelection()
s.toggleSelect(byId('h1'))
s.toggleSelect(byId('h5')) // 占位图片，无可用数据
reset()
await s.copySelected()
check('没有调用富文本写入', richWrites.length, 0)
check('按纯文本写入', [writeContentCalls.length, writeContentCalls[0]?.content], [1, '第一条文本'])
check('提示跳过了占位图片', toasts[0], '已复制 1 条，跳过 1 条图片/文件')
check('成功退出', outPluginCalls, 1)

console.log('\n--- 富文本通道不可用：提示且不退出、不清选区 ---')
s.clearSelection()
s.toggleSelect(byId('img1'))
s.toggleSelect(byId('h1'))
reset()
richSucceeds = false
await s.copySelected()
check('没有退回纯文本写入（图片会丢）', [writeContentCalls.length, writeCalls.length], [0, 0])
check('提示失败', toasts.length, 1)
check('没有退出插件', [outPluginCalls, hideCalls, keyTaps.length], [0, 0, 0])
check('选区保留', s.selectedCount.value, 2)
richSucceeds = true
s.clearSelection()

console.log('\n--- 粘贴模拟失败：把窗口找回来并提示手动 Ctrl+V，不退出 ---')
s.clearSelection()
s.toggleSelect(byId('img1'))
s.toggleSelect(byId('h1'))
reset()
keyTapOk = false
await s.copySelected()
check('富文本已写入剪贴板', richWrites.length, 1)
check('窗口被找回（showMainWindow）', showWindowCalls, 1)
check('提示手动粘贴而不是沉默', toasts.some((m) => m.includes('Ctrl+V')), true)
check('不退出插件（避免刚找回的窗口又被关掉）', outPluginCalls, 0)
check('内容已复制成功 → 选区清空', s.selectedCount.value, 0)
keyTapOk = true

console.log('\n--- 富文本总量超过上限：拦截、提示、保留选区 ---')
{
  const BIG = 'data:image/png;base64,' + 'A'.repeat(25 * 1024 * 1024)
  items.unshift({ id: 'img-big', type: 'image', content: BIG, timestamp: 30_000 })
  await s.syncLatest()
  s.clearSelection()
  s.toggleSelect(byId('img1'))
  s.toggleSelect(byId('img-big'))
  check('选中图片估算体积超过 24MB', s.selectionBytes.value > MAX_RICH_BYTES, true)
  check('选中态即标记超限（操作条据此禁用复制）', s.selectionOverLimit.value, true)
  reset()
  await s.copySelected()
  check('没有写入任何剪贴板通道', [richWrites.length, writeContentCalls.length, writeCalls.length], [0, 0, 0])
  check('提示超过上限并建议分批', toasts.length === 1 && toasts[0].includes('超过') && toasts[0].includes('分批'), true)
  check('不退出、不清选区', [outPluginCalls, s.selectedCount.value], [0, 2])
  s.clearSelection()
  const i = items.findIndex((it) => it.id === 'img-big')
  if (i >= 0) items.splice(i, 1)
  await s.syncLatest()
  check('移走大图后不再超限', s.selectionOverLimit.value, false)
}

console.log('\n--- 列表变化时收拢选区 ---')
s.clearSelection()
s.toggleSelect(byId('h1'))
s.toggleSelect(byId('h2'))
await s.deleteRecord(byId('h2'))
check('被删除的记录从选区移除', s.filtered.value.filter((r) => s.isSelected(r.id)).map((r) => r.id), ['h1'])
s.toggleSelect(byId('h4'))
check('再勾一条 h4', s.selectedCount.value, 2)
s.setQuery('第一条')
await new Promise((r) => setTimeout(r, 150))
check('搜索过滤后不可见的勾选被移除，只留仍可见的 h1', s.filtered.value.filter((r) => s.isSelected(r.id)).map((r) => r.id), ['h1'])
s.setQuery('')

console.log('\n--- 全选状态 ---')
s.clearSelection()
check('未全选时 allVisibleSelected=false', s.allVisibleSelected.value, false)
s.selectAllVisible()
check('全选后 allVisibleSelected=true', s.allVisibleSelected.value, true)
s.toggleSelect(byId('h1'))
check('取消一条后 allVisibleSelected=false', s.allVisibleSelected.value, false)
s.clearSelection()
check('清空后 allVisibleSelected=false', s.allVisibleSelected.value, false)

console.log('\n--- 多选模式批量删除 ---')
{
  s.toggleSelect(byId('h1'))
  s.toggleSelect(byId('h4'))
  let askCalls = 0
  const askCancel = (async () => {
    askCalls++
    return 'cancel'
  }) as any
  await s.deleteSelected(askCancel)
  check('多条删除先弹一次确认', askCalls, 1)
  check('取消确认：两条都还在', [byId('h1') !== undefined, byId('h4') !== undefined], [true, true])
  check('取消确认：选区保留', s.selectedCount.value, 2)

  const askOk = (async () => {
    askCalls++
    return 'ok'
  }) as any
  await s.deleteSelected(askOk)
  check('确认后选中的两条都被删除', [s.filtered.value.some((r) => r.id === 'h1'), s.filtered.value.some((r) => r.id === 'h4')], [false, false])
  check('宿主侧同步删除', items.some((it) => it.id === 'h1' || it.id === 'h4'), false)
  check('删除后清空选区', s.selectedCount.value, 0)

  const beforeAsk = askCalls
  s.toggleSelect(byId('h3'))
  await s.deleteSelected(askOk)
  check('单条删除不弹确认', askCalls, beforeAsk)
  check('单条已删除', s.filtered.value.some((r) => r.id === 'h3'), false)
  check('单条删除后选区也清空', s.selectedCount.value, 0)
}

s.stopWatching()

console.log(`\n结果：${pass} 通过 / ${fail} 失败\n`)
if (fail > 0) process.exitCode = 1
