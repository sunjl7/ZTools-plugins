<script setup>
import { computed, ref, watch } from 'vue'
import { imageDimensions, imageFilePath, imageFileSize, imageFormat } from '@/utils/imageDetails'

const props = defineProps({ item: { type: Object, required: true } })
const failed = ref(false)
const resolution = ref('')
const bytes = ref()
const source = computed(() => props.item.appName || props.item.bundleId || '未知')

watch(() => props.item, async (item, _, onCleanup) => {
  failed.value = !item.content
  resolution.value = item.size
  bytes.value = undefined
  const path = imageFilePath(item)
  if (!path) return
  let current = true
  onCleanup(() => { current = false })
  try {
    const size = await window.clipboardImageSize?.(path)
    if (current) bytes.value = size
  } catch {
    // 保留宿主摘要，不记录本地文件路径。
  }
}, { immediate: true })

function onLoad({ target }) {
  resolution.value = `${target.naturalWidth} × ${target.naturalHeight}`
}
</script>

<template>
  <div class="image-stage">
    <p v-if="failed" role="status">无法加载图像</p>
    <img v-else :key="item.content" class="image-preview" :src="item.content" :alt="`图片 ${item.id}`"
      decoding="async" @load="onLoad" @error="failed = true" />
  </div>
  <dl class="image-details">
    <dt aria-label="来源应用"></dt><dd class="image-source" :title="source">{{ source }}</dd>
    <dt aria-label="图片类型"></dt><dd>{{ imageFormat(item) }}</dd>
    <dt aria-label="图片尺寸"></dt><dd>{{ imageDimensions(resolution) }}</dd>
    <dt aria-label="图片大小"></dt><dd :title="bytes == null ? undefined : `${bytes} 字节`">{{ imageFileSize(bytes, item.preview) }}</dd>
  </dl>
</template>

<style scoped>
.image-stage {
  flex: 1;
  min-height: 72px;
  display: grid;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  place-items: center;
  color: var(--text-secondary);
}

.image-preview {
  display: block;
  max-width: 100%;
  max-height: 100%;
  border-radius: 6px;
  object-fit: contain;
}

.image-details {
  flex: none;
  display: grid;
  grid-template-columns: minmax(0, 1fr) repeat(3, auto);
  gap: 4px 14px;
  margin-top: 14px;
  padding-top: 10px;
  border-top: 1px solid var(--border-color);
  color: var(--text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

dt { position: absolute; }
dd { min-width: 0; }
.image-source { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

@container (max-width: 340px) {
  .image-details { grid-template-columns: minmax(0, 1fr) auto; }
  dd:nth-of-type(even) { text-align: right; }
}
</style>
