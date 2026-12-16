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

<style scoped>
.wl-page .wl-hero { min-height: 0; }

.wl-page.wl-winter .wl-hero {
  --cover-height: clamp(110px, 33vw, 175px);
  --cover-paper: #f4f6ef;
  --cover-ink: #183c30;
  --cover-muted: #354f44;
  --cover-art: url('../../assets/winter/light-forest.webp');
  position: relative;
  isolation: isolate;
}

html:not([data-winter-motion='leaving']) .wl-page.wl-winter .wl-hero {
  display: flex;
  flex-direction: column;
  justify-content: center;
  box-sizing: border-box;
  min-height: clamp(190px, 21vw, 248px);
  padding: clamp(22px, 3vw, 36px) 39% clamp(22px, 3vw, 36px) clamp(22px, 3vw, 36px);
  color: var(--cover-ink);
}

[data-theme='dark'] .wl-page.wl-winter .wl-hero {
  --cover-paper: #041810;
  --cover-ink: #f3fbef;
  --cover-muted: #d1e4da;
  --cover-art: url('../../assets/winter/dark-forest.webp');
}

/* Cross-fade the paper over the normal glass surface. */
.wl-page.wl-winter .wl-hero::after {
  content: '';
  position: absolute;
  z-index: -2;
  inset: 0;
  border-radius: inherit;
  background: var(--cover-paper);
  pointer-events: none;
}

/* Keep the presents anchored to the lower right as the note unfolds. */
.wl-page.wl-winter .wl-hero::before {
  content: '';
  position: absolute;
  z-index: -1;
  inset: auto 0 0 auto;
  width: 100%;
  aspect-ratio: 3.22;
  max-height: 100%;
  border-radius: inherit;
  pointer-events: none;
  background:
    linear-gradient(90deg, var(--cover-paper), color-mix(in srgb, var(--cover-paper) 94%, transparent) 54%, transparent 74%),
    var(--cover-art) right bottom / contain no-repeat;
  mask-image: linear-gradient(transparent, black 20%);
}

html:not([data-winter-motion='leaving']) .wl-page.wl-winter .wl-hero-title {
  align-items: center;
}

html:not([data-winter-motion='leaving']) .wl-page.wl-winter .wl-hero-title h1 {
  color: inherit;
  font-size: clamp(1.45rem, 3vw, 2.1rem);
  text-wrap: balance;
}

html:not([data-winter-motion='leaving']) .wl-page.wl-winter .wl-tool-btn {
  position: absolute;
  top: 14px;
  right: 14px;
  background: color-mix(in srgb, var(--cover-paper) 92%, transparent);
  color: var(--cover-ink);
}

html:not([data-winter-motion='leaving']) .wl-page.wl-winter .wl-tool-btn:hover {
  background: var(--cover-paper);
}

html:not([data-winter-motion='leaving']) .wl-page.wl-winter .wl-pill {
  max-width: 100%;
  box-sizing: border-box;
  overflow-wrap: anywhere;
}

html:not([data-winter-motion='leaving']) .wl-page.wl-winter .wl-meta:last-child {
  margin-bottom: 0;
}

.wl-page.wl-winter :is(.wl-note-body, .wl-pill:not(.is-success)) {
  color: var(--cover-muted);
}

@media (max-width: 640px) {
  html:not([data-winter-motion='leaving']) .wl-page.wl-winter .wl-hero {
    min-height: 0;
    padding: 18px 15px var(--cover-height);
  }

  .wl-page.wl-winter .wl-hero::before {
    aspect-ratio: auto;
    height: var(--cover-height);
    max-height: none;
    border-radius: 0 0 15px 15px;
    background: var(--cover-art) right bottom / cover no-repeat;
    mask-image: linear-gradient(transparent, black 35%);
  }

  html:not([data-winter-motion='leaving']) .wl-page.wl-winter .wl-hero-top {
    align-items: center;
  }

  html:not([data-winter-motion='leaving']) .wl-page.wl-winter .wl-hero-title {
    gap: 8px;
  }

  html:not([data-winter-motion='leaving']) .wl-page.wl-winter .wl-hero-title h1 {
    font-size: 1.3rem;
  }

  html:not([data-winter-motion='leaving']) .wl-page.wl-winter .wl-tool-btn {
    position: static;
  }
}
/* Revert to the normal layout while the outgoing artwork is still mounted. */
@media (prefers-reduced-motion: no-preference) {
  html[data-winter-motion] .wl-page .wl-hero {
    transition: min-height 460ms ease, padding 460ms ease, color 360ms ease;
  }

  html[data-winter-motion] .wl-page .wl-hero-title h1 {
    transition: font-size 460ms ease;
  }

  html[data-winter-motion] .wl-page .wl-meta {
    transition: margin-bottom 460ms ease;
  }

  html[data-winter-motion] .wl-page.wl-winter .wl-hero::after,
  html[data-winter-motion] .wl-page.wl-winter .wl-hero::before {
    transition: opacity 400ms ease;
  }

  html[data-winter-motion='leaving'] .wl-page.wl-winter .wl-hero::after,
  html[data-winter-motion='leaving'] .wl-page.wl-winter .wl-hero::before {
    opacity: 0;
  }

  @starting-style {
    html[data-winter-motion='entering'] .wl-page.wl-winter .wl-hero::after,
    html[data-winter-motion='entering'] .wl-page.wl-winter .wl-hero::before {
      opacity: 0;
    }
  }
}
</style>
