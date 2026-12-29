<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowReactive, watch, type Directive } from 'vue'
import { Download, Eye, EyeOff, Images, ListChecks, MessageCircle, MoreHorizontal } from '@lucide/vue'
import { useI18n } from '../../composables/useI18n'
import { useTelegram } from '../../telegram/context'
import type { TelegramAttachment, TelegramChat } from '../../telegram/history'
import { createHeadroomScrollHandler, DESKTOP_TILE_COLS_DEFAULT, useExplorerLayoutPrefs, type ExplorerViewMode } from '../../composables/useExplorerLayoutPrefs'
import { isTouchInteraction } from '../../composables/useTouchDevice'
import { useTouchDragSelect } from '../../composables/useTouchDragSelect'
import { usePinchGridZoom } from '../../composables/usePinchGridZoom'
import { flipTiles } from '../../composables/flipTiles'
import { selectRange, toggleSelection } from '../../dashboard/selection'
import { displayFileName } from '../../dashboard/thumb-kinds'
import { fileInfo } from '../../dashboard/file-info'
import { shortDate } from '../../dashboard/tile-meta'
import { vFileInfo } from '../../directives/fileInfo'
import UiButton from '../ui/UiButton.vue'
import ExplorerHeadroomBar from '../dashboard/ExplorerHeadroomBar.vue'
import DashboardSortMenu, { type DashboardSortMode } from '../dashboard/DashboardSortMenu.vue'
import ExplorerTableView, { type ExplorerTableRow } from '../dashboard/ExplorerTableView.vue'
import ExplorerContextMenu from '../dashboard/ExplorerContextMenu.vue'
import FloatingMultiselectBar from '../dashboard/FloatingMultiselectBar.vue'
import TileBody from '../dashboard/TileBody.vue'
import FileTypeIcon from '../dashboard/FileTypeIcon.vue'
import FormatPreview from '../dashboard/FormatPreview.vue'
import TelegramChatChoice from './TelegramChatChoice.vue'

const props = defineProps<{ showExpand: boolean; viewMode: ExplorerViewMode }>()
const emit = defineEmits<{ expand: []; 'view-mode': [mode: ExplorerViewMode] }>()
const tg = useTelegram()
const { t, locale } = useI18n()
const prefs = useExplorerLayoutPrefs()
const { mobileTileCols, desktopTileCols, headroomHidden } = prefs
const main = ref<HTMLElement | null>(null)
const shell = ref<HTMLElement | null>(null)
const elevated = ref(false)
const scroll = createHeadroomScrollHandler()
const positionKey = computed(() => 'files:' + tg.chat)
const root = computed(() => tg.chat === null)
const sort = computed<DashboardSortMode>({
  get: () => tg.fileSort.get(tg.chat) ?? 'updated-desc',
  set: mode => { tg.fileSort.set(tg.chat, mode) },
})
const sortOpen = ref(false)
const sortSeq = ref(0)
const selected = ref<string[]>([])
const anchor = ref('')
const menu = ref({ key: '', x: 0, y: 0 })
const broken = shallowReactive(new Set<string>())

interface Row extends ExplorerTableRow<TelegramChat | TelegramAttachment> {
  chatId: number
  file?: TelegramAttachment
  covers?: TelegramAttachment[]
  meta: string
}

function iso(seconds: number | undefined) {
  if (!seconds) return null
  const date = new Date(seconds * 1000)
  return Number.isFinite(date.getTime()) ? date.toISOString() : null
}

