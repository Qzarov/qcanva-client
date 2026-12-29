<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { FileText, Folder, Headphones, Image, Images, MoreHorizontal, Play } from '@lucide/vue'
import { useI18n } from '../../composables/useI18n'
import type { TelegramAttachment } from '../../telegram/history'
import { useTelegram } from '../../telegram/context'
import ExplorerContextMenu from '../dashboard/ExplorerContextMenu.vue'
import UiIconButton from '../ui/UiIconButton.vue'
import UiButton from '../ui/UiButton.vue'

const props = defineProps<{ items: TelegramAttachment[]; date: number; shown: boolean }>()
const tg = useTelegram()
const { locale, t } = useI18n()
const menu = ref<{ x: number; y: number; item: TelegramAttachment } | null>(null)
function actions(event: MouseEvent, item = props.items[0]) {
  if (!item) return
  const button = event.currentTarget as HTMLElement
  const rect = button.getBoundingClientRect()
  const context = event.type === 'contextmenu'
  menu.value = { x: context ? event.clientX : rect.right, y: context ? event.clientY : rect.bottom + 4, item }
}
function locate(host: 'files' | 'media') {
  if (menu.value) tg.locate(menu.value.item, host)
  menu.value = null
}
const root = ref<HTMLElement | null>(null)
const visible = ref(false)
const photos = computed(() => props.items.filter((f) => f.kind === 'photo' || f.kind === 'video'))
const files = computed(() => props.items.filter((f) => f.kind === 'document' || f.kind === 'audio'))
const previews = computed(() =>
  photos.value.map((f) => (props.shown && visible.value && f.thumbnailId ? tg.thumbnail(f) : '')),
)
let observer: IntersectionObserver | undefined
onMounted(() => {
  if (!root.value || !photos.value.length) return
  if (typeof IntersectionObserver === 'undefined') {
    visible.value = true
    return
  }
  observer = new IntersectionObserver((entries) => {
    visible.value = Boolean(entries[0]?.isIntersecting)
  })
  observer.observe(root.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>
<template>
  <div ref="root" class="tg-attachments">
    <div class="tg-attachment-date">
      <span>{{ new Date(date * 1000).toLocaleDateString(locale) }}</span>
      <UiIconButton variant="clear" :label="t('moreActions')" @click.stop="actions($event)">
        <MoreHorizontal :size="16" />
      </UiIconButton>
    </div>
    <ExplorerContextMenu v-if="menu" :open="true" :x="menu.x" :y="menu.y"
      :items="[{key:menu.item.key, name:menu.item.name}]" @close="menu=null">
      <template #actions>
        <button type="button" role="menuitem" class="explorer-ctx-item" @click="locate('files')">
          <Folder :size="15"/>{{t('tgInFiles')}}
        </button>
        <button v-if="menu.item.kind==='photo' || menu.item.kind==='video'" type="button"
          role="menuitem" class="explorer-ctx-item" @click="locate('media')">
          <Images :size="15"/>{{t('tgInFeed')}}
        </button>
      </template>
    </ExplorerContextMenu>
    <UiButton
      v-for="f in files"
      :key="f.key"
      variant="subtle"
      :data-attachment="f.key"
      :class="{ target: tg.focus === f.key }"
      :disabled="!f.canDownload"
      @contextmenu.prevent.stop="actions($event, f)"
      @click="tg.view(f)"
    >
      <Headphones v-if="f.kind === 'audio'" :size="16" /><FileText v-else :size="16" /><span>{{ f.name }}</span>
    </UiButton>
    <div v-if="photos.length" class="tg-photos" :data-count="photos.length">
      <button
        v-for="(f, i) in photos"
        :key="f.key"
        type="button"
        :title="f.name"
        :aria-label="f.name"
        :data-attachment="f.key"
        :class="{ target: tg.focus === f.key }"
        :disabled="!f.canDownload"
        @contextmenu.prevent.stop="actions($event, f)"
        @click="tg.view(f)"
      >
        <img v-if="previews[i]" :src="previews[i]" alt="" draggable="false" />
        <Image v-else-if="f.kind === 'photo'" :size="20" />
        <span v-if="f.kind === 'video'"><Play :size="18" /></span>
      </button>
    </div>
  </div>
</template>
<style scoped>
.tg-attachments .tg-attachment-date { display:flex; align-items:center; justify-content:space-between; margin-block:0 3px; }
</style>
