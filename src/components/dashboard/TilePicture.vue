<!--
  A tile's picture: the small one at once, the hub's larger one over it when the tile is too big for
  the small one. Smart framing keeps standard camera proportions (0.72..1.45) clean full-bleed
  `cover` without blurred bars, while panoramas, tall screenshots and document pages (`!backdrop`)
  stay whole (`contain`). When `backdrop` fills what a whole picture leaves free, 16 pixels
  stretched over the tile look blurred and cost nothing to scroll, unlike a blur filter.
  Attributes land on the picture itself. Give it a `key` of its `src`.
-->
<template>
  <canvas v-if="showBackdrop" ref="back" class="q-tile-back" width="16" height="16" aria-hidden="true" />
  <img
    ref="picture"
    class="q-tile-img"
    :class="[fitClass, { 'is-loaded': loaded }]"
    :data-fit="fitMode"
    v-bind="$attrs"
    :src="src"
    alt=""
    draggable="false"
    loading="lazy"
    decoding="async"
    referrerpolicy="no-referrer"
    @load="onLoad"
    @error="emit('error')"
  />
  <img
    v-if="larger"
    class="q-tile-img q-tile-larger"
    :class="[fitClass, { 'is-loaded': largerLoaded }]"
    :data-fit="fitMode"
    :src="larger"
    alt=""
    draggable="false"
    loading="lazy"
    decoding="async"
    referrerpolicy="no-referrer"
    aria-hidden="true"
    @load="largerLoaded = true"
    @error="failed = true"
  />
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useSoftPicture } from '../../composables/useSoftPicture';
import { useTheme } from '../../composables/useTheme';
import { largerPictureUrl } from '../../dashboard/larger-picture';

/** Standard camera proportions kept full-bleed without blurry bars. */
const SMART_COVER_MIN_RATIO = 0.72;
const SMART_COVER_MAX_RATIO = 1.45;

defineOptions({ inheritAttrs: false });
const props = defineProps<{ src: string; backdrop?: boolean; forceCover?: boolean }>();
const emit = defineEmits<{ error: [] }>();

const { effectiveTheme } = useTheme();

const picture = ref<HTMLImageElement | null>(null);
const back = ref<HTMLCanvasElement | null>(null);
const failed = ref(false);
const loaded = ref(false);
const largerLoaded = ref(false);
const naturalRatio = ref<number | null>(null);

const fitMode = computed<'cover' | 'contain'>(() => {
  if (props.forceCover) return 'cover';
  if (!props.backdrop) return 'contain';
  const ratio = naturalRatio.value;
  if (ratio !== null && ratio >= SMART_COVER_MIN_RATIO && ratio <= SMART_COVER_MAX_RATIO) {
    return 'cover';
  }
  return 'contain';
});

const fitClass = computed(() => (fitMode.value === 'cover' ? 'is-fit-cover' : 'is-fit-contain'));
const showBackdrop = computed(() => Boolean(props.backdrop) && !props.forceCover && fitMode.value === 'contain');

const { soft, check } = useSoftPicture(picture, () => fitMode.value);

/** Without a larger one (not made yet, or an old link) the small one stays. */
const larger = computed(() => (soft.value && !failed.value ? largerPictureUrl(props.src) : null));

watch(larger, () => {
  largerLoaded.value = false;
});

function paintBack(img: HTMLImageElement): void {
  if (!showBackdrop.value) return;
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  const canvas = back.value;
  if (!side || !canvas) return;
  try {
    const context = canvas.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, 16, 16);
    context.imageSmoothingQuality = 'high';
    context.drawImage(
      img,
      (img.naturalWidth - side) / 2,
      (img.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      16,
      16,
    );
    // Theme-adaptive veil: airy frosted light wash in Light theme, quiet dim scrim in Dark theme.
    const isLight = effectiveTheme.value === 'light'
      || (typeof document !== 'undefined' && document.documentElement?.dataset.theme === 'light');
    context.fillStyle = isLight ? 'rgba(246, 250, 247, 0.46)' : 'rgba(8, 12, 10, 0.34)';
    context.fillRect(0, 0, 16, 16);
  } catch {
    // Cross-origin tainted canvas or unsupported source: keep the CSS surface fallback silently.
  }
}

function onLoad(event: Event): void {
  const img = event.target as HTMLImageElement;
  loaded.value = true;
  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
    naturalRatio.value = img.naturalWidth / img.naturalHeight;
  }
  void nextTick(() => {
    paintBack(img);
    check();
  });
}

watch([showBackdrop, effectiveTheme], () => {
  const img = picture.value;
  if (!img || !img.naturalWidth) return;
  void nextTick(() => paintBack(img));
});

watch(fitMode, () => {
  void nextTick(() => check());
});
</script>
