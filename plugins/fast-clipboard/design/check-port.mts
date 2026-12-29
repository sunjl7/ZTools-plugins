/**
 * 剪贴板网关（services/clipboardPort）行为测试（WP7 新增纯逻辑套件）。
 *
 * 网关把 window / document / sleep / notify 都做成可注入 env，
 * 这里不依赖真实 Electron，直接验证：
 *   写入语义（text/image/file/id）、富文本通道能力、写入→隐藏→等待窗口隐藏→模拟粘贴的时序、
 *   粘贴失败时找回窗口并提示、各种缺失/失败分支的返回值。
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

const {
  hasRichChannel,
  writeText,
  writeImage,
  writeFile,
  writeNative,
  writeById,
  waitWindowHidden,
  pasteOut,
  writeRich,
  PASTE_POLL_STEP_MS,
  PASTE_POLL_TRIES
} = await import('../src/services/clipboardPort.ts')

interface Recorder {
  writeContent: Array<{ data: { type: string; content: unknown }; paste: boolean | undefined }>
  write: Array<{ id: string; paste: boolean | undefined }>
  rich: Array<{ html: string; text: string }>
  hide: number
  show: number
  taps: Array<{ key: string; mods: string[] }>
  sleeps: number[]
  notes: string[]
}

function harness(opts: {
  contentOk?: boolean
  byIdOk?: boolean
  richOk?: boolean
  tapOk?: boolean
  hasChannel?: boolean
  hasShow?: boolean
  platform?: string
  doc?: unknown
  docHidden?: { get: () => boolean } | null
} = {}) {
  const r: Recorder = { writeContent: [], write: [], rich: [], hide: 0, show: 0, taps: [], sleeps: [], notes: [] }
  const ztools: Record<string, unknown> = {
    clipboard: {
      writeContent: async (data: { type: string; content: unknown }, paste?: boolean) => {
        r.writeContent.push({ data, paste })
        return { success: opts.contentOk !== false }
      },
      write: async (id: string, paste?: boolean) => {
        r.write.push({ id, paste })
        return { success: opts.byIdOk !== false }
      }
    },
    hideMainWindow: async () => {
      r.hide++
      return true
    },
    simulateKeyboardTap: (key: string, ...mods: string[]) => {
      r.taps.push({ key, mods })
      return opts.tapOk !== false
    }
  }
  if (opts.hasShow !== false) {
    ztools.showMainWindow = async () => {
      r.show++
      return true
    }
  }
  const services = opts.hasChannel === false
    ? {}
    : {
        writeRichClipboard: (p: { html: string; text: string }) => {
          r.rich.push(p)
          return opts.richOk !== false
        }
      }
  let doc: unknown = null
  if (opts.docHidden) {
    const getter = opts.docHidden.get
    doc = {
      get hidden() {
        return getter()
      },
      hasFocus: () => true
    }
  } else if (opts.doc !== undefined) {
    doc = opts.doc
  }
  const env = {
    ztools,
    services,
    doc,
    platform: opts.platform ?? 'Win32',
    sleep: async (ms: number) => {
      r.sleeps.push(ms)
    },
    notify: (m: string) => r.notes.push(m)
  }
  return { r, env }
}

console.log('--- 富文本通道能力 ---')
check('没有 services → 不可用', hasRichChannel({ services: undefined, doc: null }), false)
check('services 存在但无 writeRichClipboard → 不可用', hasRichChannel({ services: {}, doc: null }), false)
check('有 writeRichClipboard → 可用', hasRichChannel({ services: { writeRichClipboard: () => true }, doc: null }), true)

console.log('\n--- 原生写入：text / image / file ---')
{
  const { r, env } = harness()
  check('writeText 成功', await writeText('你好', true, env), true)
  check('传的是 text 类型与原内容', r.writeContent[0], { data: { type: 'text', content: '你好' }, paste: true })
  await writeImage('data:image/png;base64,AA', false, env)
  check('writeImage 传 image 且透传 paste=false', r.writeContent[1], { data: { type: 'image', content: 'data:image/png;base64,AA' }, paste: false })
  await writeFile(['C:/a.txt', 'C:/b.txt'], true, env)
  check('writeFile 传文件路径列表', r.writeContent[2].data, { type: 'file', content: ['C:/a.txt', 'C:/b.txt'] })
  check('未指定 paste 时默认 true', (await writeNative('text', 'x', undefined, env), r.writeContent[3].paste), true)
}
console.log('\n--- IPC 克隆边界：响应式数组必须先拆成普通值（回归：An object could not be cloned.）---')
{
  const { reactive, isProxy } = await import('@vue/reactivity')
  const received: Array<{ type: string; content: unknown }> = []
  const env = {
    ztools: {
      clipboard: {
        // 模拟真实宿主：宿主 preload 经 ipcRenderer.invoke 传参，会做结构化克隆
        writeContent: async (data: { type: string; content: unknown }) => {
          received.push(structuredClone(data))
          return { success: true }
        }
      }
    },
    services: {},
    doc: null
  }
  const files = reactive(['C:/a.txt', 'C:/b.txt'])
  check('先确认根因：Proxy 数组无法结构化克隆', (() => {
    try {
      structuredClone(files)
      return false
    } catch (e) {
      return e instanceof Error && e.name === 'DataCloneError'
    }
  })(), true)
  check('网关写入成功（不把 Proxy 交给宿主）', await writeNative('file', files as unknown as string[], true, env), true)
  check('宿主收到的是普通数组且内容完整', [received.length, received[0], isProxy(received[0].content)], [
    1,
    { type: 'file', content: ['C:/a.txt', 'C:/b.txt'] },
    false
  ])
}
{
  const { env } = harness({ contentOk: false })
  check('宿主返回 success:false → false', await writeText('x', true, env), false)
  const noClip = { ztools: {}, services: {}, doc: null }
  check('缺少 clipboard.writeContent → false', await writeText('x', true, noClip), false)
}
{
  const { r, env } = harness({ byIdOk: false })
  check('按 id 写：失败返回 false', await writeById('h1', true, env), false)
  check('按 id 写：调用参数正确', r.write[0], { id: 'h1', paste: true })
  const okHarness = harness()
  check('按 id 写：成功返回 true', await writeById('h2', false, okHarness.env), true)
  check('缺少 clipboard.write → false', await writeById('h1', true, { ztools: {}, services: {}, doc: null }), false)
}

console.log('\n--- 等待窗口隐藏：轮询而非固定延时 ---')
check('轮询步长与次数上限', [PASTE_POLL_STEP_MS, PASTE_POLL_TRIES], [48, 5])
{
  const { r, env } = harness()
  await waitWindowHidden(env)
  check('没有 document（纯 Node 单测）→ 不等待', r.sleeps, [])
}
{
  const { r, env } = harness({ docHidden: { get: () => true } })
  await waitWindowHidden(env)
  check('document 已经 hidden → 立即返回', r.sleeps, [])
}
{
  const { r, env } = harness({ doc: { hidden: false, hasFocus: () => false } })
  await waitWindowHidden(env)
  check('未 hidden 但已失焦 → 立即返回', r.sleeps, [])
}
{
  let hidden = false
  const { r, env } = harness({ docHidden: { get: () => hidden } })
  // 第二次轮询后窗口才真正隐藏
  const originalSleep = env.sleep
  env.sleep = async (ms: number) => {
    await originalSleep(ms)
    if (r.sleeps.length >= 2) hidden = true
  }
  await waitWindowHidden(env)
  check('窗口在第 2 次轮询时隐藏 → 只等 2 步', r.sleeps, [48, 48])
}
{
  const { r, env } = harness({ doc: { hidden: false, hasFocus: () => true } })
  await waitWindowHidden(env)
  check('一直没隐藏 → 最多轮询 5 次不无限等', r.sleeps.length, PASTE_POLL_TRIES)
}

console.log('\n--- 富文本写入与粘贴时序 ---')
{
  const { r, env } = harness({ hasChannel: false })
  check('通道缺失 → written=false / pasted=false', await writeRich('<b>x</b>', 'x', env), { written: false, pasted: false })
  check('通道缺失不隐藏窗口、不按键', [r.hide, r.taps.length], [0, 0])
}
{
  const { r, env } = harness({ richOk: false })
  check('写入失败 → written=false / pasted=false', await writeRich('<b>x</b>', 'x', env), { written: false, pasted: false })
  check('写入失败不进入粘贴时序', [r.hide, r.sleeps.length, r.taps.length], [0, 0, 0])
  check('写入失败也不提示（调用方会 toast 失败）', r.notes, [])
}
{
  let hidden = false
  const { r, env } = harness({ docHidden: { get: () => hidden } })
  const baseSleep = env.sleep
  env.sleep = async (ms: number) => {
    await baseSleep(ms)
    hidden = true
  }
  const res = await writeRich('<div>a</div>', 'a', env)
  check('成功：written=true / pasted=true', res, { written: true, pasted: true })
  check('payload 原样带 html 与 text（空 text 也保留字段）', r.rich[0], { html: '<div>a</div>', text: 'a' })
  check('先隐藏窗口再模拟粘贴', [r.hide, r.taps.length], [1, 1])
  check('Windows 下模拟 Ctrl+V', r.taps[0], { key: 'v', mods: ['ctrl'] })
  check('等待窗口隐藏后才按键（1 步）', r.sleeps, [48])
  check('成功不弹任何提示', r.notes, [])
}
{
  const { r, env } = harness({ platform: 'MacIntel' })
  await writeRich('<b>m</b>', 'm', env)
  check('macOS 下模拟 ⌘+V', r.taps[0], { key: 'v', mods: ['meta'] })
}
{
  const { r, env } = harness({ doc: { hidden: false, hasFocus: () => true }, tapOk: false })
  const res = await writeRich('<b>x</b>', 'x', env)
  check('粘贴失败：内容已写入，但 pasted=false', res, { written: true, pasted: false })
  check('粘贴失败：把窗口找回来', r.show, 1)
  check('粘贴失败：提示手动 Ctrl+V', r.notes.length === 1 && r.notes[0].includes('Ctrl+V'), true)
}
{
  const { r, env } = harness({ doc: { hidden: false, hasFocus: () => true }, tapOk: false, hasShow: false })
  const res = await writeRich('<b>x</b>', 'x', env)
  check('宿主没有 showMainWindow：仍返回 written=true / pasted=false', res, { written: true, pasted: false })
  check('找不回窗口就不弹无法看到的提示', r.notes, [])
}
{
  const { r, env } = harness({ doc: null })
  const res = await pasteOut(env)
  check('没有 document：跳过等待直接按键', [res, r.sleeps.length, r.taps.length], [true, 0, 1])
  check('没有 ztools → 粘贴失败', await pasteOut({ ztools: undefined, doc: null }), false)
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败\n`)
if (fail > 0) process.exitCode = 1
