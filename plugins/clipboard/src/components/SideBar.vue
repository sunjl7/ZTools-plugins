<script setup>
defineProps({
  selectedCount: { type: Number, default: 0 },
  notice: { type: String, default: '' },
  canRefresh: { type: Boolean, default: false },
  cleaning: Boolean,
  writeBlocked: { type: Boolean, default: false },
  split: { type: Boolean, default: false }
})
const emit = defineEmits(['preview', 'copy', 'paste', 'settings', 'clear', 'refresh'])
</script>

<template>
  <footer class="action-bar">
    <span v-if="selectedCount > 1" class="selection-count">已选 {{ selectedCount }} 项</span>
    <span v-else-if="!notice" class="key-hint">↑ ↓ 选择　← → 切换分类</span>
    <span v-if="notice" class="history-notice" role="status">
      <button v-if="canRefresh" type="button" :aria-label="notice" :title="notice" @click="emit('refresh')">
        <span>{{ notice }}</span><span aria-hidden="true">刷新</span>
      </button>
      <template v-else>{{ notice }}</template>
    </span>
    <button v-if="!split" type="button" :disabled="!selectedCount" aria-label="预览" title="预览（空格）"
      class="preview-btn" @click="emit('preview')">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M2 12Q12-4 22 12Q12 28 2 12Z" /><circle cx="12" cy="12" r="3" />
      </svg>
      <span class="key-hint">空格预览</span>
    </button>
    <div class="actions">
      <button type="button" class="settings-btn" aria-label="剪贴板设置" aria-haspopup="dialog"
        title="剪贴板设置" @click="emit('settings')">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M9.7 3h4.6l.5 2.2 1.7 1 2.2-.7 2.3 4-1.7 1.5v2l1.7 1.5-2.3 4-2.2-.7-1.7 1-.5 2.2H9.7l-.5-2.2-1.7-1-2.2.7-2.3-4 1.7-1.5v-2L3 9.5l2.3-4 2.2.7 1.7-1z" />
        </svg>
      </button>
      <button type="button" class="clear-btn" aria-label="按时间清理历史" aria-haspopup="dialog" :disabled="cleaning"
        title="按时间清理历史" @click="emit('clear')">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M6 6v15h12V6M10 10v7m4-7v7" />
        </svg>
      </button>
      <button type="button" class="copy-btn" :disabled="!selectedCount || writeBlocked"
        @keydown.enter="$event.repeat && $event.preventDefault()" @click="emit('copy')">复制</button>
      <button type="button" class="paste-btn" :disabled="!selectedCount || writeBlocked"
        @keydown.enter="$event.repeat && $event.preventDefault()" @click="emit('paste')">粘贴</button>
    </div>
  </footer>
</template>

<style scoped>
.action-bar, .actions, button {
  display: flex;
  align-items: center;
  gap: 6px;
}

.action-bar {
  flex: none;
  padding: 8px 12px;
  border-top: 1px solid var(--border-color);
  color: var(--text-secondary);
  font-size: 12px;
}

.actions { margin-left: auto; }
.selection-count { color: var(--primary-color); font-weight: 600; }
.history-notice {
  display: flex;
  align-items: center;
  min-width: 0;
  height: 32px;
  line-height: 16px;
  color: var(--text-primary);
}
.history-notice button { background: var(--bg-accent-light); color: var(--primary-color); }
.history-notice button span:last-child { display: none; }

button {
  justify-content: center;
  min-width: 32px;
  height: 32px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  font: inherit;
  color: inherit;
  cursor: pointer;
}

svg {
  width: 18px;
  height: 18px;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
  fill: none;
}

button:enabled:hover { background: var(--bg-hover); }
button:disabled { opacity: .5; cursor: default; }
button:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 1px; }
.clear-btn:enabled:hover { color: var(--text-danger); background: var(--bg-danger-light); }

.copy-btn, .paste-btn {
  padding: 0 16px;
  font-size: 14px;
  font-weight: 500;
  border-color: var(--border-color);
  color: var(--text-primary);
}

.paste-btn {
  color: var(--text-white);
  background: var(--primary-color);
  border-color: transparent;
}

.paste-btn:enabled:hover { background: var(--primary-hover); }

@media (max-width: 600px) {
  .key-hint { display: none; }
  .action-bar { padding-inline: 6px; }
  .actions { gap: 3px; }
  .copy-btn, .paste-btn { padding-inline: 8px; }
}

@media (max-width: 420px) {
  .selection-count + .history-notice button span:first-child { display: none; }
  .selection-count + .history-notice button span:last-child { display: inline; }
}
</style>
