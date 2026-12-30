<template>
  <article
    class="canvas-card spov-card q-tile"
    :class="variantClass"
    data-winter-snowdrift
    v-file-info.sheet="facts"
    role="button"
    tabindex="0"
    :data-select-key="selectKey"
    :data-selected="selected || undefined"
    :aria-pressed="selected"
    @contextmenu.prevent.stop="emit('menu', $event)"
    @keydown.enter.self.prevent="emit('activate')"
  >
    <TileBody
      :kind="kind"
      :name="title"
      :template-type="templateType"
      :preview="picture"
      :cover-urls="coverUrls"
      :video="media === 'video'"
      @preview-error="emit('preview-error')"
    >
      <template #glyph>
        <Video v-if="media === 'video'" :size="34" />
        <ImageIcon v-else-if="media === 'picture'" :size="34" />
        <FileTypeIcon v-else-if="kind === 'file'" :name="title" :size="26" />
        <ResourceIcon v-else :kind="kind" :template-type="templateType" :size="34" />
      </template>
      <template #icon>
        <Video v-if="media === 'video'" :size="15" />
        <ImageIcon v-else-if="media === 'picture'" :size="15" />
        <FileTypeIcon v-else-if="kind === 'file'" :name="title" />
        <ResourceIcon v-else :kind="kind" :template-type="templateType" :size="15" />
      </template>
      <template #page>
        <ResourceThumb v-if="variant === 'document'" :kind="thumbKind" :id="thumbId!" :version="version" :title="title" :template-type="templateType" />
        <!-- A file's own page (a PDF, a book): shown whole. -->
        <span v-else-if="preview" class="resource-thumb resource-thumb-loaded" aria-hidden="true">
          <TilePicture :key="preview" :src="preview" data-feed-preview @error="emit('preview-error')" />
        </span>
        <FormatPreview v-else-if="kind === 'file'" :name="title" :mime="mime" />
      </template>
      <template #name>
        <span class="q-tile-text card-title-text" :class="{ 'folder-file-name': variant !== 'document' }" :title="title">{{ shownTitle }}</span>
      </template>
      <template #meta>
        <template v-for="part in parts" :key="part.key">
          <button
            v-if="part.press"
            type="button"
            class="tile-part tile-chip"
            :class="{ 'is-extra': part.extra }"
            :title="part.title"
            v-bind="part.attrs"
            @click.stop="part.press()"
          >{{ part.text }}</button>
          <span v-else-if="part.link" class="tile-part tile-link" role="img" :aria-label="part.text" :title="part.text" v-bind="part.attrs">
            <Link2 :size="12" aria-hidden="true" />
          </span>
          <span v-else-if="part.person" class="tile-part tile-person" :class="{ 'is-extra': part.extra }" data-card-chip v-bind="part.attrs" @click.stop>
            <span v-if="part.prefix">{{ part.prefix }}</span>
            <AuthorContactPopover :person="part.person" :show-filter="true" @filter-owner="emit('filter-person', $event)" />
          </span>
          <span
            v-else
            class="tile-part tile-text-part"
            :class="{ 'is-extra': part.extra, 'is-danger': part.tone === 'danger' }"
            :title="part.title"
            v-bind="part.attrs"
          >{{ part.text }}</span>
        </template>
      </template>
    </TileBody>
    <slot />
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
// One object of a feed, on the tile every section uses (`TileBody`). The root stays the only
// node of the template so the feed's listeners and data attributes land on it.
import { computed } from 'vue';
import { Image as ImageIcon, Link2, Video } from '@lucide/vue';
import type { TileMetaPart } from '../../composables/feedItemActions';
import { useI18n } from '../../composables/useI18n';
import { getFileExtension } from '../../api/drive';
import { displayFileName, isPictureFile, isVideoFile } from '../../dashboard/thumb-kinds';
import { vFileInfo, type FileInfo } from '../../directives/fileInfo';
import { formatFileDateTime } from '../../dashboard/file-info';
import { isThumbnailKind } from '../../dashboard/thumbnails';
import ResourceIcon from '../ResourceIcon.vue';
import AuthorContactPopover from '../sharing/AuthorContactPopover.vue';
import FileTypeIcon from './FileTypeIcon.vue';
import FormatPreview from './FormatPreview.vue';
import ResourceThumb from './ResourceThumb.vue';
import TileBody from './TileBody.vue';
import TilePicture from './TilePicture.vue';

