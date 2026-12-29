import { computed, reactive, ref } from 'vue'
import { api, prefsStore } from '../api'
import type { Category, ClipboardRecord } from '../types'
import { IMG_SCALES, IMG_SCALE_ORDER, type ImgScale } from '../utils/layout'
import {
  favorites,
  favIds,
  favKey,
  favoriteRecords,
  setRecountHook
} from './useFavorites'

/**
 * 历史数据核心（WP5 从 useStore 拆出）。
 *
 * 负责：单例状态、过滤与计数、加载/补全/翻页、搜索词（本地即时过滤 + 远端防抖补充）、
 * 分类切换与翻页找记录、图片密度。实时同步与窗口唤醒见 useDataSync，
 * 记录增删见 useRecordOps，多选见 useSelection，复制见 useCopy。
 */

const PAGE_SIZE = 60
const SEARCH_DEBOUNCE = 100

/**
 * 首屏之后后台多拉一段历史，用来把分类计数算准、并让分类过滤能看到更多记录。
 * 宿主每次 getHistory 都是"全量取出再切片"，所以一次取 500 条和取 60 条的
 * 成本几乎一样 —— 分页大小在这里不是成本项，IPC 序列化才是。
 */
const HYDRATE_SIZE = 500

/** 切到某个分类但已加载数据里一条都没有时，最多再往后翻几页把它找出来 */
const CAT_SCAN_PAGES = 10

/* ------------------------------------------------------------------ */
/* 单例状态                                                            */
/* ------------------------------------------------------------------ */

const records = ref<ClipboardRecord[]>([])
const activeCat = ref<Category>('all')
const query = ref('')
const selectedIndex = ref(0)
const page = ref(0)
const hasMore = ref(false)
const loading = ref(false)
const remoteSearching = ref(false)
/** 宿主侧历史总数（不受本地加载了几页影响，用于"全部"的计数） */
const totalCount = ref(0)
/** 后台补全历史中 */
const hydrating = ref(false)
/**
 * 远端搜索结果。
 * 必须与 records 分开存放：搜索命中的往往是靠后的历史，一旦并入 records，
 * 清空搜索词后它们会永久留在列表里、并把侧栏计数顶高。
 */
const remoteResults = ref<ClipboardRecord[]>([])
/** 宿主子输入框是否注册成功（失败时页面显示自带搜索框兜底） */
const subInputReady = ref(false)
/** 让页面内搜索框聚焦的计数器（宿主子输入框不可用时用它接手，自增即触发一次聚焦） */
const searchFocusTick = ref(0)

/* 图片行显示密度（持久化，默认标准） */
const imgScale = ref<ImgScale>(loadImgScale())
const imgScaleLabel = computed(() => IMG_SCALES[imgScale.value].label)

function loadImgScale(): ImgScale {
  const v = prefsStore.get('imgScale', 'md')
  return (IMG_SCALE_ORDER as readonly string[]).includes(v) ? (v as ImgScale) : 'md'
}

/* ------------------------------------------------------------------ */
/* 过滤                                                                */
/* ------------------------------------------------------------------ */

function matchCat(r: ClipboardRecord): boolean {
  if (activeCat.value === 'all') return true
  if (activeCat.value === 'star') return favIds.value.has(favKey(r))
  return r.kind === activeCat.value
}

/**
 * 关键词匹配。口径与宿主 clipboardManager.search 保持一致：
 * 宿主匹配 content / files[].name / preview 三处，本地若只匹配 content，
 * 会出现"宿主搜得到、界面过滤掉"或反之的错乱。
 */
function matchQuery(r: ClipboardRecord): boolean {
  const q = query.value.trim().toLowerCase()
  if (!q) return true
  if (r.kind === 'file' && r.files && r.files.some((f) => f.toLowerCase().includes(q))) {
    return true
  }
  // 图片记录的 content 可能是整段 data URL / base64，拿它做文本匹配会误命中
  const c = r.content
  if (!(/^data:/i.test(c) && c.length > 256) && c.toLowerCase().includes(q)) return true
  if (r.preview?.toLowerCase().includes(q)) return true
  if (r.appName?.toLowerCase().includes(q)) return true
  return false
}

/**
 * 过滤的数据源：正常是已加载历史；搜索时并入远端搜索结果（按 id 去重）。
 * 远端结果不入 records，所以清空关键词后列表会干净地回到原样。
 */