const rows = computed<Row[]>(() => {
  const needle = tg.query.trim().toLocaleLowerCase()
  const matches = (text: string) => text.toLocaleLowerCase().includes(needle)
  const list: Row[] = []
  if (root.value) {
    const folders = new Map<number, TelegramAttachment[]>()
    for (const item of tg.attachments) {
      const files = folders.get(item.chatId) ?? []
      files.push(item)
      folders.set(item.chatId, files)
    }
    for (const chat of tg.chosen) {
      if (!matches(chat.title)) continue
      const files = folders.get(chat.id) ?? []
      const kind = chat.kind === 'saved' ? 'tgPanelSaved' : chat.kind === 'private' ? 'tgPanelPrivate' : 'tgPanelGroup'
      list.push({
        key: 'tg-folder:' + chat.id, id: String(chat.id), chatId: chat.id, isFolder: true, kind: 'folder',
        name: chat.title, raw: chat, meta: t(kind), updatedAt: iso(files[0]?.date), typeLabel: t('group'),
        covers: files.filter(item => item.canDownload && item.thumbnailId).slice(0, 4),
      })
    }
  } else {
    for (const item of tg.attachments) {
      if (!matches(item.name) && !matches(tg.caption(item))) continue
      const updatedAt = iso(item.date)
      list.push({
        key: 'tg-file:' + item.key, id: item.key, chatId: item.chatId, file: item, raw: item, kind: 'file',
        name: item.name, updatedAt, sizeBytes: item.size || null,
        meta: item.canDownload ? shortDate(updatedAt, locale.value) : t('tgFilesUnavailable'),
      })
    }
  }
  const byTitle = sort.value.startsWith('title')
  const direction = sort.value.endsWith('asc') ? 1 : -1
  return list.sort((a, b) => direction * (byTitle
    ? a.name.localeCompare(b.name, locale.value, { numeric: true })
    : (a.updatedAt || '').localeCompare(b.updatedAt || '')))
})

const byKey = computed(() => new Map(rows.value.map(row => [row.key, row])))
const menuRow = computed(() => byKey.value.get(menu.value.key))
const selectedFiles = computed(() => selected.value.map(key => byKey.value.get(key)?.file)
  .filter((item): item is TelegramAttachment => !!item?.canDownload))
const empty = computed(() => tg.query.trim() ? t('noFilterMatches') : t('tgEmptyFiles'))
const gridStyle = computed(() => props.viewMode === 'grid' ? {
  '--explorer-mobile-cols': String(mobileTileCols.value),
  '--explorer-desktop-cols': desktopTileCols.value === null ? undefined : String(desktopTileCols.value),
} : undefined)

// An off-screen tile must not requeue a preview evicted from the session's bounded cache.
const near = shallowReactive(new Set<string>())
let observer: IntersectionObserver | undefined
const vVisible: Directive<HTMLElement, string> = {
  mounted(el, { value }) {
    if (typeof IntersectionObserver === 'undefined') { near.add(value); return }
    observer ??= new IntersectionObserver(entries => {
      for (const entry of entries) {
        const key = (entry.target as HTMLElement).dataset.selectKey
        if (key) entry.isIntersecting ? near.add(key) : near.delete(key)
      }
    }, { rootMargin: '320px 0px' })
    observer.observe(el)
  },
  unmounted(el, { value }) {
    observer?.unobserve(el)
    near.delete(value)
  },
}
function preview(file: TelegramAttachment) {
  if (!file.canDownload || !file.thumbnailId || broken.has(file.key)) return ''
  const url = tg.thumbnail(file)
  return url.startsWith('blob:') ? url : ''
}

const orderedKeys = () => rows.value.map(row => row.key)
const pinch = usePinchGridZoom(main, {
  enabled: () => props.viewMode === 'grid' && !tg.full && !tg.preview && !tg.modal && !menuRow.value,
  onPinchStart: () => dragSelect.cancel(),
  onStep(direction) {
    void flipTiles(shell.value, 'data-select-key', () => {
      if (tg.phone) prefs.setMobileTileCols(mobileTileCols.value - direction)
      else prefs.setDesktopTileCols((desktopTileCols.value ?? DESKTOP_TILE_COLS_DEFAULT) - direction)
    })
  },
})
const dragSelect = useTouchDragSelect(shell, {
  itemSelector: '.q-tile[data-select-key]', getKey: el => el.dataset.selectKey ?? null,
  getOrderedKeys: orderedKeys, getSelectedKeys: () => selected.value,
  setSelectedKeys: keys => { selected.value = keys },
  isBlocked: () => pinch.isPinching.value || pinch.isRecentlyPinched(),
  onAnchorSelect: key => { anchor.value = key }, scrollContainerRef: main,
  topInsetPx: 54, bottomInsetPx: () => selected.value.length ? 124 : 72,
})

function open(row?: Row) {
  if (!row) return
  if (!row.file) tg.go(row.chatId, 'files')
  else if (row.file.canDownload) tg.view(row.file, rows.value.flatMap(entry => entry.file ?? []))
  else tg.error = t('tgFilesUnavailable')
}