const props = withDefaults(defineProps<{
  selectKey?: string;
  selected: boolean;
  showMenu: boolean;
  kind: string;
  title: string;
  /** The tile's quiet line. */
  parts?: readonly TileMetaPart[];
  templateType?: string | null;
  mime?: string | null;
  preview?: string | null;
  /** Pictures from inside a folder or a Space. */
  coverUrls?: readonly string[];
  /** Resource id for its rendered picture; `null` = none may be asked for. */
  thumbId?: string | null;
  version?: string | null;
}>(), {
  selectKey: undefined, parts: () => [], templateType: null, mime: null, preview: null,
  coverUrls: () => [], thumbId: null, version: null,
});

/** As in the folders: the kind is told by the picture or the icon, the full name by the tooltip. */
const shownTitle = computed(() => (props.kind === 'file' ? displayFileName(props.title) : props.title));
const facts = computed<FileInfo>(() => ({
  title: props.title,
  rows: [
    [t('fileInfoType'), props.kind === 'file' ? getFileExtension(props.title) : null],
    [t('fileInfoModified'), formatFileDateTime(props.version, locale.value)],
  ],
}));
const emit = defineEmits<{ menu: [event: MouseEvent]; activate: []; 'preview-error': []; 'filter-person': [id: string] }>();
const { t, locale } = useI18n();

/** The incoming list names a template by what it is; its picture is asked for as a template. */
const thumbKind = computed(() => (['board', 'sheet', 'wishlist'].includes(props.kind) ? 'interactive-template' : props.kind));
const variant = computed(() => {
  if (props.kind === 'folder' || props.kind === 'space') return 'folder';
  return props.thumbId && isThumbnailKind(thumbKind.value) ? 'document' : 'file';
});
const variantClass = computed(() => (variant.value === 'document'
  ? 'html-doc-card'
  : ['folder-file-card', 'has-preview', variant.value === 'folder' ? 'is-folder' : '']));
const media = computed(() => {
  if (props.kind !== 'file') return undefined;
  const file = { name: props.title, mime: props.mime };
  if (isVideoFile(file)) return 'video' as const;
  if (isPictureFile(file)) return 'picture' as const;
  return undefined;
});
/** A photo or a video covers the whole tile; any other picture is a page. */
const picture = computed(() => (media.value ? props.preview : null));
</script>

<style scoped>
.tile-part {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tile-part.is-extra { flex-shrink: 100; }
.tile-text-part + .tile-text-part::before { content: '· '; }
.tile-text-part.is-danger { color: var(--ui-danger, #c0392b); font-weight: 600; }
.tile-person { display: inline-flex; align-items: center; gap: 3px; }
.tile-person :deep(.acp-trigger) {
  padding: 0 2px;
  color: inherit;
  line-height: 17px;
}
.tile-person :deep(.acp-trigger:focus-visible),
.tile-chip:focus-visible { outline: 2px solid var(--ui-focus); outline-offset: -2px; }
.tile-chip {
  max-width: 100%;
  height: 17px;
  padding: 0 7px;
  border: 0;
  border-radius: 999px;
  background: color-mix(in srgb, currentColor 16%, transparent);
  color: inherit;
  font: inherit;
  font-size: 11px;
  line-height: 17px;
  cursor: pointer;
}
.tile-link { display: inline-grid; flex: none; place-items: center; }
@media (pointer: coarse) {
  .canvas-card { -webkit-touch-callout: none; user-select: none; }
}
</style>
