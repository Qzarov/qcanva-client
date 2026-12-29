<template>
  <canvas
    ref="surface"
    class="twig-growth"
    :data-plant="plant"
    :width="(wide ? 268 : 242) * density"
    :height="(wide ? 122 : 81) * density"
  />
</template>
<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount, watch } from 'vue';
import { branches, type Plant } from './botany';
const props = defineProps<{ edge: 'top' | 'corner'; lit: boolean; plant: Plant }>();
const wide = props.edge === 'corner';
const art = computed(() => branches(props.plant)[props.edge]);
// Boughs are displayed at approximately half their design width.
const density = window.devicePixelRatio <= 1.5 ? 1.5 : window.devicePixelRatio <= 2 ? 2 : 2.5;
const surface = ref<HTMLCanvasElement>();
const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
let bough: HTMLElement, card: HTMLElement, ctx: CanvasRenderingContext2D | null;
let frame = 0,
  lastTime = 0,
  elapsed = 0,
  lag = 0;
const smooth = (v: number) => v * v * (3 - 2 * v);

function halt() {
  cancelAnimationFrame(frame);
  bough.removeAttribute('data-growing');
  bough.removeAttribute('data-garland');
}
function draw(t: number) {
  if (ctx) art.value.draw(ctx, t);
}
function settle() {
  halt();
  if (props.lit && !card.dataset.sprouting) draw(1);
}
function onTextureLoad() {
  if (!bough.dataset.growing) settle();
}
function update(now: number) {
  if (
    !props.lit ||
    reduced?.matches ||
    card.dataset.sprouting
  ) {
    settle();
    return;
  }
  // Smooth a missed frame and catch up gently. Never leave the branches
  // growing seconds after the star has landed on a slow compositor.
  const delta = Math.max(0, now - lastTime);
  const defer = Math.max(0, delta - 80) * 0.42;
  const nextLag = Math.min(260, Math.max(0, lag - delta * 0.26) + defer);
  elapsed += delta + lag - nextLag;
  lag = nextLag;
  lastTime = now;
  const progress = Math.max(0, elapsed / (props.plant === 'rowan' ? 3440 : 3650));
  if (!progress) {
    frame = requestAnimationFrame(update);
    return;
  }
  if (progress >= 1) {
    settle();
    return;
  }
  // A gentle start and finish with steady growth while the buds unfold.
  const t = progress * 0.58 + smooth(progress) * 0.42;
  draw(t);
  if (t > 0.83 && !card.dataset.gathering && !bough.dataset.garland) bough.dataset.garland = 'on';
  frame = requestAnimationFrame(update);
}
function bloom() {
  if (!ctx || !props.lit || reduced?.matches || document.hidden) {
    settle();
    return;
  }
  halt();
  ctx.resetTransform();
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  bough.dataset.growing = 'true';
  lastTime = Number(document.timeline?.currentTime ?? performance.now());
  lag = 0;
  elapsed = wide ? -375 : -155;
  frame = requestAnimationFrame(update);
}
function onVisibility() {
  if (document.hidden && bough.dataset.growing) settle();
}
onMounted(() => {
  bough = surface.value!.parentElement!;
  card = bough.closest('.wl-card')!;
  ctx = surface.value!.getContext('2d', { willReadFrequently: true });
  art.value.image.addEventListener('load', onTextureLoad);
  card.addEventListener('wl-bloom', bloom);
  reduced?.addEventListener('change', settle);
  document.addEventListener('visibilitychange', onVisibility);
  settle();
});
watch(() => [props.lit, props.plant], settle, { flush: 'post' });
onBeforeUnmount(() => {
  halt();
  art.value.image.removeEventListener('load', onTextureLoad);
  card.removeEventListener('wl-bloom', bloom);
  reduced?.removeEventListener('change', settle);
  document.removeEventListener('visibilitychange', onVisibility);
});
</script>
