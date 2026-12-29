<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Download, EyeOff, MessageSquare, PanelLeft, LayoutGrid, RectangleHorizontal, MessageCircle } from '@lucide/vue'
import { useI18n } from '../../composables/useI18n'
import { useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs'
import { usePhotosView } from '../photos/usePhotosView'
import { useTelegram } from '../../telegram/context'
import { chatId, mediaFeed, mediaId } from '../../telegram/mediaFeed'
import type { FeedItem } from '../../api/photos'
import ExplorerContextMenu from '../dashboard/ExplorerContextMenu.vue'
import FloatingMultiselectBar from '../dashboard/FloatingMultiselectBar.vue'
import TelegramChatChoice from './TelegramChatChoice.vue'
import ExplorerInlineSearch from '../dashboard/ExplorerInlineSearch.vue'
import PhotosViewBar from '../photos/PhotosViewBar.vue'
import PhotosFeed from '../photos/PhotosFeed.vue'
import UiButton from '../ui/UiButton.vue'

defineProps<{ showExpand: boolean }>()
defineEmits<{ expand: [] }>()
const tg = useTelegram()
const { t } = useI18n()
const prefs = useExplorerLayoutPrefs()
const view = usePhotosView()
const expanded = ref(false)
const feed = ref<InstanceType<typeof PhotosFeed> | null>(null)
const selected = ref(new Set<string>())
const focused = ref<string | null>(null)
const menu = ref<{ x: number; y: number; row: FeedItem } | null>(null)
const context = computed(() => 'media:' + tg.chat)
const entries = computed(() => new Map(tg.attachments.map(item => [mediaId(item), item])))
const items = computed(() => mediaFeed(tg.attachments, tg.query, tg.title, tg.caption))
const target = computed(() => menu.value && entries.value.get(menu.value.row.fileId))
const selectedItems = computed(() => items.value.filter(i => selected.value.has(i.fileId))
  .flatMap(i => entries.value.get(i.fileId) ?? []))
function toggle(ids: string[], on: boolean) {
  for (const id of ids) {
    if (on) selected.value.add(id)
    else selected.value.delete(id)
  }
}
function showMenu(event: MouseEvent, row: FeedItem) {
  menu.value = { x: event.clientX, y: event.clientY, row }
}
async function downloadSelected() {
  const batch = selectedItems.value
  selected.value.clear()
  for (const item of batch) {
    if (!tg.active || tg.host !== 'media' || !tg.selected.includes(item.chatId)) break
    await tg.download(item)
  }
}
watch([context, () => tg.query], () => {
  selected.value.clear()
  menu.value = null
  focused.value = null
})
const folders = computed(() => tg.chosen.map(c => ({ id: chatId(c.id), name: c.title, parentId: null })))
const albums = computed(() => {
  const names: Record<string, string> = {}
  for (const row of items.value) {
    const album = row.albumIds[0]
    if (album && !names[album]) {
      const item = entries.value.get(row.fileId)!
      names[album] = tg.caption(item) || (tg.title(item.chatId) + ' · ' + new Date(item.date * 1000).toLocaleDateString())
    }
  }
  return names
})
const params = computed(() => ({ ...view.feedParams.value, filter: 'all' as const, shared: false }))
const aspectTitle = computed(() => t(prefs.galleryAspectMode.value === 'square' ? 'gallerySquareGrid' : 'galleryRatioGrid'))
const thumbnail = (row: FeedItem) => {
  const attachment = entries.value.get(row.fileId)
  return attachment ? tg.thumbnail(attachment) : ''
}
function open(row: FeedItem) {
  const item = entries.value.get(row.fileId)
  if (item?.canDownload) tg.view(item, (feed.value?.orderedItems() ?? items.value)
    .flatMap(entry => entries.value.get(entry.fileId) ?? []))
  else if (item) tg.openChat(item)
}
function remember(key: string) {
  if (tg.connected && feed.value && !tg.query) tg.positions.set(key, feed.value.getScrollTop())
}
function findTarget() {
  if (!tg.locateKey || !feed.value) return false
  const target = tg.attachments.find(item => item.key === tg.locateKey)
  if (!target || !feed.value.showTile(mediaId(target))) return false
  focused.value = mediaId(target)
  tg.locateKey = ''
  return true
}
watch(() => tg.locateKey, findTarget, { flush: 'post' })
function restore() {
  if (findTarget()) return
  const saved = tg.positions.get(context.value)
  if (!saved || tg.query) return
  void nextTick().then(() => feed.value?.setScroll(saved))
}
watch(context, (_, previous) => remember(previous), { flush: 'pre' })
onBeforeUnmount(() => remember(context.value))
</script>

<template>
  <main class="app-main dashboard app-main-gallery" :inert="tg.full || undefined" @keydown.esc="selected.clear()">
    <div class="dashboard-shell dashboard-shell-gallery">
      <section class="dashboard-gallery-content" data-dashboard-view="gallery">
        <section class="drive-photos" data-drive-photos data-tg-media>
          <header class="dp-top" :class="{ 'is-mobile-search-expanded': expanded }" data-testid="gallery-topbar">
            <div class="dp-top-left m-capsule">
              <button v-if="showExpand" type="button" class="dp-icon-btn sb-expand-btn" data-sidebar-expand-btn
                :aria-label="t('openNavigation')" @click="$emit('expand')"><PanelLeft :size="16"/></button>
              <ExplorerInlineSearch v-model="tg.query" v-model:mobile-expanded="expanded" in-gallery
                :show-filters="false" :scope-label="tg.label" :placeholder="t('tgFind')"
                :total-matched-count="items.length" :loading="tg.loadingHistory" />
            </div>
            <TelegramChatChoice />
            <div class="dp-top-right">
              <button v-if="!tg.phone" class="dp-icon-pill" data-tg-chat type="button" :aria-label="t('tgChats')"
                :title="t('tgChats')" :aria-pressed="tg.panel" @click="tg.panel ? tg.panel=false : tg.openChat()">
                <MessageCircle :size="17"/>
              </button>
              <button type="button" class="dp-icon-pill" :class="{active: prefs.galleryAspectMode.value==='ratio'}"
                :aria-label="aspectTitle" :title="aspectTitle" :aria-pressed="prefs.galleryAspectMode.value==='ratio'"
                data-testid="aspect-toggle" @click="prefs.toggleGalleryAspectMode()">
                <LayoutGrid v-if="prefs.galleryAspectMode.value==='square'" :size="17"/>
                <RectangleHorizontal v-else :size="17"/>
              </button>
            </div>
          </header>
          <div class="dp-body">
            <div class="dp-main">
              <div class="dp-float-sort"><PhotosViewBar force-visible /></div>
              <PhotosFeed :key="context" ref="feed" class="dp-feed" :params="params" :external-items="items"
                :external-feed-key="context" :local-thumbnail="thumbnail" :external-loading="tg.loadingHistory && !items.length"
                :storage-folders="folders" :album-names="albums" :selected="selected" :current="focused"
                @open="focused=$event.fileId" @set-selection="selected=new Set($event)" @toggle-select="toggle"
                @contextmenu="showMenu"
                :caption-on-tile="view.captionOnTile.value" :tile="view.state.value.tile" :headroom-hidden="false"
                :tile-height="prefs.photoTileH.value" :aspect-mode="prefs.galleryAspectMode.value"
                @zoom="prefs.setPhotoTileH" @activate="open" @first-screen-ready="restore">
                <template #empty>
                  <UiButton v-if="tg.hidden.size" @click="tg.hidden.clear()">{{t('tgRestore')}}</UiButton>
                  <span>{{ tg.error || t('tgEmptyMedia') }}</span>
                  <UiButton v-if="tg.hasMore" :loading="tg.loadingHistory" @click="tg.loadMore()">{{t('tgGetMore')}}</UiButton>
                </template>
                <template #tail>
                  <div v-if="items.length && (tg.hasMore || tg.error || tg.hidden.size)" class="tg-media-tail">
                    <UiButton v-if="tg.hidden.size" @click="tg.hidden.clear()">{{t('tgRestore')}}</UiButton>
                    <p v-if="tg.error" role="alert">{{tg.error}}</p>
                    <UiButton v-if="tg.hasMore" :loading="tg.loadingHistory" @click="tg.loadMore()">{{t('tgGetMore')}}</UiButton>
                  </div>
                </template>
              </PhotosFeed>
            </div>
          </div>
        </section>
      </section>
    </div>
  </main>
  <ExplorerContextMenu v-if="menu && target" :open="true" :x="menu.x" :y="menu.y"
    :items="[{ key: menu.row.fileId, name: menu.row.name }]" @close="menu=null">
    <template #actions>
      <button type="button" role="menuitem" class="explorer-ctx-item" @click="tg.openChat(target); menu=null">
        <MessageSquare :size="15"/>{{t('tgFilesShowInChat')}}
      </button>
      <button type="button" role="menuitem" class="explorer-ctx-item" :disabled="!target.canDownload" @click="tg.download(target); menu=null">
        <Download :size="15"/>{{t('download')}}
      </button>
      <button type="button" role="menuitem" class="explorer-ctx-item" @click="tg.hidden.add(target.key); menu=null; selected.clear()">
        <EyeOff :size="15"/>{{t('tgHide')}}
      </button>
    </template>
  </ExplorerContextMenu>
  <FloatingMultiselectBar :count="selectedItems.length" :compact="tg.phone" :contained="false"
    :open="!tg.full && !tg.modal && !tg.preview && !menu" :min-count="tg.phone ? 1 : 2"
    :can-move="false" :can-album="false" :can-share="false" :can-delete="false" :can-favorite="false"
    :can-download="selectedItems.length > 0 && selectedItems.every(i => i.canDownload)"
    can-select-all :all-on-screen-selected="selectedItems.length === items.length"
    @select-all="selected = new Set(selectedItems.length === items.length ? [] : items.map(i=>i.fileId))"
    @clear="selected.clear()" @close="selected.clear()" @download="downloadSelected" />
</template>

<style scoped src="../photos/photos-shell.css"></style>
<style scoped>
.tg-media-tail { text-align: center; padding: 12px 8px calc(80px + env(safe-area-inset-bottom,0px)); }
@media (max-width:768px) {
  .dp-top.is-mobile-search-expanded .dp-top-right { display:none; }
  .dp-top-right .dp-icon-pill { height:44px; min-width:44px; justify-content:center; }
  .dp-float-sort :deep(.pvb-pill) { max-width:min(52vw,228px); }
  .dp-float-sort :deep(.pvb-pill b) { min-width:0; overflow:hidden; text-overflow:ellipsis; }
  .dp-feed :deep(.scrub.is-peeking.is-overlay) {
    top:calc(var(--dp-top-h,50px) + 49px); right:6px;
    bottom:calc(79px + env(safe-area-inset-bottom,0px));
  }
  .dp-feed :deep(.scrub.is-peeking .scrub-thumb:not(.is-awake)) {
    opacity:.74; transform:translate(0,-50%); pointer-events:auto; cursor:grab;
  }
}
</style>