function clickTile(event: MouseEvent, row: Row) {
  if (dragSelect.consumeSwallowNextClick() || pinch.isRecentlyPinched()) return
  const touch = isTouchInteraction(event)
  if (touch && !selected.value.length) return open(row)
  if (event.shiftKey) {
    selected.value = selectRange(selected.value, orderedKeys(), anchor.value, row.key)
    return
  }
  anchor.value = row.key
  selected.value = touch || event.metaKey || event.ctrlKey ? toggleSelection(selected.value, row.key) : [row.key]
}

function showMenu(event: MouseEvent, row: ExplorerTableRow) {
  if (selected.value.length > 1 && selected.value.includes(row.key)) return
  const button = (event.target as Element | null)?.closest('button')
  const box = event.type === 'click' ? button?.getBoundingClientRect() : undefined
  menu.value = { key: row.key, x: box?.right ?? event.clientX, y: box ? box.bottom + 4 : event.clientY }
  sortOpen.value = false
  if (!isTouchInteraction(event)) selected.value = [row.key]
}
function closeMenu() {
  menu.value.key = ''
  if (tg.phone) selected.value = []
}
watch(sortOpen, (open, _previous, cleanup) => {
  if (!open || tg.phone) return
  // The compact sheet owns back/escape. The desktop popover is inline.
  const outside = (event: Event) => {
    if (!(event.target as Element | null)?.closest('.dashboard-sort-menu, .dsm-sheet, .dsm-sheet-backdrop')) {
      sortOpen.value = false
    }
  }
  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') sortOpen.value = false
  }
  document.addEventListener('pointerdown', outside, true)
  document.addEventListener('keydown', escape)
  cleanup(() => {
    document.removeEventListener('pointerdown', outside, true)
    document.removeEventListener('keydown', escape)
  })
})
function chooseSort(mode: DashboardSortMode) {
  sortOpen.value = false
  void flipTiles(shell.value, 'data-select-key', () => { sort.value = mode; sortSeq.value++ })
}
function updateQuery(value: string) {
  void flipTiles(shell.value, 'data-select-key', () => { tg.query = value })
}
function hide(item: TelegramAttachment) {
  void flipTiles(shell.value, 'data-select-key', () => { tg.hidden.add(item.key) })
}
async function downloadSelected() {
  const files = selectedFiles.value
  selected.value = []
  for (const item of files) {
    if (!tg.active || item.chatId !== tg.chat) break
    await tg.download(item)
  }
}

function remember() {
  if (!main.value || !tg.connected) return
  const top = main.value.scrollTop
  if (!tg.query) tg.positions.set(positionKey.value, top)
  elevated.value = top > 8
  scroll(top)
}
function restore() {
  if (!main.value) return
  const top = tg.query ? 0 : tg.positions.get(positionKey.value) ?? 0
  scroll.reset(top)
  prefs.setHeadroomHidden(false)
  main.value.scrollTop = top
  elevated.value = top > 8
}
watch([positionKey, () => tg.query], () => {
  closeMenu()
  selected.value = []
  sortOpen.value = false
  anchor.value = ''
  restore()
}, { flush: 'post' })
watch(byKey, map => {
  selected.value = selected.value.filter(key => map.has(key))
  if (!map.has(menu.value.key)) menu.value.key = ''
})
function findTarget() {
  if (!tg.locateKey || !main.value) return
  const key = 'tg-file:' + tg.locateKey
  const tile = Array.from(main.value.querySelectorAll<HTMLElement>('[data-select-key]'))
    .find(el => el.dataset.selectKey === key)
  if (!tile) return
  tile.scrollIntoView({ block: 'center', inline: 'nearest' })
  selected.value = [key]
  tg.locateKey = ''
}
watch(() => tg.locateKey, findTarget, { flush: 'post' })
onMounted(() => { restore(); findTarget() })
onBeforeUnmount(() => {
  observer?.disconnect()
  prefs.setHeadroomHidden(false)
})
</script>

