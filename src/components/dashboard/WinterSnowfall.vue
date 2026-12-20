<template>
  <div class="winter-snowfall" :class="{ 'is-home': home, 'is-editor': editor, 'document-winter-background': documentEdges }" aria-hidden="true">
    <div v-for="(flake, index) in flakes" :key="index" class="snow-track" :style="flake">
      <Snowflake v-if="index % 7 === 0" :size="documentEdges ? 15 : 12" :stroke-width="1.5" />
      <i v-else />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Snowflake } from '@lucide/vue';

const props = defineProps<{ home?: boolean; editor?: boolean; documentEdges?: boolean }>();

// Interleave left, right and centre tracks so the mobile subset keeps both margins snowy.
function trackX(i: number) {
  if (!props.documentEdges) return (i * 37.3 + 2) % 100;
  const offset = 1 + (Math.floor(i / 3) * 7.41) % 8;
  if (i % 3 === 0) return offset;
  if (i % 3 === 1) return 98 - offset;
  return 15 + (i * 29.1) % 70;
}

// A full-height track lets each flake traverse its container as the layout changes.
const flakes = computed(() => Array.from({ length: props.editor ? 64 : props.home ? 84 : 42 }, (_, i) => ({
  left: trackX(i) + '%',
  opacity: (props.documentEdges ? 0.55 : 0.26) + (i * 3 % 8) * 0.055,
  animationDuration: (props.editor ? 21 : props.home ? 14 : 8) + i * 5 % 9 + 's',
  animationDelay: -(i * 4.731 + 1) + 's',
  '--size': (props.documentEdges ? 2.2 : 1.5) + (i % 4) * 0.6 + 'px',
  '--drift': (i % 2 ? -1 : 1) * (8 + i % 13) + 'px',
})));
</script>

<style scoped>
.winter-snowfall {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  user-select: none;
  color: #effbff;
}
.winter-snowfall.is-home {
  position: fixed;
  z-index: 0;
  color: color-mix(in srgb, #d6efff 70%, var(--ui-text));
}
.winter-snowfall.is-editor {
  color: color-mix(in srgb, #d6efff 70%, var(--ui-text));
  opacity: .8;
}
.winter-snowfall.document-winter-background {
  position: fixed;
  opacity: 1;
  color: color-mix(in srgb, #8dcfff 52%, var(--ui-text));
  mask-image: linear-gradient(to right, #000 5%, rgb(0 0 0 / .1) 11%,
    rgb(0 0 0 / .1) 89%, #000 95%);
}
.snow-track {
  position: absolute;
  top: 0;
  height: 100%;
  animation: winter-fall linear infinite;
}
.snow-track svg {
  filter: drop-shadow(0 0 1px #559ac4);
  animation: winter-spin 13s linear infinite;
}
.snow-track i {
  display: block;
  width: var(--size);
  height: var(--size);
  border-radius: 50%;
  background: currentColor;
  box-shadow: 0 0 2px #79bae2;
}
@keyframes winter-fall {
  from { transform: translate3d(0, -14px, 0); }
  35% { transform: translate3d(var(--drift), 35%, 0); }
  75% { transform: translate3d(0, 75%, 0); }
  to { transform: translate3d(var(--drift), 100%, 0); }
}
@keyframes winter-spin {
  to { transform: rotate(360deg); }
}
@media (max-width: 640px) {
  .is-home .snow-track:nth-child(n + 43),
  .is-editor .snow-track:nth-child(n + 33) { display: none; }
}
@media print {
  .winter-snowfall { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .snow-track, .snow-track svg { animation-play-state: paused; }
}
</style>

<style>
:root[data-theme='light'] .winter-snowfall.is-home {
  color: color-mix(in srgb, #6fbce8 62%, var(--ui-text));
}
</style>
