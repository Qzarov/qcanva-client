<template>
  <section class="wl-hero" :aria-label="title">
    <div class="wl-hero-top">
      <div class="wl-hero-title">
        <span class="wl-gift-badge" aria-hidden="true"><Gift :size="20" /></span>
        <h1>{{ title }}</h1>
      </div>
      <button v-if="canEdit" type="button" class="wl-tool-btn" data-testid="wl-edit-header" :aria-label="t('wlEditHeaderAria')" :title="t('wlEditHeaderAria')" @click="emit('edit')">
        <Pencil :size="16" aria-hidden="true" />
      </button>
    </div>
    <div class="wl-meta">
      <span v-if="dateLabel" class="wl-pill"><CalendarDays :size="14" aria-hidden="true" />{{ dateLabel }}</span>
      <span class="wl-pill" data-testid="wl-count">{{ t('wlWishCount') }}: {{ itemCount }}</span>
      <span v-if="mode === 'owner'" class="wl-pill is-success"><EyeOff :size="14" aria-hidden="true" />{{ t('wlSurprise') }}</span>
      <span v-else-if="ownerName" class="wl-pill">{{ t('wlFrom') }}: {{ ownerName }}</span>
    </div>
    <div v-if="description" class="wl-note">
      <div ref="bodyEl" class="wl-note-body" :class="{ 'is-collapsed': long && !expanded }" data-testid="wl-note-body" :id="bodyId">
        <WishlistRichText :text="description" />
      </div>
      <button
        v-if="long"
        type="button"
        class="wl-note-toggle"
        data-testid="wl-note-toggle"
        :aria-expanded="expanded"
        :aria-controls="bodyId"
        @click="expanded = !expanded"
      >
        <span>{{ expanded ? t('wlNoteCollapse') : t('wlNoteExpand') }}</span>
        <ChevronDown :size="15" aria-hidden="true" :class="{ 'is-flipped': expanded }" />
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { CalendarDays, ChevronDown, EyeOff, Gift, Pencil } from '@lucide/vue';
import { LAYOUT, useMediaQuery } from '../../composables/layoutMedia';
import { useI18n } from '../../composables/useI18n';
import WishlistRichText from './WishlistRichText.vue';

/** Title, date, counter and the owner's note; a long note folds to 152 px (108 px on phones). */
const props = defineProps<{
  title: string; eventDate: string | null; description: string; itemCount: number;
  mode: 'owner' | 'guest'; ownerName: string; canEdit: boolean;
}>();
const emit = defineEmits<{ edit: [] }>();
const { t, locale } = useI18n();

const bodyId = `wl-note-${Math.random().toString(36).slice(2, 9)}`;
const bodyEl = ref<HTMLElement | null>(null);
const expanded = ref(false);
const measured = ref(0);
const LONG_TEXT = 360;
const LONG_LINES = 7;

const isCompact = useMediaQuery(LAYOUT.canvasCompact);
const limit = computed(() => (isCompact.value ? 108 : 152));
// When layout measurement is available (scrollHeight > 0), height alone decides collapse;
// jsdom has no layout (scrollHeight === 0), so keep the text heuristics only as fallback.
const long = computed(() => {
  if (!props.description) return false;
  if (measured.value > 0) return measured.value > limit.value;
  return props.description.length > LONG_TEXT || props.description.split('\n').length > LONG_LINES;
});

function measure() {
  const el = bodyEl.value;
  if (!el) return;
  // Measured without the clamp: scrollHeight is the full height even while max-height cuts the box.
  measured.value = el.scrollHeight;
}

let observer: ResizeObserver | null = null;
function detachObserver() {
  observer?.disconnect();
  observer = null;
}

watch(bodyEl, (el) => {
  detachObserver();
  if (!el) {
    measured.value = 0;
    return;
  }
  measure();
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure);
    observer.observe(el);
  }
}, { immediate: true, flush: 'post' });

onBeforeUnmount(detachObserver);
watch(() => props.description, () => nextTick(measure));

const dateLabel = computed(() => {
  if (!props.eventDate) return '';
  const date = new Date(props.eventDate);
  if (Number.isNaN(date.getTime())) return '';
  // Calendar dates are stored as midnight UTC: format in UTC so the day does not slip.
  return new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
});
</script>
