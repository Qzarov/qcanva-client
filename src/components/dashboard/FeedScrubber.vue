<!--
  The Gallery's scrubber for a feed that scrolls inside the page.

  It finds the scrolling ancestor of `root`, follows the sections `[data-feed-group="<key>"]`
  inside `root` and scrolls 1:1 when dragged. It is teleported to <body> and fixed at the right
  edge of the scroll container, so it takes no place in the flow.

  Gutter: while the rail is a column (fine pointer, width >= 900px) `root` gets the attribute
  `data-feed-scrubber-gutter` and the variable `--feed-scrubber-gutter`; the global style below
  turns them into right padding, so consumers have nothing to add. In overlay mode, or when the
  rail is hidden, both are removed.
-->
<template>
  <Teleport to="body">
    <div v-if="visible" class="feed-scrubber" :class="{ 'is-overlay': overlay }" :style="place" data-feed-scrubber>
      <PhotosScrubber
        :groups="scrubGroups"
        :kind="kind"
        :current="current"
        :overlay="overlay"
        :activity="activity"
        :aria-label="t('feedScrubberLabel')"
        @jump="jump"
      />
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import PhotosScrubber, { type ScrubGroup } from '../photos/PhotosScrubber.vue';
import { useI18n } from '../../composables/useI18n';
import { COARSE_POINTER, useMediaQuery } from '../../composables/layoutMedia';

const props = withDefaults(
  defineProps<{
    groups: Array<{ key: string; label: string; count: number }>;
    kind?: 'date' | 'other';
    root: HTMLElement | null;
  }>(),
  { kind: 'other' },
);

const { t } = useI18n();
/** Rail (88px, wide enough for the group names) and a little air. */
const RAIL = 94;
/** Shown from 1.5 screens of content; a shown rail stays down to 1.4, so the gutter cannot make it blink. */
const SHOW_AT = 1.5;
const HIDE_AT = 1.4;

const overlay = useMediaQuery(`${COARSE_POINTER}, (max-width: 899.98px)`);
const visible = ref(false);
const current = ref<{ key: string; frac: number } | null>(null);
const activity = ref(0);
const place = shallowRef<Record<string, string>>({});

let scroller: HTMLElement | null = null;
let listenTarget: HTMLElement | Window | null = null;
let observer: ResizeObserver | null = null;
let guttered: HTMLElement | null = null;
/** Section tops relative to `root`, so content changing above `root` cannot stale them. */
let sections: Array<{ key: string; top: number; height: number }> = [];
let scrollFrame = 0;
let measureFrame = 0;

/** jsdom has no `CSS.escape`. */
const escapeKey = (key: string) => (
  typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(key) : key.replace(/["\\]/g, '\\$&')
);
const sectionOf = (root: HTMLElement, key: string) => root.querySelector(`[data-feed-group="${escapeKey(key)}"]`);

const scrubGroups = computed<ScrubGroup[]>(() => {
  if (props.kind !== 'date') return props.groups;
  const years = props.groups.map((g) => /\b(19|20)\d{2}\b/.exec(`${g.label} ${g.key}`)?.[0] ?? null);
  const manyYears = new Set(years.filter(Boolean)).size > 1;
  return props.groups.map((g, i) => {
    // One year only: the rail names the groups themselves.
    const short = manyYears ? years[i] : g.label.replace(/\b(19|20)\d{2}\b/, '').trim() || years[i];
    return { ...g, short };
  });
});

function findScroller(from: HTMLElement): HTMLElement {
  for (let el = from.parentElement; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    if (/(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY)) return el;
  }
  return (document.scrollingElement ?? document.documentElement) as HTMLElement;
}

const isPage = () => scroller === document.scrollingElement || scroller === document.documentElement;
const viewTop = () => (isPage() ? 0 : scroller!.getBoundingClientRect().top);

/** Height of the app header lying over the top of the scroller (it hides on scroll; its room stays reserved). */
function headerHeight(): number {
  const header = scroller?.parentElement?.querySelector<HTMLElement>(':scope > .explorer-headroom');
  return header && getComputedStyle(header).position === 'absolute' ? header.offsetHeight : 0;
}

function update(): void {
  if (!scroller || !props.root || !sections.length) {
    current.value = null;
    return;
  }
  const probe = viewTop() + headerHeight() + 1 - props.root.getBoundingClientRect().top;
  const max = scroller.scrollHeight - scroller.clientHeight;
  if (max > 0 && scroller.scrollTop >= max - 1) {
    current.value = { key: sections[sections.length - 1]!.key, frac: 1 };
    return;
  }
  let at = sections[0]!;
  for (const section of sections) if (section.top <= probe) at = section;
  const frac = Math.min(Math.max((probe - at.top) / (at.height || 1), 0), 1);
  current.value = { key: at.key, frac };
}

function setGutter(width: number): void {
  const el = props.root;
  if (guttered && (guttered !== el || width <= 0)) {
    guttered.removeAttribute('data-feed-scrubber-gutter');
    guttered.style.removeProperty('--feed-scrubber-gutter');
    guttered = null;
  }
  if (!el || width <= 0) return;
  el.setAttribute('data-feed-scrubber-gutter', '');
  el.style.setProperty('--feed-scrubber-gutter', `${width}px`);
  guttered = el;
}

function measure(): void {
  const root = props.root;
  if (!root || !scroller) return;
  const rootRect = root.getBoundingClientRect();
  const need = visible.value ? HIDE_AT : SHOW_AT;
  // A root with no box belongs to a hidden section.
  visible.value = props.groups.length >= 2
    && rootRect.width > 0
    && scroller.clientHeight > 0
    && scroller.scrollHeight >= scroller.clientHeight * need;

  sections = [];
  for (const group of props.groups) {
    const el = sectionOf(root, group.key);
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    sections.push({ key: group.key, top: rect.top - rootRect.top, height: rect.height });
  }

  const box = isPage()
    ? { top: 0, bottom: window.innerHeight, right: window.innerWidth }
    : scroller.getBoundingClientRect();
  const scrollbar = isPage() ? 0 : Math.max(0, scroller.offsetWidth - scroller.clientWidth);
  // The column starts level with the first group, clear of the title, the sort bar and a Space's own row.
  const firstGroup = sections.length ? rootRect.top + sections[0]!.top - box.top + (isPage() ? 0 : scroller.scrollTop) : 0;
  const inset = overlay.value ? headerHeight() : Math.max(headerHeight(), Math.min(firstGroup, scroller.clientHeight * 0.35));
  place.value = {
    top: `${Math.max(box.top, 0) + inset}px`,
    bottom: `${Math.max(window.innerHeight - box.bottom, 0)}px`,
    right: `${Math.max(window.innerWidth - box.right, 0) + scrollbar}px`,
    // The overlay rail of the Gallery leaves room for its own header; here `top` already does.
    '--dp-top-h': '0px',
  };
  const free = box.right - scrollbar - rootRect.right;
  setGutter(visible.value && !overlay.value ? Math.max(0, Math.ceil(RAIL - free)) : 0);
  update();
}

function scheduleMeasure(): void {
  if (measureFrame) return;
  measureFrame = requestAnimationFrame(() => {
    measureFrame = 0;
    measure();
  });
}

function onScroll(): void {
  if (scrollFrame) return;
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0;
    activity.value += 1;
    update();
  });
}

