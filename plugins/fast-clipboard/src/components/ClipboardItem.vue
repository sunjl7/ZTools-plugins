<script setup lang="ts">
import { computed } from 'vue'
import type { ClipboardRecord } from '../types'
import { KIND_META, previewText, relTime, recordMeta, colorSwatchOf, webUrlOf } from '../utils/format'
import CardShell from './CardShell.vue'
import CardOps from './CardOps.vue'

const props = defineProps<{
  record: ClipboardRecord
  selected: boolean
  starred: boolean
  /** 多选模式：是否已勾选 */
  checked: boolean
}>()

const emit = defineEmits<{
  /** 整行点击：带鼠标事件，供上层判断 Ctrl/Shift 多选 */
  copy: [e: MouseEvent]
  star: []
  remove: []
  /** 在浏览器里打开（仅当内容是一个 http(s) 网址时才有这个入口） */
  open: []
  /** 切换多选勾选（不触发复制） */
  toggle: []
}>()

/**
 * 可打开的网址；不是网址时为空 —— 按钮随之不渲染。
 * 按"内容"而不是按 kind 判断：宿主的分类不一定准（同一段 URL 可能被归成文本），
 * 而用户看到的是内容本身。
 */
const linkUrl = computed(() => webUrlOf(props.record.content))

const meta = computed(() => KIND_META[props.record.kind])
const time = computed(() => relTime(props.record.createdAt))
const sub = computed(() => recordMeta(props.record))

// 文件记录已由 FileCard 承载（要显示路径 + 定位），这里只处理文本类
const preview = computed(() => {
  const r = props.record
  if (r.kind === 'color') return r.content.trim()
  return previewText(r.content)
})

const colorSwatch = computed(() => colorSwatchOf(props.record.content))
</script>

<template>
  <CardShell
    root-class="item"
    :selected="selected"
    :checked="checked"
    @copy="(e) => emit('copy', e)"
    @toggle="emit('toggle')"
  >
    <!-- 左：类型标识（PNG 卡片图标，与侧栏同一套素材） -->
    <template #lead>
      <div class="lead">
        <span
          v-if="colorSwatch"
          class="swatch"
          :style="{ background: colorSwatch }"
        />
        <img v-else class="type-icon" :src="meta.icon" :alt="meta.label" draggable="false" />
      </div>
    </template>

    <!-- 中：内容 -->
    <div class="body">
      <div class="title" :title="preview">{{ preview }}</div>
      <div class="sub">
        <span class="kind-tag" :style="{ color: meta.color }">{{ meta.label }}</span>
        <template v-if="sub">
          <span class="dot">·</span>
          <span>{{ sub }}</span>
        </template>
      </div>
    </div>

    <!-- 右：时间 + 操作（打开链接由 CardOps 按 linkUrl 条件渲染） -->
    <div class="tail">
      <span class="time">{{ time }}</span>
      <CardOps
        :starred="starred"
        :open="!!linkUrl"
        @open="emit('open')"
        @star="emit('star')"
        @remove="emit('remove')"
      />
    </div>
  </CardShell>
</template>

<style scoped>
.item {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 100%;
  padding: 0 14px 0 12px;
  border-radius: var(--radius);
  cursor: pointer;
  transition: background 0.1s;
  outline: none;
}

.item:hover { background: var(--hover); }
.item.sel { background: var(--accent-weak); }
/* 已勾选：整行加主色描边，与仅作为光标的 .sel 区分开 */
.item.picked {
  background: var(--accent-weak);
  box-shadow: inset 0 0 0 1.5px var(--accent);
}

/* hover / 选中时显示操作按钮（CardOps 读取这个变量） */
.item:hover,
.item.sel { --ops-opacity: 1; }

.lead {
  width: 24px;
  height: 24px;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 7px;
  background: var(--bg);
}

/* 类型图标用 PNG 素材（透明底彩色字形），与侧栏分类同一套；20px 的由来见 Sidebar 的 .cat-icon */
.type-icon {
  width: 20px;
  height: 20px;
  display: block;
  object-fit: contain;
}

.swatch {
  width: 18px;
  height: 18px;
  border-radius: 5px;
  border: 1px solid var(--border-strong);
}

.body { flex: 1; min-width: 0; }

.title {
  font-size: 13px;
  line-height: 1.45;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sub {
  margin-top: 3px;
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
}

.kind-tag { font-weight: 500; }
.dot { opacity: 0.5; }

.tail {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
  height: 100%;
}

.time {
  font-size: 11.5px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
</style>
