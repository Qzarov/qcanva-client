<template>
  <PhotoViewer
    v-if="current && media"
    :item="media"
    :items="items"
    :index="index"
    :total="items.length"
    :has-prev="index > 0"
    :has-next="index < items.length - 1"
    :can-favorite="false"
    :can-share="false"
    :can-delete="false"
    :can-album="false"
    :media-error="problem"
    @close="tg.preview = ''"
    @show-in-chat="tg.openChat(current)"
    @prev="jump(index - 1)"
    @next="jump(index + 1)"
    @jump="jump"
  >
    <template #info="{ close, date, size, preview }">
      <component
        :is="compact ? UiModal : 'section'"
        class="tg-viewer-info"
        v-bind="compact ? { label: t('photosPanelDetails') } : { 'aria-label': t('photosPanelDetails') }"
        @close="close"
      >
        <header data-sheet-handle>
          <h3>{{ current.name }}</h3>
          <button type="button" data-panel-close :aria-label="t('photosClose')" @click="close">
            <X :size="18" aria-hidden="true" />
          </button>
        </header>
        <img v-if="preview" :src="preview" alt="" />
        <button type="button" class="tg-viewer-download" data-panel-download @click="download(current)">
          {{ t('photosDownload') }}
        </button>
        <dl>
          <dt>{{ t('panelLocation') }}</dt><dd>{{ tg.title(current.chatId) }}</dd>
          <dt>{{ t('tgViewerSent') }}</dt><dd>{{ date }}</dd>
          <dt>{{ t('panelFormat') }}</dt><dd>{{ current.mime }}</dd>
          <template v-if="size">
            <dt>{{ t('fileSize') }}</dt><dd>{{ size }}</dd>
          </template>
        </dl>
        <div v-if="caption" class="tg-viewer-caption">
          <h4>{{ t('tgViewerCaption') }}</h4>
          <p>{{ caption }}</p>
        </div>
      </component>
    </template>
  </PhotoViewer>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { X } from '@lucide/vue'
import { COARSE_POINTER, LAYOUT, useMediaQuery } from '../../composables/layoutMedia'
import { useI18n } from '../../composables/useI18n'
import { useTelegram } from '../../telegram/context'
import type { TelegramAttachment } from '../../telegram/history'
import PhotoViewer, { type ViewerMediaItem } from '../photos/PhotoViewer.vue'
import UiModal from '../ui/UiModal.vue'

const tg = useTelegram()
const { t } = useI18n()
const compact = useMediaQuery(LAYOUT.dashboardDrawer + ', ' + COARSE_POINTER)
const files = computed(() => tg.viewerItems.filter(item =>
  item.canDownload && (item.kind === 'photo' || item.kind === 'video')))
const index = computed(() => files.value.findIndex(item => item.key === tg.preview))
const current = computed(() => files.value[index.value])
const caption = computed(() => current.value ? tg.caption(current.value) : '')
const problem = ref('')

function jump(next: number) {
  const item = files.value[next]
  if (item) tg.view(item)
}

const version = (item: TelegramAttachment) => 'telegram:' + item.key + ':' + item.fileId
const active = computed(() => current.value && version(current.value))
let getOriginal: (() => Promise<string>) | undefined

// Only the displayed version owns an original URL. Late completions cannot replace a newer slide.
watch(active, (key, _, onCleanup) => {
  problem.value = ''
  const item = current.value
  if (!key || !item) return
  const controller = new AbortController()
  let url = ''
  let pending: Promise<string> | undefined
  getOriginal = () => pending ??= tg.original(item, controller.signal).then(blob => {
    if (controller.signal.aborted) return ''
    url = URL.createObjectURL(blob)
    return url
  }).catch(error => {
    if (!controller.signal.aborted) problem.value = tg.explain(error)
    return ''
  })
  onCleanup(() => {
    getOriginal = undefined
    controller.abort()
    if (url) URL.revokeObjectURL(url)
  })
}, { immediate: true, flush: 'sync' })

async function download(item: TelegramAttachment) {
  if (active.value !== version(item)) return
  tg.error = ''
  await tg.download(item)
  if (active.value === version(item) && tg.error) problem.value = tg.error
}

function viewerItem(item: TelegramAttachment): ViewerMediaItem {
  const fileId = version(item)
  return {
    fileId, name: item.name, mime: item.mime, bytes: item.size, hash: '',
    kind: item.kind === 'video' ? 'video' : 'photo',
    takenAt: new Date(item.date * 1000).toISOString(), localTakenAt: null,
    width: null, height: null, durationSec: null, folderId: null, thumbhash: null,
    favorite: false, albumIds: [], share: null, processed: false, noReferrer: true,
    get folderName() { return tg.chat == null ? tg.title(item.chatId) : null },
    // Accessing the getter schedules a preview, so keep it lazy for the virtualized strip.
    get previewSrc() { return tg.thumbnail(item) || null },
    resolveOriginalUrl: () => active.value === fileId && getOriginal ? getOriginal() : Promise.resolve(''),
    downloadAction: () => download(item),
  }
}

const items = computed(() => files.value.map(viewerItem))
const media = computed(() => items.value[index.value])
</script>

<style scoped>
.tg-viewer-info {
  color: var(--ui-text);
  font-size: 14px;
  overflow-wrap: anywhere;
}
.tg-viewer-info:not(.ui-modal) {
  box-sizing: border-box;
  height: 100%;
  padding: 16px 18px 40px;
  overflow: auto;
  background: var(--ui-glass-tint), var(--ui-glass-bg);
  border-left: 1px solid var(--ui-glass-border);
}
.tg-viewer-info header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}
.tg-viewer-info h3 { margin: 0; font-size: 16px; }
.tg-viewer-info img { width: 100%; max-height: 26dvh; object-fit: contain; margin-bottom: 12px; }
.tg-viewer-info button {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  min-width: 44px;
  border: 0;
  border-radius: 999px;
  background: var(--ui-glass-btn-bg);
  font: inherit;
  color: inherit;
  font-weight: 600;
  cursor: pointer;
}
.tg-viewer-info button:active { transform: scale(.97); }
.tg-viewer-download { width: 100%; }
.tg-viewer-info dl {
  display: grid;
  grid-template-columns: 36% 1fr;
  gap: 10px;
  margin: 16px 0;
}
.tg-viewer-info dt, .tg-viewer-caption h4 { color: var(--ui-text-muted); }
.tg-viewer-info dd, .tg-viewer-caption h4 { margin: 0; }
.tg-viewer-caption p { margin: 6px 0 0; white-space: pre-wrap; }
</style>
