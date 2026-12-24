<!--
  The curtain of a feed that scrolls inside the page, as the Gallery has it: a gradient under the
  top bar with the name of the section on screen, and the sort pill lying on it.

  Sections are found by `[data-feed-group="<key>"]` inside `root`; their own heads stay in the flow
  with their buttons. While a head is under the curtain its section carries `data-feed-current`
  (the curtain already says its name) or `data-feed-entering` (its buttons give way to the pill).
-->
<template>
  <div ref="markEl" class="feed-curtain-mark" aria-hidden="true"></div>
  <div ref="el" v-bind="$attrs" class="feed-curtain" :class="{ 'is-stuck': stuck, 'is-row': row }" data-feed-curtain>
    <div class="feed-curtain-shade" :style="bleed" aria-hidden="true"></div>
    <div class="feed-curtain-window" aria-hidden="true">
      <div v-if="stuck && current" class="feed-curtain-name" :style="{ transform: `translateY(${push}px)` }" data-feed-curtain-name>
        <span class="feed-curtain-title">{{ current.title }}</span>
        <span class="feed-curtain-count">{{ current.count }}</span>
      </div>
    </div>
    <div v-if="$slots.default" class="feed-curtain-sort" data-feed-float-sort><slot /></div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { findFeedScroller } from '../../dashboard/feed-scroller';

defineOptions({ inheritAttrs: false });
const props = defineProps<{
  root: HTMLElement | null;
  groups: ReadonlyArray<{ key: string; title: string; count: number | string }>;
  /** Keeps a line of its own at rest: there is no section head beside it. */
  row?: boolean;
}>();

/** The line the name and the pill stand on; the shade runs a little lower. */
const LINE = 44;

const markEl = ref<HTMLElement | null>(null);
const el = ref<HTMLElement | null>(null);
const stuck = ref(false);
const currentKey = ref<string | null>(null);
const push = ref(0);
const bleed = shallowRef<Record<string, string>>({});
const current = computed(() => props.groups.find((group) => group.key === currentKey.value) ?? null);

let target: HTMLElement | Window | null = null;
let scroller: HTMLElement | null = null;
let observer: ResizeObserver | null = null;
let frame = 0;

function update(): void {
  const bar = el.value;
  if (!bar || !markEl.value) return;
  const top = bar.getBoundingClientRect().top;
  // At rest the curtain stands exactly on its mark.
  stuck.value = markEl.value.getBoundingClientRect().top < top - 1;
  const sections = props.root ? [...props.root.querySelectorAll<HTMLElement>('[data-feed-group]')] : [];
  let at: HTMLElement | null = null;
  let next: HTMLElement | null = null;
  if (stuck.value) {
    for (const section of sections) {
      if (section.getBoundingClientRect().top <= top + 1) at = section;
      else { next = section; break; }
    }
  }
  const nextTop = next ? next.getBoundingClientRect().top - top : Infinity;
  for (const section of sections) {
    section.toggleAttribute('data-feed-current', section === at);
    section.toggleAttribute('data-feed-entering', section === next && nextTop < LINE);
  }
  currentKey.value = at?.dataset.feedGroup ?? null;
  // The coming head pushes the name out instead of running into it.
  push.value = Math.min(0, Math.round(nextTop - LINE));
}

function measure(): void {
  const bar = el.value;
  if (!bar || !scroller) return;
  const own = bar.getBoundingClientRect();
  const box = scroller.getBoundingClientRect();
  bleed.value = {
    left: `${Math.min(0, Math.round(box.left - own.left))}px`,
    right: `${Math.min(0, Math.round(own.right - box.left - scroller.clientWidth))}px`,
  };
  update();
}

function onScroll(): void {
  if (frame) return;
  frame = requestAnimationFrame(() => { frame = 0; update(); });
}

onMounted(() => {
  if (!el.value) return;
  scroller = findFeedScroller(el.value);
  target = scroller === document.scrollingElement || scroller === document.documentElement ? window : scroller;
  target.addEventListener('scroll', onScroll, { passive: true });
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure);
    observer.observe(el.value);
    observer.observe(scroller);
  }
  measure();
});
watch(() => [props.root, props.groups], () => { void nextTick(update); });
onBeforeUnmount(() => {
  target?.removeEventListener('scroll', onScroll);
  observer?.disconnect();
  if (frame) cancelAnimationFrame(frame);
});
</script>
