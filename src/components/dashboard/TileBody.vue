<!--
  What every tile of the app shows: the picture over the whole tile and the name with one quiet line
  over its lower edge. The parent keeps its own element (clicks, selection, drag, menus, data
  attributes), adds the class `q-tile` to it and puts this inside; looks live in styles/22-tiles.css.

  A picture carries the caption on a dark scrim. A page (a document, a board, a file without a
  picture) carries it on a solid plate, because text over text cannot be read.
-->
<template>
  <span ref="root" class="q-tile-body" :class="[isPicture ? 'is-picture' : 'is-page', `is-${shape}`]">
    <span v-if="near" class="q-tile-view" aria-hidden="true">
      <span class="q-tile-glyph">
        <Folder v-if="kind === 'folder'" :size="34" :stroke-width="1.6" />
        <SpaceIcon v-else-if="kind === 'space'" :size="34" :stroke-width="1.6" />
        <slot v-else name="glyph"><ResourceIcon :kind="kind" :template-type="templateType" :size="34" /></slot>
      </span>
      <span v-if="covers.length" class="q-tile-covers" :data-covers="covers.length">
        <img v-for="cover in covers" :key="cover" :src="cover" alt="" draggable="false" loading="lazy" decoding="async" @load="onLoad" @error="failed.add(cover)" />
      </span>
      <img
        v-else-if="preview"
        :key="preview"
        class="q-tile-img"
        :src="preview"
        alt=""
        draggable="false"
        loading="lazy"
        decoding="async"
        referrerpolicy="no-referrer"
        data-tile-preview
        @load="onLoad"
        @error="emit('preview-error')"
      />
      <!-- A page's own picture (ResourceThumb, FormatPreview); it covers the glyph once it is there. -->
      <slot v-else name="page" />
    </span>
    <span v-if="video && isPicture" class="q-tile-play" aria-hidden="true"><Play :size="16" /></span>
    <span class="q-tile-cap">
      <span class="q-tile-name">
        <span v-if="near && (!isPicture || kind === 'folder' || kind === 'space')" class="q-tile-kind">
          <Folder v-if="kind === 'folder'" :size="15" />
          <SpaceIcon v-else-if="kind === 'space'" :size="15" />
          <slot v-else name="icon"><ResourceIcon :kind="kind" :template-type="templateType" :size="15" /></slot>
        </span>
        <slot name="name"><span class="q-tile-text" :title="name">{{ name }}</span></slot>
      </span>
      <span class="q-tile-meta" data-tile-meta><slot name="meta">{{ meta }}</slot></span>
    </span>
  </span>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { Folder, Play } from '@lucide/vue';
import SpaceIcon from '../SpaceIcon.vue';
import ResourceIcon from '../ResourceIcon.vue';
import { useNearScreen } from '../../composables/useNearScreen';

const props = withDefaults(defineProps<{
  /** `folder`, `space`, `file` or a resource kind (`canvas`, `text-document`, ...). */
  kind: string;
  name: string;
  templateType?: string | null;
  /** A photo's or a video's picture. Pages pass theirs through the `page` slot. */
  preview?: string | null;
  /** Pictures from inside a folder or a Space: up to four are shown. */
  coverUrls?: readonly string[];
  video?: boolean;
  /** One quiet line: who, how it is shared, or when. */
  meta?: string;
  /** Long walls: the picture and the icons wait until the tile nears the screen; the caption is always there. */
  lazy?: boolean;
}>(), { templateType: null, preview: null, coverUrls: () => [], video: false, meta: '', lazy: false });
const emit = defineEmits<{ 'preview-error': [] }>();

const root = ref<HTMLElement | null>(null);
const near = useNearScreen(root, props.lazy);

const failed = reactive(new Set<string>());
/** Two or three pictures make an uneven mosaic, so they show as one. */
const covers = computed(() => {
  const urls = props.coverUrls.filter((url) => !failed.has(url));
  return urls.length >= 4 ? urls.slice(0, 4) : urls.slice(0, 1);
});
const isPicture = computed(() => Boolean(props.preview) || covers.value.length > 0);
/** How a page's picture is fitted: text is cropped from its top left, a drawing from its middle, a board is whole. */
const shape = computed(() => {
  if (props.kind === 'canvas') return 'drawing';
  return ['interactive-template', 'board', 'sheet', 'wishlist'].includes(props.kind) ? 'whole' : 'text';
});

function onLoad(event: Event) {
  (event.target as HTMLElement).classList.add('is-loaded');
}
</script>
