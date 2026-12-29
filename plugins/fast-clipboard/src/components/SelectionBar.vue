<script setup lang="ts">
import { computed } from 'vue'
import { useStore } from '../composables/useStore'
import { copyTextOf, isEmbeddableImageSrc } from '../utils/multiCopy'
import { formatByteSize, MAX_RICH_BYTES } from '../utils/copyPlan'
import { resolveImageSrc } from '../utils/image'

/**
 * 列表顶部的模式条（固定 38px 高，常驻不消失）：
 *   - 普通模式：只提示快捷键，高度占位，进入/退出多选时列表不会上下跳；
 *   - 多选模式：切换为操作条，展示已选条数、内容摘要、体积提示与
 *     全选 / 取消 / 复制 三个动作（超过富文本上限时复制按钮禁用并说明原因）。
 */
const store = useStore()

const summaryHint = computed(() => {
  let text = 0
  let image = 0
  let skipped = 0
  for (const r of store.selectedRecords.value) {
    if (r.kind === 'image') {
      if (isEmbeddableImageSrc(resolveImageSrc(r.content))) image++
      else skipped++
    } else if (copyTextOf(r) !== null) {
      text++
    } else {
      skipped++
    }
  }
  const parts: string[] = []
  if (text > 0) parts.push(`文字 ${text}`)
  if (image > 0) parts.push(`图片 ${image}`)
  if (skipped > 0) parts.push(`跳过 ${skipped}`)
  return parts.join(' · ')
})

/** 选中内容体积（只在有可复制内容时提示；超限时由 .sel-size.over 标红） */
const sizeHint = computed(() => {
  if (summaryHint.value === '') return ''
  return `约 ${formatByteSize(store.selectionBytes.value)}`
})

const copyTitle = computed(() =>
  store.selectionOverLimit.value
    ? `所选图片合计约 ${formatByteSize(store.selectionBytes.value)}，超过 ${formatByteSize(MAX_RICH_BYTES)} 上限，请分批复制`
    : '复制所选并退出（Ctrl+Enter）'
)
</script>

<template>
  <!-- 外侧固定高度：无论普通提示还是操作条，占位一致 -->
  <div class="modebar">
    <div v-if="store.selectionActive.value" class="selbar" role="toolbar" aria-label="多选操作">
      <span class="sel-count">已选 {{ store.selectedCount.value }} 条</span>
      <span v-if="summaryHint" class="sel-hint">{{ summaryHint }}</span>
      <span
        v-if="sizeHint"
        class="sel-size"
        :class="{ over: store.selectionOverLimit.value }"
      >{{ sizeHint }}</span>

      <span class="spacer" />

      <span class="sel-tip">Ctrl 点选 · Shift 连选 · Delete 删除</span>
      <button class="sel-btn" title="全选当前列表（Ctrl+A）" @click="store.selectAllVisible()">
        {{ store.allVisibleSelected.value ? '取消全选' : '全选' }}
      </button>
      <button class="sel-btn" title="取消选择（Esc）" @click="store.clearSelection()">
        取消
      </button>
      <button
        class="sel-btn primary"
        :disabled="store.selectionOverLimit.value"
        :title="copyTitle"
        @click="void store.copySelected()"
      >
        复制 {{ store.selectedCount.value }} 条
      </button>
    </div>
    <div v-else class="modehint">Enter 复制 · Esc 退出 · Ctrl/⌘ 点击多选</div>
  </div>
</template>

<style scoped>
.modebar {
  flex: none;
  height: 38px;
}

.selbar {
  height: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  border-bottom: 1px solid var(--border);
  background: var(--accent-weak);
  color: var(--text);
}

.modehint {
  height: 100%;
  display: flex;
  align-items: center;
  padding: 0 12px;
  border-bottom: 1px solid var(--border);
  font-size: 11.5px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sel-count {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--accent);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.sel-hint {
  font-size: 11.5px;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

.sel-size {
  flex: none;
  font-size: 11px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.sel-size.over {
  color: var(--danger);
  font-weight: 600;
}

.spacer { flex: 1; }

.sel-tip {
  flex: none;
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
}

.sel-btn {
  flex: none;
  height: 26px;
  padding: 0 10px;
  border-radius: 6px;
  font-size: 12px;
  color: var(--text-2);
  border: 1px solid var(--border-strong);
  background: var(--panel);
  transition: background 0.1s, color 0.1s, border-color 0.1s;
}

.sel-btn:hover {
  color: var(--text);
  border-color: var(--accent);
}

.sel-btn.primary {
  color: #fff;
  background: var(--accent);
  border-color: var(--accent);
  font-weight: 500;
}

.sel-btn.primary:hover:not(:disabled) {
  color: #fff;
  filter: brightness(1.06);
}

.sel-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  filter: none;
}
</style>
