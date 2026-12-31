import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

test('preload 无需页面事件即可提供工具和偏好，仅过滤当前窗口的宿主输入日志', async t => {
  const previous = globalThis.window
  t.after(() => {
    if (previous === undefined) delete globalThis.window
    else globalThis.window = previous
  })
  const logs = []
  const tools = new Map()
  const record = { id: 5, type: 'text', content: '私密正文', timestamp: 100 }
  globalThis.window = {
    console: { log: (...args) => logs.push(args) },
    ztools: {
      dbStorage: { getItem: () => null },
      registerTool: (name, callback) => tools.set(name, callback),
      clipboard: { getHistory: async (page, size, keyword) => {
        assert.deepEqual([page, size, keyword], [1, 100, '私密关键词'])
        return { items: [record], total: 1 }
      } }
    }
  }
  createRequire(import.meta.url)('../src-ztools/preload/preload.js')
  const result = await tools.get('search_history')({ query: ' 私密关键词 ' })
  assert.equal(result.items[0].text, record.content)
  assert.deepEqual(window.clipboardActionPreferences.read(), { doubleClick: 'paste', enter: 'paste' })
  assert.deepEqual(window.clipboardViewPreferences.read(), { layout: 'compact', hoverPreview: false, splitPercent: 40 })
  const logo = fileURLToPath(new URL('../src-ztools/logo.png', import.meta.url))
  assert.equal(await window.clipboardImageSize(logo), (await stat(logo)).size)
  assert.equal(await window.clipboardImageSize(logo + '.missing.png'), undefined)
  assert.equal(await window.clipboardImageSize(fileURLToPath(import.meta.url)), undefined)
  assert.deepEqual(window.clipboardHistoryPreferences.readRules(), { days: 0, limit: 0 })
  window.console.log('插件进入参数:', { payload: '私密正文', path: '/私密路径' })
  window.console.log('子输入框变化:', { text: '私密关键词' })
  window.console.log('插件设置子输入框值:', '私密关键词')
  window.console.log('普通日志', { count: 1 })
  assert.deepEqual(logs, [
    ['插件进入参数:'], ['子输入框变化:'], ['插件设置子输入框值:'], ['普通日志', { count: 1 }]
  ])
})