const source = computed<ClipboardRecord[]>(() => {
  if (remoteResults.value.length === 0) return records.value
  const seen = new Set<string>()
  const out: ClipboardRecord[] = []
  for (const r of remoteResults.value) {
    if (!seen.has(r.id)) {
      seen.add(r.id)
      out.push(r)
    }
  }
  for (const r of records.value) {
    if (!seen.has(r.id)) {
      seen.add(r.id)
      out.push(r)
    }
  }
  return out
})

const filtered = computed<ClipboardRecord[]>(() => {
  if (activeCat.value === 'star') {
    const q = query.value.trim().toLowerCase()
    if (!q) return favoriteRecords.value
    return favoriteRecords.value.filter(matchQuery)
  }
  return source.value.filter((r) => matchCat(r) && matchQuery(r))
})

/**
 * 列表标识：分类或搜索词发生变化 —— 等于"换了一批数据"。
 * 虚拟列表据此把滚动位置拉回顶部；翻页加载时该值不变，滚动位置得以保留。
 */
const listKey = computed(() => `${activeCat.value}|${query.value}`)

const counts = reactive<Record<Category, number>>({
  all: 0, text: 0, link: 0, code: 0, color: 0, image: 0, file: 0, star: 0
})

/**
 * 重算侧栏计数。
 *   all  —— 用宿主总数，而不是"本地已加载条数"：
 *           否则用户会看到"全部 60 条"，但往下滚还能不断加载出新记录。
 *   star —— 收藏数（独立持久化，不受分页影响）
 *   其余 —— 按已加载记录统计，后台补全（hydrate）后会覆盖更大范围
 */
function recount(): void {
  const c: Record<string, number> = {
    all: totalCount.value || records.value.length,
    star: favorites.value.length
  }
  for (const r of records.value) c[r.kind] = (c[r.kind] ?? 0) + 1
  for (const k of Object.keys(counts) as Category[]) {
    counts[k] = c[k] ?? 0
  }
}

// 收藏变化（toggleStar）后由 useFavorites 回调重算计数
setRecountHook(recount)

/* ------------------------------------------------------------------ */
/* 加载                                                                */
/* ------------------------------------------------------------------ */

let loadSeq = 0
let hydrateSeq = 0
/** 已经做过"往后翻页找记录"的分类（见 scanForCat） */
const scannedCats = new Set<Category>()

async function loadFirst(): Promise<void> {
  const seq = ++loadSeq
  loading.value = true
  try {
    const res = await api.getHistory(1, PAGE_SIZE)
    if (seq !== loadSeq) return
    records.value = res.items
    page.value = 1
    hasMore.value = res.hasMore
    totalCount.value = res.total || res.items.length
    selectedIndex.value = 0
    scannedCats.clear()
    recount()
  } finally {
    if (seq === loadSeq) loading.value = false
    // 首屏已出，再去补一段历史（不阻塞渲染）
    if (seq === loadSeq) void hydrate()
  }
}

/**
 * 后台补全：多拉一段历史，把分类计数与分类过滤的覆盖范围从"第一页"扩大。
 * 不做这件事就会出现"侧栏代码 0 条、切进去一片空，但在全部里往下滚又能看到代码"。
 */
async function hydrate(): Promise<void> {
  const seq = ++hydrateSeq
  hydrating.value = true
  try {
    const res = await api.getHistory(1, HYDRATE_SIZE)
    if (seq !== hydrateSeq) return

    const seen = new Set(records.value.map((r) => r.id))
    records.value = records.value.concat(res.items.filter((r) => !seen.has(r.id)))

    totalCount.value = res.total || records.value.length
    hasMore.value = res.hasMore
    // 分页游标跟进到实际数据末尾，否则后续翻页会重复拉取已加载区间
    page.value = Math.max(page.value, Math.ceil(records.value.length / PAGE_SIZE))
    recount()
  } catch {
    /* 补全失败不影响主流程：计数退回按已加载数据统计 */
  } finally {
    if (seq === hydrateSeq) hydrating.value = false
  }
}

