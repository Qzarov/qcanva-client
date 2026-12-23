<template>
  <article
    class="canvas-card spov-card"
    :class="variantClass"
    data-winter-snowdrift
    role="button"
    tabindex="0"
    :data-select-key="selectKey"
    :data-selected="selected || undefined"
    @contextmenu.prevent.stop="emit('menu', $event)"
    @keydown.enter.self.prevent="emit('activate')"
  >
    <ResourceThumb v-if="variant === 'document'" :kind="kind" :id="thumbId!" :version="version" />
    <div class="card-title card-title-with-icon">
      <ResourceIcon v-if="variant === 'document'" :kind="kind" :template-type="templateType" />
      <span v-else class="folder-file-kind" aria-hidden="true">
        <Folder v-if="variant === 'folder'" :size="16" />
        <Video v-else-if="media === 'video'" :size="16" />
        <ImageIcon v-else-if="media === 'picture'" :size="16" />
        <ResourceIcon v-else :kind="kind" :size="16" />
      </span>
      <span class="card-title-text" :class="{ 'folder-file-name': variant !== 'document' }" :title="title">{{ title }}</span>
    </div>
    <div class="card-meta folder-file-meta">
      <span v-if="extension" class="folder-file-ext">{{ extension }}</span>
      <span class="card-date" data-feed-date>{{ date }}</span>
    </div>
    <slot />
    <span v-if="variant !== 'document'" class="folder-file-thumb" :class="{ 'is-empty': !preview }" aria-hidden="true">
      <img
        v-if="preview"
        :key="preview"
        :src="preview"
        alt=""
        loading="lazy"
        decoding="async"
        class="feed-card-img"
        data-feed-preview
        @load="($event.target as HTMLElement).classList.add('is-loaded')"
        @error="emit('preview-error')"
      />
      <Folder v-else-if="variant === 'folder'" class="feed-card-folder" :size="30" />
      <FilePlaceholder v-else-if="kind === 'file'" :name="title" :kind="media ?? 'file'" />
      <ResourceIcon v-else class="feed-card-glyph" :kind="kind" :size="28" />
      <span v-if="media === 'video' && preview" class="folder-file-play"><Play :size="14" aria-hidden="true" /></span>
    </span>
    <button
      v-if="showMenu"
      type="button"
      class="card-manage"
      :title="t('groupActions')"
      :aria-label="t('groupActions')"
      data-feed-card-menu
      @click.stop="emit('menu', $event)"
    >⋯</button>
  </article>
</template>

<script setup lang="ts">
// One object of a feed, built like an ordinary storage card. The root stays the only
// node of the template so the feed's listeners and data attributes land on it.
import { computed } from 'vue';
import { Folder, Image as ImageIcon, Play, Video } from '@lucide/vue';
import { getFileExtension } from '../../api/drive';
import { useI18n } from '../../composables/useI18n';
import { isThumbnailKind } from '../../dashboard/thumbnails';
import ResourceIcon from '../ResourceIcon.vue';
import FilePlaceholder from './FilePlaceholder.vue';
import ResourceThumb from './ResourceThumb.vue';

const props = defineProps<{
  selectKey: string;
  selected: boolean;
  showMenu: boolean;
  kind: string;
  title: string;
  date: string;
  templateType?: string | null;
  mime?: string | null;
  preview?: string | null;
  /** Resource id for its rendered picture; `null` = none may be asked for. */
  thumbId?: string | null;
  version?: string | null;
}>();

const emit = defineEmits<{ menu: [event: MouseEvent]; activate: []; 'preview-error': [] }>();
const { t } = useI18n();

const variant = computed(() => {
  if (props.kind === 'folder' || props.kind === 'space') return 'folder';
  return props.thumbId && isThumbnailKind(props.kind) ? 'document' : 'file';
});
const variantClass = computed(() => (variant.value === 'document'
  ? 'html-doc-card'
  : ['folder-file-card', 'has-preview', variant.value === 'folder' ? 'is-folder' : '']));
const media = computed(() => {
  if (props.mime?.startsWith('video/')) return 'video' as const;
  if (props.mime?.startsWith('image/')) return 'picture' as const;
  return undefined;
});
const extension = computed(() => (props.kind === 'file' ? getFileExtension(props.title) : ''));
</script>

<style scoped>
.spov-card { display: flex; flex-direction: column; gap: 6px; cursor: pointer; min-width: 0; }
.feed-card-img { opacity: 0; transition: opacity 180ms cubic-bezier(0.23, 1, 0.32, 1); }
.feed-card-img.is-loaded { opacity: 1; }
.folder-file-thumb.is-empty { display: grid; place-items: center; color: var(--ui-text-muted); }
.feed-card-folder { color: var(--color-brands); fill: color-mix(in srgb, var(--color-brands) 24%, transparent); }
@media (pointer: coarse) {
  .canvas-card { -webkit-touch-callout: none; user-select: none; }
  .canvas-card .card-manage {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    top: 2px;
    right: 2px;
    opacity: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .feed-card-img { transition: none; }
}
</style>
