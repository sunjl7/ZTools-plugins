/**
 * 复制计划（utils/copyPlan）与图片缓存 LRU 的纯函数测试（WP7 从 check-multi 拆出）。
 *   node --experimental-strip-types --import ./design/ts-register.mjs design/check-copyplan.mts
 *
 * 覆盖：单条按内容写载荷 / 多条纯文字 / 多条含图片（顺序与统计）/ 体积估算 /
 * 24MB 上限与可注入小上限 / MB 文案 / 图片缓存 LRU 上限与命中刷新。
 */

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

const rec = (id: string, kind: string, content: string, extra: Record<string, unknown> = {}) => ({
  id,
  kind,
  rawType: kind,
  content,
  createdAt: 0,
  raw: null,
  ...extra
})

const {
  buildCopyPlan,
  contentPayload,
  isRealImageData,
  estimateCopyBytes,
  utf8Length,
  formatByteSize,
  MAX_RICH_BYTES
} = await import('../src/utils/copyPlan.ts')

console.log('--- 单条记录：按内容写的载荷 ---')
{
  const p = buildCopyPlan([rec('1', 'text', 'hello')], () => null)
  check('mode=single', p.mode, 'single')
  check('给出按内容写载荷', p.single, { type: 'text', content: 'hello' })
  check('text 同步给出原文', p.text, 'hello')
  check('单条不生成富文本也不带块', [p.html, p.blocks.length, p.textCount, p.imageCount, p.overLimit], ['', 0, 0, 0, false])
}
{
  const img = buildCopyPlan([rec('1', 'image', '[图片] 过大未保存')], () => null)
  check('占位图片单条载荷为空（由调用方走 id 兜底）', img.single, null)
  const real = buildCopyPlan([rec('1', 'image', 'data:image/png;base64,AAA')], () => null)
  check('真实图片单条载荷是 image', real.single, { type: 'image', content: 'data:image/png;base64,AAA' })
  const file = buildCopyPlan([rec('1', 'file', 'C:/a.txt', { files: ['C:/a.txt'] })], () => null)
  check('单条文件载荷是路径列表', file.single, { type: 'file', content: ['C:/a.txt'] })
  {
    // 回归：响应式记录里的 files 是 Vue Proxy，载荷必须是普通数组（否则宿主 IPC 抛 DataCloneError）
    const { reactive, isProxy } = await import('@vue/reactivity')
    const reactiveFiles = reactive(['C:/x.txt', 'C:/y.txt'])
    const p = buildCopyPlan(
      [rec('1', 'file', 'C:/x.txt', { files: reactiveFiles as unknown as string[] })],
      () => null
    )
    check('文件载荷复制成普通数组（非 Proxy）', isProxy((p.single?.content as unknown) ?? null), false)
    check('文件路径内容保持完整', p.single, { type: 'file', content: ['C:/x.txt', 'C:/y.txt'] })
  }
  const fileNoList = buildCopyPlan([rec('1', 'file', '', {})], () => null)
  check('文件缺少路径列表 → 载荷为空', fileNoList.single, null)
}
check('isRealImageData：dataURL / 长 base64 / 图片路径为真', [
  isRealImageData('data:image/png;base64,AAA'),
  isRealImageData('A'.repeat(300)),
  isRealImageData('C:/a/b.png'),
  isRealImageData(''),
  isRealImageData('[图片] 过大未保存')
], [true, true, true, false, false])
check('contentPayload 对空文本返回 null', contentPayload(rec('1', 'text', '')), null)

