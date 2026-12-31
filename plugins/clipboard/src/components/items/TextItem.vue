<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { createCodeSegment, createTextPreview } from '@/utils/textPreview'

const props = defineProps({
  item: { type: Object, required: true },
  isCode: { type: Boolean, default: false },
  wrap: { type: Boolean, default: false },
  isExpanded: { type: Boolean, default: false }
})
const emit = defineEmits(['toggle-expand'])
const text = computed(() => props.item.content ?? props.item.preview ?? '')
const preview = computed(() => createTextPreview(text.value))

// 只记下已读各段的起点，不预扫全文或缓存已读正文。
const starts = ref([0])
const start = computed(() => starts.value.at(-1))
const segment = computed(() => createCodeSegment(text.value, start.value))
const end = computed(() => start.value + segment.value.length)
const hasNext = computed(() => end.value < text.value.length)
const hasPrevious = computed(() => starts.value.length > 1)
const paged = computed(() => hasPrevious.value || hasNext.value)
const block = ref(null)

watch([() => props.item, text], () => {
  starts.value = [0]
  if (props.isCode) nextTick(() => block.value?.scrollTo(0, 0))
})
</script>

<template>
  <template v-if="isCode">
    <pre ref="block" :key="start" class="code-block" :class="{ wrap, paged }" tabindex="0" role="region"
      aria-label="代码内容" @keydown.up.stop @keydown.down.stop @keydown.left.stop @keydown.right.stop
    ><code class="preview-text">{{ segment }}</code></pre>
    <div v-if="paged" class="code-pages">
      <p>仅预览部分内容，复制整条将保留全文</p>
      <span role="status">第 {{ starts.length }} 段</span>
      <!-- 到达边界仍保留按钮焦点，避免连续按回车触发列表粘贴。 -->
      <button type="button" :aria-disabled="!hasPrevious" @click="hasPrevious && starts.pop()">上一段</button>
      <button type="button" :aria-disabled="!hasNext" @click="hasNext && starts.push(end)">
        {{ hasNext ? '继续查看' : '已到末段' }}
      </button>
    </div>
  </template>
  <template v-else>
    <p class="preview-text">{{ isExpanded ? text : preview.text }}</p>
    <button v-if="preview.truncated" type="button" class="expand-btn" :aria-expanded="isExpanded"
      @click="emit('toggle-expand')">
      {{ isExpanded ? '收起' : '展开全文' }}
    </button>
  </template>
</template>

<style scoped>
p.preview-text { white-space: pre-wrap; }

.code-block {
  flex: 1;
  min-height: 80px;
  padding: 14px;
  overflow: auto;
  border-radius: 8px;
  background: var(--code-bg);
  color: var(--code-fg);
  font: 14px/22px var(--code-font);
  tab-size: 4;
  white-space: pre;
  user-select: text;
}

code { font: inherit; }
.code-block.wrap { white-space: pre-wrap; overflow-wrap: anywhere; }
.code-block.paged { border-radius: 8px 8px 0 0; }
.code-block::-webkit-scrollbar { height: 8px; width: 8px; }
.code-block::-webkit-scrollbar-thumb { background: var(--code-muted); }

.code-pages {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  padding: 8px 14px;
  border-top: 1px solid rgb(255 255 255 / 12%);
  border-radius: 0 0 8px 8px;
  background: var(--code-bg);
  color: var(--code-muted);
  font-size: 12px;
  user-select: none;
}

.code-pages p { flex-basis: 100%; }
.code-pages span { margin-right: auto; font-variant-numeric: tabular-nums; }
.code-pages button {
  padding: 4px 8px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--code-accent);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.code-pages button[aria-disabled="false"]:hover { background: var(--bg-accent-light); }
.code-pages button[aria-disabled="true"] { color: inherit; font-weight: 400; cursor: default; }
.code-block:focus-visible, .code-pages button:focus-visible {
  outline: 2px solid var(--code-accent);
  outline-offset: -2px;
}
</style>
