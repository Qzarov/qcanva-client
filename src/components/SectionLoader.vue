<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { planetEnabled } from '../brand/planet'
import { useLoaderFade } from '../brand/loaderFade'
import PlanetMotion from './PlanetMotion.vue'
import RevealScan from './RevealScan.vue'

const props = defineProps<{ scan?: boolean }>()

// Keep the existing label and navigation available during short or partial loads.
const panel = ref<HTMLElement | null>(null)
useLoaderFade('section', () => panel.value)
const showEffect = ref(false)
let timer: number | undefined
onMounted(() => {
  if (!planetEnabled()) return
  timer = window.setTimeout(async () => {
    showEffect.value = true
    if (props.scan) return
    await nextTick()
    if (panel.value) window.qSpaceFlight?.(panel.value)
  }, 160)
})
onBeforeUnmount(() => window.clearTimeout(timer))
</script>

<template>
  <div role="status" :class="{ 'section-scanning': scan && showEffect }">
    <RevealScan v-if="showEffect && scan" />
    <div v-else-if="showEffect" ref="panel" class="section-flight" aria-hidden="true">
      <PlanetMotion variant="photon" class="section-loading-planet" />
    </div>
    <slot />
  </div>
</template>

<style scoped>
.section-scanning { padding: 0 0 16px; width: 100%; }
.section-loading-planet { display: block; width: 100%; height: 100%; }

.section-flight {
  position: relative;
  width: min(272px, 100%, 45vh);
  aspect-ratio: 1;
  margin: 0 auto 8px;
  pointer-events: none;
}

@media (prefers-reduced-motion: no-preference) {
  .section-flight { animation: section-appear 260ms cubic-bezier(.22, .7, .25, 1) both; }
  @keyframes section-appear { from { opacity: 0; } }
}
</style>