console.log('\n--- 多条记录：纯文字 / 富文本 / 顺序 ---')
{
  const p = buildCopyPlan([rec('1', 'text', 'a'), rec('2', 'text', 'b')], () => null)
  check('多条纯文字 mode=text 并用换行连接', [p.mode, p.text, p.imageCount], ['text', 'a\nb', 0])
  check('纯文字也生成 HTML 容器（仅作结构，不用于写入）', typeof p.html === 'string' && p.html.includes('a'), true)
  check('纯文字也带 blocks（供顺序核对）', p.blocks.map((b) => b.type), ['text', 'text'])
  check('空列表返回空计划', buildCopyPlan([], () => null), {
    mode: 'single', blocks: [], text: '', html: '', textCount: 0, imageCount: 0,
    skipped: 0, skippedKinds: [], bytes: 0, overLimit: false, single: null
  })
}
{
  const resolver = (r: { content: string }) => r.content
  const imgs = [
    rec('1', 'image', 'data:image/png;base64,AAAA'),
    rec('2', 'text', 'x'),
    rec('3', 'image', 'data:image/png;base64,BBBB')
  ]
  const rich = buildCopyPlan(imgs, resolver)
  check('含图片 mode=rich 且保留顺序', [rich.mode, rich.textCount, rich.imageCount, rich.blocks.map((b) => b.type)], [
    'rich',
    1,
    2,
    ['image', 'text', 'image']
  ])
  check('富文本里图片顺序与输入一致', rich.html.indexOf('AAAA') < rich.html.indexOf('BBBB'), true)
  check('取不到数据的图片计入跳过', buildCopyPlan([rec('9', 'image', '占位')], resolver).imageCount, 0)
}

console.log('\n--- 体积估算与 24MB 上限 ---')
{
  const resolver = (r: { content: string }) => r.content
  const imgs = [
    rec('1', 'image', 'data:image/png;base64,AAAA'),
    rec('2', 'text', 'x'),
    rec('3', 'image', 'data:image/png;base64,BBBB')
  ]
  check('默认上限是 24MB', MAX_RICH_BYTES, 24 * 1024 * 1024)
  check('超过注入的小上限 → overLimit', buildCopyPlan(imgs, resolver, 100).overLimit, true)
  check('未超限 → overLimit=false', buildCopyPlan(imgs, resolver).overLimit, false)
  check('纯文字不受富文本上限影响', buildCopyPlan([rec('1', 'text', 'x'), rec('2', 'text', 'y')], () => null, 1).overLimit, false)
  check('估算只统计可嵌入图片', estimateCopyBytes(imgs, resolver).imageCount, 2)
  check('估算随内容增长', estimateCopyBytes(imgs, resolver).bytes > 100, true)
  check('MB 文案一位小数', formatByteSize(24 * 1024 * 1024), '24.0 MB')
  check('UTF-8 字节数：ASCII / 汉字 / emoji', [utf8Length('abc'), utf8Length('汉字'), utf8Length('😀')], [3, 6, 4])
  check('估算忽略解析器抛错的记录（不崩）', estimateCopyBytes(imgs, () => { throw new Error('boom') }).imageCount, 0)
}

console.log('\n--- 图片缓存 LRU 上限 ---')
{
  const { resolveImageSrc, clearImageCache, imageCacheSize, IMAGE_CACHE_MAX } = await import(
    '../src/utils/image.ts'
  )
  check('缓存上限是 80 条', IMAGE_CACHE_MAX, 80)
  clearImageCache()
  check('清空后为 0', imageCacheSize(), 0)
  for (let i = 0; i < IMAGE_CACHE_MAX + 5; i++) resolveImageSrc(`C:/tmp/lru-${i}.png`)
  check('写入超过上限后条目数被截断', imageCacheSize(), IMAGE_CACHE_MAX)
  resolveImageSrc(`C:/tmp/lru-${IMAGE_CACHE_MAX + 4}.png`)
  check('命中缓存不再增加条目', imageCacheSize(), IMAGE_CACHE_MAX)
  resolveImageSrc('')
  resolveImageSrc('data:image/png;base64,AAA')
  check('data URL 与空串不进缓存', imageCacheSize(), IMAGE_CACHE_MAX)
  clearImageCache()
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败\n`)
if (fail > 0) process.exitCode = 1
