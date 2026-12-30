<script setup lang="ts">
import { logoUrl, planetEnabled } from '../brand/planet'
</script>

<template>
  <img v-if="planetEnabled()" :src="logoUrl()" alt="" aria-hidden="true" class="q-mark q-mark-planet" />
  <svg v-else class="q-mark" viewBox="18 52 476 410" aria-hidden="true">
    <defs>
      <linearGradient id="q-mark-l" x1="256" y1="85" x2="50" y2="434" gradientUnits="userSpaceOnUse">
        <stop class="q-hi" offset="0" /><stop class="q-mid" offset=".34" /><stop class="q-lit" offset=".62" /><stop class="q-low" offset="1" />
      </linearGradient>
      <linearGradient id="q-mark-r" x1="256" y1="85" x2="462" y2="434" gradientUnits="userSpaceOnUse">
        <stop class="q-low" offset="0" /><stop class="q-lit" offset=".48" /><stop class="q-mid" offset=".7" /><stop class="q-low" offset="1" />
      </linearGradient>
      <linearGradient id="q-mark-b" x1="50" y1="434" x2="462" y2="434" gradientUnits="userSpaceOnUse">
        <stop class="q-low" offset="0" /><stop class="q-lit" offset=".5" /><stop class="q-low" offset="1" />
      </linearGradient>
    </defs>
    <path class="q-rim" d="M256 60 20 453H492Z" />
    <path fill="url(#q-mark-l)" d="M256 85 50 434 145 380 256 180Z" />
    <path fill="url(#q-mark-r)" d="M256 85 462 434 370 380 256 180Z" />
    <path fill="url(#q-mark-b)" d="M50 434H462L370 380H145Z" />
    <path class="q-in" d="M256 180 145 380 188 355 256 235ZM256 180 370 380 325 355 256 235ZM145 380H370L325 355H188Z" />
    <path class="q-line" d="M256 85 50 434H462ZM256 180 145 380H370ZM256 235 188 355H325ZM256 85V235M50 434 188 355M462 434 325 355" />
    <path class="q-hole" d="M256 235 188 355H325Z" />
  </svg>
</template>

<style scoped>
.q-mark-planet { object-fit: contain; }
.q-mark {
  --q: var(--ui-brand, #44cf6e);
  display: block;
  overflow: visible;
}
.q-hi { stop-color: color-mix(in srgb, var(--q) 72%, #bff3e2); }
.q-lit { stop-color: color-mix(in srgb, var(--q) 90%, #fff); }
.q-mid { stop-color: color-mix(in srgb, var(--q) 62%, #08322c); }
.q-low { stop-color: color-mix(in srgb, var(--q) 30%, #04211f); }
.q-rim { fill: color-mix(in srgb, var(--q) 52%, #06302a); }
.q-in { fill: color-mix(in srgb, var(--q) 30%, #03201b); }
.q-line {
  fill: none;
  stroke: color-mix(in srgb, var(--q) 74%, #d8ffef);
  stroke-width: 11;
  stroke-linejoin: round;
}
.q-hole { fill: var(--q-mark-hole, #020403); }
</style>