<template>
  <ExplorerHeadroomBar
    :inert="tg.full || undefined" :headroom-hidden="headroomHidden" :elevated="elevated"
    :show-expand-button="showExpand" :show-mobile-menu-button="false"
    :can-go-up="!root" :can-go-back="!root" :view-mode="viewMode"
    :search-query="tg.query" :search-show-filters="false"
    :search-placeholder="root ? t('tgPanelSearch') : t('tgFind')"
    @update:search-query="updateQuery" @expand-sidebar="emit('expand')"
    @update:view-mode="emit('view-mode', $event)" @go-back="tg.go(null, 'files')" @go-up="tg.go(null, 'files')"
  >
    <template #center><TelegramChatChoice v-if="tg.phone" /></template>
    <template #filters>
      <DashboardSortMenu :open="sortOpen" :mode="sort" :sheet="tg.phone"
        @toggle="sortOpen = !sortOpen" @select="chooseSort" />
    </template>
    <template #right>
      <button v-if="!tg.phone" class="icon-btn" type="button" data-tg-chat
        :title="tg.panel ? t('tgPanelClose') : t('tgChats')" :aria-pressed="tg.panel"
        :aria-label="tg.panel ? t('tgPanelClose') : t('tgChats')"
        @click.stop="tg.panel ? tg.panel = false : tg.openChat()">
        <MessageCircle :size="17" aria-hidden="true" />
      </button>
      <TelegramChatChoice v-if="!tg.phone" class="tg-files-choice" />
    </template>
  </ExplorerHeadroomBar>

  <main ref="main" class="app-main dashboard" :inert="tg.full || undefined"
    :class="{ 'is-headroom-hidden': headroomHidden, 'is-pinch-zoom-surface': viewMode === 'grid' }"
    @scroll.passive="remember" @keydown.esc="selected = []"
    @dragstart.capture.prevent.stop @dragover.capture.prevent.stop @drop.capture.prevent.stop>
    <div ref="shell" class="dashboard-shell" :class="{ 'dashboard-selecting': selected.length > 1 }"
      :style="gridStyle" :data-mobile-tile-cols="viewMode === 'grid' ? mobileTileCols : undefined"
      :data-desktop-tile-cols="viewMode === 'grid' ? desktopTileCols : undefined">
      <section class="dashboard-folder-content" data-dashboard-view="telegram">
        <div class="folder-manager-row">
          <div v-if="!tg.phone" class="folder-manager-top">
            <div class="folder-manager-main">
              <span class="folder-manager-title">
                <span class="folder-manager-name">{{ root ? t('tgPanelChats') : tg.label }}</span>
                <span class="folder-manager-count">{{ rows.length }}</span>
              </span>
            </div>
          </div>
          <div class="folder-manager-body" @click.self="selected = []">
            <div v-if="tg.error" role="alert" class="dash-empty">{{ tg.error }}</div>
            <button v-if="tg.hidden.size" type="button" class="dash-empty-reset" data-tg-restore
              @click="tg.hidden.clear()">{{ t('tgRestore') }}</button>
            <div v-if="!rows.length" role="status" class="dash-empty">
              <span v-if="tg.loadingHistory">{{ t('driveLoading') }}</span>
              <button v-else-if="root && !tg.query" type="button" class="btn-primary" @click="tg.modal = 'pick'">
                {{ t('tgPanelPick') }}
              </button>
              <span v-else>{{ empty }}</span>
            </div>
            <ExplorerTableView v-else-if="viewMode === 'table'" v-model:selected-keys="selected"
              :rows="rows" :external-sort-mode="sort" :external-sort-seq="sortSeq"
              hide-source hide-albums :hide-size="root" :empty-text="empty"
              @open="open(byKey.get($event.key))" @contextmenu="showMenu" />
            <div v-else class="dash-grid q-tile-grid" @click.self="selected = []">
              <div v-for="row in rows" :key="row.key" v-visible="row.key"
                v-file-info="row.file ? fileInfo({ ...row.file, modified: row.updatedAt }, t, locale) : { title: row.name, rows: [] }"
                class="q-tile" :class="row.file ? 'canvas-card folder-file-card has-preview' : 'subfolder-card'"
                role="button" tabindex="0" data-winter-snowdrift
                :data-select-key="row.key" :data-selected="selected.includes(row.key) || undefined"
                @click="clickTile($event, row)" @dblclick.stop="!isTouchInteraction($event) && open(row)"
                @keydown.enter.self.prevent="open(row)" @contextmenu.prevent.stop="showMenu($event, row)">
                <TileBody v-if="row.file" kind="file" :name="displayFileName(row.name)" :meta="row.meta"
                  :preview="near.has(row.key) ? preview(row.file) : ''" :video="row.file.kind === 'video'"
                  @preview-error="broken.add(row.file.key)">
                  <template #page><FormatPreview :name="row.name" /></template>
                  <template #glyph><FileTypeIcon :name="row.name" :size="26" /></template>
                  <template #icon><FileTypeIcon :name="row.name" /></template>
                </TileBody>
                <TileBody v-else kind="folder" :name="row.name" :meta="row.meta"
                  :cover-urls="near.has(row.key) ? row.covers?.map(preview).filter(Boolean) : []" />
                <button v-if="selected.length <= 1" type="button" class="card-manage"
                  :class="{ 'subfolder-card-menu': !row.file }" :title="t('moreActions')" :aria-label="t('moreActions') + ' · ' + row.name"
                  @pointerdown.stop @dblclick.stop @click.stop="showMenu($event, row)">
                  <MoreHorizontal :size="16" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div v-if="!root && tg.hasMore" class="tg-file-page">
              <UiButton class="folder-files-more" :loading="tg.loadingHistory" :disabled="tg.loadingHistory" @click="tg.loadMore()">{{ t('tgGetMore') }}</UiButton>
            </div>
          </div>
        </div>
      </section>
    </div>
  </main>

  <ExplorerContextMenu :open="!!menuRow" :items="menuRow ? [menuRow] : []" :x="menu.x" :y="menu.y" @close="closeMenu">
    <template #actions>
      <template v-if="menuRow">
        <button type="button" class="explorer-ctx-item" role="menuitem" data-ctx-action="open"
          :disabled="!!menuRow.file && !menuRow.file.canDownload" @click="open(menuRow); closeMenu()">
          <Eye :size="15" />{{ t('accessGateOpen') }}
        </button>
        <template v-if="menuRow.file">
          <button type="button" class="explorer-ctx-item" role="menuitem" data-ctx-action="chat"
            @click="tg.openChat(menuRow.file); closeMenu()"><MessageCircle :size="15" />{{ t('tgFilesShowInChat') }}</button>
          <button type="button" class="explorer-ctx-item" role="menuitem" data-ctx-action="download"
            :disabled="!menuRow.file.canDownload" @click="tg.download(menuRow.file); closeMenu()">
            <Download :size="15" />{{ t('download') }}
          </button>
          <button type="button" class="explorer-ctx-item" role="menuitem" data-ctx-action="hide"
            @click="hide(menuRow.file); closeMenu()"><EyeOff :size="15" />{{ t('tgHide') }}</button>
        </template>
        <template v-else>
          <button type="button" class="explorer-ctx-item" role="menuitem" data-ctx-action="media"
            @click="tg.go(menuRow.chatId, 'media'); closeMenu()"><Images :size="15" />{{ t('tgFilesMedia') }}</button>
          <button type="button" class="explorer-ctx-item" role="menuitem" data-ctx-action="pick"
            @click="tg.modal = 'pick'; closeMenu()"><ListChecks :size="15" />{{ t('tgPanelPick') }}</button>
        </template>
      </template>
    </template>
  </ExplorerContextMenu>
  <FloatingMultiselectBar :count="selected.length" :compact="tg.phone" :contained="false"
    :open="!tg.full && !tg.modal && !tg.preview && !menuRow" :min-count="tg.phone ? 1 : 2"
    :can-move="false" :can-album="false" :can-share="false" :can-delete="false" :can-favorite="false"
    :can-download="!!selected.length && selectedFiles.length === selected.length"
    can-select-all :all-on-screen-selected="selected.length === rows.length"
    @select-all="selected = selected.length === rows.length ? [] : orderedKeys()"
    @clear="selected = []" @close="selected = []" @download="downloadSelected" />
</template>

<style scoped>
.tg-file-page { text-align: center; padding-block: 12px 24px; }
.tg-file-page > button { min-height: 44px; }
.explorer-ctx-item:disabled { cursor: default; opacity: 0.5; }
.folder-manager-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.folder-manager-title { min-width: 0; flex-wrap: nowrap; }
.folder-manager-main { cursor: default; min-width: 0; }
@media (min-width: 768.02px) {
  .tg-files-choice { max-width: min(16vw, 240px); }
}
</style>
