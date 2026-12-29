<script setup lang="ts">
import SelectBox from './SelectBox.vue'

/**
 * 卡片外壳（四类卡片共用）。
 *
 * 负责所有卡片都会重复的那一层：
 *   - 根节点上的整行点击（带鼠标事件，交给 store 判断复制 / Ctrl / Shift 多选）
 *   - 选中态（sel）与已勾选态（picked）类名
 *   - 多选勾选框（SelectBox）及"点击只切换勾选、不冒泡到整行复制"
 *
 * 各卡片自己的排版（高度、内边距、圆角、hover 背景等）仍写在卡片 scoped CSS 里，
 * 通过 rootClass 指定根类名（item / ccard / fcard / card）——
 * Vue 的 scoped CSS 作用于子组件根节点，所以这些样式照常命中。
 */
defineProps<{
  /** 根节点类名：item / ccard / fcard / card */
  rootClass: string
  selected: boolean
  checked: boolean
  /** 勾选框叠在图片等有色背景上（SelectBox overlay 模式，固定在左上角） */
  overlay?: boolean
}>()

const emit = defineEmits<{
  /** 整行点击：带鼠标事件，供上层判断 Ctrl/Shift 多选 */
  copy: [e: MouseEvent]
  /** 切换多选勾选（不触发复制） */
  toggle: []
}>()
</script>

<template>
  <div
    :class="[rootClass, { sel: selected, picked: checked }]"
    @click="emit('copy', $event)"
    @dblclick.prevent
  >
    <!-- 多选勾选框：点击只切换勾选，不触发整行复制 -->
    <SelectBox class="pick-row" :overlay="overlay" :checked="checked" @toggle="emit('toggle')" />
    <slot name="lead" />
    <slot />
  </div>
</template>

<style scoped>
/* 行卡片里勾选框在 flex 中垂直居中（代码卡是 stretch 布局，需要显式居中） */
.pick-row { align-self: center; }

/* 图片卡：勾选框永远可见，叠在左上角（不能像操作按钮那样 hover 才出现） */
.pick-row.overlay {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 2;
}
</style>