function jump(key: string, frac: number): void {
  if (!scroller || !props.root) return;
  const el = sectionOf(props.root, key);
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const top = Math.max(0, scroller.scrollTop + rect.top - viewTop() - headerHeight() + frac * rect.height);
  // `instant` overrides a CSS smooth scroll: the feed must follow the finger.
  if (typeof scroller.scrollTo === 'function') scroller.scrollTo({ top, behavior: 'instant' });
  else scroller.scrollTop = top;
  current.value = { key, frac };
}

function detach(): void {
  listenTarget?.removeEventListener('scroll', onScroll);
  window.removeEventListener('resize', scheduleMeasure);
  observer?.disconnect();
  observer = null;
  cancelAnimationFrame(scrollFrame);
  cancelAnimationFrame(measureFrame);
  scrollFrame = 0;
  measureFrame = 0;
  setGutter(0);
  scroller = null;
  listenTarget = null;
  sections = [];
  visible.value = false;
}

function attach(): void {
  detach();
  const root = props.root;
  if (!root) return;
  scroller = findScroller(root);
  listenTarget = isPage() ? window : scroller;
  listenTarget.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', scheduleMeasure);
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(scheduleMeasure);
    observer.observe(root);
    observer.observe(scroller);
  }
  measure();
}

onMounted(() => {
  attach();
  watch(() => props.root, () => void nextTick(attach));
  watch(() => props.groups, () => void nextTick(measure), { deep: true });
  watch(overlay, () => void nextTick(measure));
});
onBeforeUnmount(detach);
</script>

<style scoped>
.feed-scrubber {
  position: fixed;
  display: flex;
  z-index: var(--z-sticky-chrome);
  transition: opacity 180ms cubic-bezier(0.23, 1, 0.32, 1);
}
@starting-style {
  .feed-scrubber {
    opacity: 0;
  }
}
/* Names, not years: more room for them, and the ticks stay clear of the text. */
.feed-scrubber:not(.is-overlay) :deep(.scrub) {
  width: 88px;
}
.feed-scrubber:not(.is-overlay) :deep(.scrub-year) {
  right: 28px;
  max-width: 60px;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* The overlay rail positions itself inside this strip and takes pointers only on its thumb. */
.feed-scrubber.is-overlay {
  width: 44px;
  pointer-events: none;
}
@media (prefers-reduced-motion: reduce) {
  .feed-scrubber {
    transition: none;
  }
}
</style>

<style>
[data-feed-scrubber-gutter] {
  padding-inline-end: var(--feed-scrubber-gutter);
}
</style>
