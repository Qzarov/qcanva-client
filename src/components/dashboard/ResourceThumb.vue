<template>
  <!-- A resource's picture at the top of its dashboard card (dashboard/
       thumbnails.ts). Holds its shape while loading so the grid does not
       jump; upgrades from card (600px) to og (1200px) when the tile is soft.
       When a document/resource has no rendered thumbnail yet (or none exists),
       T-045 renders the unified vector FormatPreview underneath so Q Space
       documents and .md files share one calm visual language. -->
  <FormatPreview
    v-if="showVectorFallback"
    :kind="kind"
    :name="title || ''"
    :template-type="templateType"
    :snippet="snippet"
  />
  <div
    v-if="state !== 'none'"
    ref="root"
    class="resource-thumb"
    :class="{ 'resource-thumb-loaded': state === 'ready' }"
    :data-resource-thumb="`${kind}:${id}`"
    aria-hidden="true"
  >
    <img
      v-if="src"
      ref="picture"
      :src="src"
      alt=""
      draggable="false"
      decoding="async"
      @load="check"
      @error="state = 'none'"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useSoftPicture } from '../../composables/useSoftPicture';
import { useTheme } from '../../composables/useTheme';
import { isThumbnailKind, loadThumbnail, type ThumbnailKind } from '../../dashboard/thumbnails';
import FormatPreview from './FormatPreview.vue';

const props = withDefaults(defineProps<{
  kind: string;
  id: string;
  /** The resource's updatedAt: a changed resource is a new picture. */
  version?: string | null;
  /** Optional title for unified T-045 vector fallback when no raster exists. */
  title?: string | null;
  /** Optional templateType for interactive templates (`trello-board`, `wishlist`, `dnd-character`). */
  templateType?: string | null;
  /** Optional short text snippet for Markdown/Q Space document previews. */
  snippet?: string | null;
}>(), {
  version: null,
  title: null,
  templateType: null,
  snippet: null,
});

const { effectiveTheme } = useTheme();
const root = ref<HTMLElement | null>(null);
const picture = ref<HTMLImageElement | null>(null);
const src = ref<string | null>(null);
/** The tile is too big for the small picture (one in a row on a phone). */
const { soft, check } = useSoftPicture(picture);
const state = ref<'idle' | 'loading' | 'ready' | 'none'>(isThumbnailKind(props.kind) ? 'idle' : 'none');
let observer: IntersectionObserver | null = null;
let visible = false;
let request = 0;

/** Unified vector fallback for Q Space documents/resources without a loaded raster preview. */
const showVectorFallback = computed(() => isThumbnailKind(props.kind) && state.value !== 'ready');

async function load(sharper = false) {
  if (!isThumbnailKind(props.kind)) {
    state.value = 'none';
    return;
  }
  const mine = ++request;
  // A sharper picture of what is already shown must not hide it meanwhile.
  if (!sharper) state.value = 'loading';
  let url: string | null = null;
  try {
    url = await loadThumbnail(props.kind as ThumbnailKind, props.id, {
      version: props.version,
      theme: effectiveTheme.value === 'dark' ? 'dark' : 'light',
      size: soft.value ? 'og' : 'card',
    });
  } catch {
    // A picture is decoration: whatever goes wrong, the card falls back cleanly.
    url = null;
  }
  if (mine !== request || (sharper && !url && state.value === 'ready')) return;
  src.value = url;
  state.value = url ? 'ready' : 'none';
}

watch(soft, (now) => {
  if (now) void load(true);
});

onMounted(() => {
  if (state.value === 'none' || !root.value) return;
  // Only cards on (or near) the screen ask for their picture.
  if (typeof IntersectionObserver === 'undefined') {
    visible = true;
    void load();
    return;
  }
  observer = new IntersectionObserver(
    (records) => {
      if (!records.some((record) => record.isIntersecting)) return;
      visible = true;
      observer?.disconnect();
      observer = null;
      void load();
    },
    { rootMargin: '200px' },
  );
  observer.observe(root.value);
});

onBeforeUnmount(() => {
  observer?.disconnect();
  observer = null;
  request += 1;
});

watch(
  () => [props.kind, props.id, props.version, effectiveTheme.value],
  () => {
    if (visible) void load();
  },
);
</script>
