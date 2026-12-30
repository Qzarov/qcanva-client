<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { planetEnabled } from '../brand/planet'
import { useLoaderFade } from '../brand/loaderFade'
import PlanetMotion from './PlanetMotion.vue'

// Keep the existing label and navigation available during short or partial loads.
const root = ref<HTMLElement | null>(null)
useLoaderFade('section', () => root.value?.querySelector('picture') ?? null)
const showPlanet = ref(false)
let timer: number | undefined
onMounted(() => {
  if (planetEnabled()) timer = window.setTimeout(() => { showPlanet.value = true }, 160)
})
onBeforeUnmount(() => window.clearTimeout(timer))
</script>

<template>
  <div ref="root" role="status">
    <PlanetMotion v-if="showPlanet" variant="photon" class="section-loading-planet" />
    <slot />
  </div>
</template>

<style scoped>
.section-loading-planet {
  display: block;
  width: min(272px, 100%, 45vh);
  aspect-ratio: 1;
  margin: 0 auto 8px;
  pointer-events: none;
}

@media (prefers-reduced-motion: no-preference) {
  .section-loading-planet { animation: section-appear 260ms cubic-bezier(.22, .7, .25, 1) both; }
  @keyframes section-appear { from { opacity: 0; } }
}
</style>
