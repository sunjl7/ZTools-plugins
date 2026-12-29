<script setup lang="ts">
/**
 * 多选勾选框。
 *
 * 独立成组件是为了让四种卡片（文本/代码/文件/图片）共用同一套外观与点击语义：
 * 点击只切换勾选、**不冒泡**到卡片的"整行复制"，避免勾选时误复制并退出插件。
 */
defineProps<{
  checked: boolean
  /** 叠在图片等有色背景上：未勾选时用半透明深底 + 白描边保证看得清 */
  overlay?: boolean
  /** 读屏用的说明（默认按勾选状态生成） */
  label?: string
}>()

const emit = defineEmits<{ toggle: [] }>()
</script>

<template>
  <button
    type="button"
    class="pick"
    :class="{ on: checked, overlay }"
    role="checkbox"
    :aria-checked="checked"
    :aria-label="label ?? (checked ? '取消选中该记录' : '选中该记录')"
    :title="checked ? '取消选中' : '选中（Ctrl 点击多选 / Shift 区间选择）'"
    @click.stop="emit('toggle')"
  >
    <svg
      v-if="checked"
      class="pick-check"
      viewBox="0 0 24 24"
      fill="none"
      stroke-width="3"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" />
    </svg>
  </button>
</template>

<style scoped>
.pick {
  width: 18px;
  height: 18px;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  /* 未选中也带一点底色，在图片/代码暗块上不会"消失" */
  background: var(--panel);
  border: 1.5px solid var(--border-strong);
  border-radius: 5px;
  color: #fff;
  transition: background 0.1s, border-color 0.1s, box-shadow 0.1s;
}

.pick:hover {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-weak);
}

.pick.on {
  background: var(--accent);
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-weak);
}

.pick.overlay {
  background: rgba(0, 0, 0, 0.45);
  border-color: rgba(255, 255, 255, 0.85);
  backdrop-filter: blur(4px);
}

.pick.overlay:hover {
  border-color: #fff;
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.35);
}

.pick.overlay.on {
  background: var(--accent);
  border-color: var(--accent);
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.35);
}

.pick-check {
  width: 12px;
  height: 12px;
  display: block;
}
</style>
