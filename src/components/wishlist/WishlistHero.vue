<template>
  <section class="wl-hero" :aria-label="title">
    <div class="wl-hero-head">
      <div class="wl-hero-title-group">
        <span class="wl-gift-badge" aria-hidden="true"><Gift :size="21" /></span>
        <h1>{{ title }}</h1>
      </div>
      <button
        v-if="canEdit"
        type="button"
        class="wl-tool-btn"
        data-testid="wl-edit-header"
        :aria-label="t('wlEditHeaderAria')"
        :title="t('wlEditHeaderAria')"
        @click="emit('edit')"
      >
        <Pencil :size="16" aria-hidden="true" />
      </button>
    </div>

    <div v-if="hasMeta" class="wl-hero-meta">
      <span v-if="dateLabel" class="wl-meta-pill">
        <CalendarDays :size="14" aria-hidden="true" />
        <span>{{ dateLabel }}</span>
      </span>
      <span v-if="countdownLabel" class="wl-meta-pill wl-meta-countdown" data-testid="wl-countdown">
        {{ countdownLabel }}
      </span>
      <span v-if="mode === 'guest' && ownerName" class="wl-meta-pill" data-testid="wl-owner-pill">
        {{ t('wlFrom') }}: {{ ownerName }}
      </span>
    </div>

    <div v-if="description" class="wl-note">
      <div
        ref="bodyEl"
        class="wl-note-body"
        :class="{ 'is-collapsed': long && !expanded }"
        data-testid="wl-note-body"
        :id="bodyId"
      >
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
import { CalendarDays, ChevronDown, Gift, Pencil } from '@lucide/vue';
import { LAYOUT, useMediaQuery } from '../../composables/layoutMedia';
import { useI18n } from '../../composables/useI18n';
import WishlistRichText from './WishlistRichText.vue';

/** Translucent glass hero header: title, date/countdown, guest author pill, and collapsible owner note. */
const props = defineProps<{
  title: string;
  eventDate: string | null;
  description: string;
  itemCount?: number;
  mode: 'owner' | 'guest';
  ownerName: string;
  canEdit: boolean;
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
  measured.value = el.scrollHeight;
}

let observer: ResizeObserver | null = null;
function detachObserver() {
  observer?.disconnect();
  observer = null;
}

watch(
  bodyEl,
  (el) => {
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
  },
  { immediate: true, flush: 'post' },
);

onBeforeUnmount(detachObserver);
watch(() => props.description, () => nextTick(measure));

const parsedDate = computed(() => {
  if (!props.eventDate) return null;
  const date = new Date(props.eventDate);
  return Number.isNaN(date.getTime()) ? null : date;
});

const dateLabel = computed(() => {
  if (!parsedDate.value) return '';
  // Calendar dates are stored as midnight UTC: format in UTC so the day does not slip.
  return new Intl.DateTimeFormat(locale.value, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(parsedDate.value);
});

const countdownLabel = computed(() => {
  const target = parsedDate.value;
  if (!target) return '';
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const targetUtc = Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate());
  const diffDays = Math.round((targetUtc - todayUtc) / 86_400_000);
  if (diffDays < 0) return '';
  if (diffDays === 0) return t('wlCountdownToday');
  if (diffDays === 1) return t('wlCountdownTomorrow');
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.RelativeTimeFormat === 'function') {
      return new Intl.RelativeTimeFormat(locale.value, { numeric: 'auto' }).format(diffDays, 'day');
    }
  } catch {
    // Fallback below if locale is unavailable.
  }
  return t('wlCountdownDays').replace('{n}', String(diffDays));
});

const hasMeta = computed(() => Boolean(dateLabel.value || countdownLabel.value || (props.mode === 'guest' && props.ownerName)));
</script>
