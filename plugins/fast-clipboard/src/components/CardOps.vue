<script setup lang="ts">
/**
 * 卡片操作区（收藏 / 删除 + 可选的「打开链接」「预览」）。
 *
 * 四张卡片共用同一份按钮图标、点击不冒泡（@click.stop）与 hover 显隐规则：
 *   - variant="row"（默认）：文本 / 代码 / 文件行内的 24px 图标按钮；
 *   - variant="overlay"：图片卡右上角的 26px 毛玻璃按钮（绝对定位）。
 *
 * 显示由卡片自身的 hover / sel 状态驱动：卡片根节点设置 --ops-opacity，
 * 这里读它（scoped CSS 跨不了组件边界，但 CSS 变量可以继承下来）。
 *
 * 视觉顺序固定为「打开链接 → 预览 → 收藏 → 删除」；
 * previewAfterStar 用于图片卡：预览按钮保持在收藏之后（与旧版按钮顺序一致）。
 */
withDefaults(
  defineProps<{
    starred: boolean
    variant?: 'row' | 'overlay'
    /** 显示「在浏览器中打开」（仅链接记录） */
    open?: boolean
    /** 显示预览 / 展开按钮 */
    preview?: boolean
    /** 预览按钮的图标与文案：expand = 代码卡展开全文，zoom = 图片卡放大预览 */
    previewKind?: 'expand' | 'zoom'
    /** 预览按钮排在收藏之后（图片卡） */
    previewAfterStar?: boolean
  }>(),
  { variant: 'row', previewKind: 'expand', previewAfterStar: false }
)

const emit = defineEmits<{
  star: []
  remove: []
  open: []
  preview: []
}>()
</script>

<template>
  <span class="ops" :class="[variant, { 'preview-after': previewAfterStar }]">
    <button
      v-if="open"
      class="op op-open"
      title="在浏览器中打开"
      @click.stop="emit('open')"
    >
      <svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke-width="1.7"
        stroke-linecap="round" stroke-linejoin="round">
        <path d="M14 5h5v5" stroke="currentColor" />
        <path d="M19 5l-7.5 7.5" stroke="currentColor" />
        <path d="M18 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4" stroke="currentColor" />
      </svg>
    </button>

    <button
      v-if="preview"
      class="op op-preview"
      :title="previewKind === 'zoom' ? '放大预览' : '展开看全部代码'"
      @click.stop="emit('preview')"
    >
      <svg v-if="previewKind === 'zoom'" class="icon-svg" viewBox="0 0 24 24" fill="none"
        stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="11" cy="11" r="6.5" stroke="currentColor" />
        <path d="M20 20l-4.4-4.4M11 8.6v4.8M8.6 11h4.8" stroke="currentColor" />
      </svg>
      <svg v-else class="icon-svg" viewBox="0 0 24 24" fill="none" stroke-width="1.7"
        stroke-linecap="round" stroke-linejoin="round">
        <path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" stroke="currentColor" />
      </svg>
    </button>

    <button class="op op-star" :class="{ starred }" title="收藏" @click.stop="emit('star')">
      <svg class="icon-svg" viewBox="0 0 24 24" :fill="starred ? 'currentColor' : 'none'"
        stroke-width="1.6" stroke-linejoin="round">
        <path d="M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 17l-5.4 2.8 1.1-6.1L3.2 9.4l6.1-.8z"
          stroke="currentColor" />
      </svg>
    </button>

    <button class="op op-del" title="删除" @click.stop="emit('remove')">
      <svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke-width="1.7"
        stroke-linecap="round" stroke-linejoin="round">
        <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" />
      </svg>
    </button>
  </span>
</template>

<style scoped>
.ops {
  display: flex;
  gap: 2px;
  opacity: var(--ops-opacity, 0);
  transition: opacity 0.12s;
}

/* 视觉顺序：open(0) → preview(1) → star(2) → del(3)；preview-after 时 preview 移到 star 后 */
.ops > * { order: 1; }
.op-open { order: 0; }
.op-preview { order: 1; }
.op-star { order: 2; }
.op-del { order: 3; }
.ops.preview-after .op-preview { order: 3; }
.ops.preview-after .op-del { order: 4; }

.op {
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 5px;
  color: var(--text-3);
  transition: background 0.1s, color 0.1s;
}

.op:hover { background: var(--active); color: var(--text); }
.op.starred { color: var(--star); }
/* 打开链接是"往外走"的动作，用主色区别于删除（危险色） */
.op.op-open:hover { background: var(--accent-weak); color: var(--accent); }
.op.op-del:hover { background: var(--danger-weak); color: var(--danger); }

/* ===== 图片卡：右上角毛玻璃按钮 ===== */
.ops.overlay {
  position: absolute;
  top: 7px;
  right: 7px;
  gap: 3px;
}

.ops.overlay .op {
  width: 26px;
  height: 26px;
  border-radius: 6px;
  color: #fff;
  background: rgba(0, 0, 0, 0.5);
  backdrop-filter: blur(4px);
  transition: background 0.12s, color 0.12s;
}

.ops.overlay .op:hover {
  background: rgba(0, 0, 0, 0.75);
  color: #fff;
}

.ops.overlay .op.starred { color: var(--star); }
.ops.overlay .op.op-del:hover { background: var(--danger); }
</style>