async function loadMore(): Promise<void> {
  if (loading.value || !hasMore.value || query.value.trim()) return
  const seq = ++loadSeq
  loading.value = true
  try {
    const res = await api.getHistory(page.value + 1, PAGE_SIZE)
    if (seq !== loadSeq) return
    const seen = new Set(records.value.map((r) => r.id))
    records.value = records.value.concat(res.items.filter((r) => !seen.has(r.id)))
    page.value += 1
    hasMore.value = res.hasMore
    if (res.total) totalCount.value = res.total
    recount()
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

/**
 * 按**记录身份**重新落位，而不是按下标挪数。
 *
 * 列表在用户眼皮底下会变（轮询把新复制的内容插到最前面、远端搜索结果回来、
 * 切换分类），只改下标的话，正盯着的那条会被别人顶掉 —— 回车复制出来就不是
 *   const anchor = 当前选中记录的 id; ...改数据...; restoreSelection(anchor)
 */
function restoreSelection(id: string | null): void {
  if (!id) {
    if (selectedIndex.value >= filtered.value.length) {
      selectedIndex.value = Math.max(0, filtered.value.length - 1)
    }
    return
  }
  const i = filtered.value.findIndex((r) => r.id === id)
  if (i >= 0) selectedIndex.value = i
  else if (selectedIndex.value >= filtered.value.length) {
    selectedIndex.value = Math.max(0, filtered.value.length - 1)
  }
}

/* ------------------------------------------------------------------ */
/* 搜索：本地即时过滤 + 远端防抖补充                                   */
/* ------------------------------------------------------------------ */

let searchTimer: ReturnType<typeof setTimeout> | null = null

function setQuery(q: string): void {
  query.value = q
  selectedIndex.value = 0
  if (searchTimer) clearTimeout(searchTimer)
  const kw = q.trim()
  if (!kw) {
    remoteSearching.value = false
    // 关键词清空 → 远端结果立即退场，列表回到原始历史
    remoteResults.value = []
    if (records.value.length === 0) void loadFirst()
    return
  }
  searchTimer = setTimeout(async () => {
    remoteSearching.value = true
    const anchorId = filtered.value[selectedIndex.value]?.id ?? null
    try {
      const remote = await api.search(kw)
      // 期间用户又改了关键词：丢弃这次过期结果
      if (query.value.trim() !== kw) return
      remoteResults.value = remote
    } catch {
      /* 远端搜索失败不致命：本地已加载历史仍然即时过滤 */
    } finally {
      if (query.value.trim() === kw) {
        // 远端结果是**插在前面的**，回来时按身份落位，
        // 否则等待期间用户挪过光标的话，回车复制的就是另一条了
        restoreSelection(anchorId)
        remoteSearching.value = false
      }
    }
  }, SEARCH_DEBOUNCE)
}

/* ------------------------------------------------------------------ */
/* 分类切换 / 图片密度                                                  */
/* ------------------------------------------------------------------ */

function setCat(cat: Category): void {
  activeCat.value = cat
  selectedIndex.value = 0
  void scanForCat(cat)
}

/**
 * 切到某个具体分类时，如果已加载的数据里一条都没有，就继续往后翻几页把它找出来。
 * 否则会出现"侧栏显示 0 条、切进去是空的，但在全部里往下滚又能看到"的矛盾。
 * 只针对具体类型分类：全部 / 收藏 不需要，搜索状态下翻页另有语义。
 */
async function scanForCat(cat: Category): Promise<void> {
  if (cat === 'all' || cat === 'star' || query.value.trim()) return
  // 扫过一次就够了：某类确实没有记录时，不必每次点它都白翻十几页
  if (scannedCats.has(cat)) return
  for (let i = 0; i < CAT_SCAN_PAGES; i++) {
    if (!hasMore.value) break
    if (records.value.some((r) => r.kind === cat)) break
    const before = page.value
    await loadMore()
    if (page.value === before) break // 页码没推进（并发被抢 / 已到底），避免死循环
  }
  scannedCats.add(cat)
}

/** 图片密度三档循环：标准 → 大图 → 紧凑 */
function cycleImgScale(): void {
  const i = IMG_SCALE_ORDER.indexOf(imgScale.value)
  imgScale.value = IMG_SCALE_ORDER[(i + 1) % IMG_SCALE_ORDER.length]
  prefsStore.set('imgScale', imgScale.value)
}

export {
  PAGE_SIZE,
  records,
  activeCat,
  query,
  selectedIndex,
  page,
  hasMore,
  loading,
  remoteSearching,
  totalCount,
  hydrating,
  remoteResults,
  subInputReady,
  searchFocusTick,
  imgScale,
  imgScaleLabel,
  scannedCats,
  source,
  filtered,
  listKey,
  counts,
  recount,
  loadFirst,
  loadMore,
  restoreSelection,
  setQuery,
  setCat,
  scanForCat,
  cycleImgScale
}
