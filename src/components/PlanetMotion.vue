<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { planetUrl } from '../brand/planet'

const props = defineProps<{ variant: 'synthesis' | 'photon' }>()
const motion = computed(() => planetUrl(props.variant === 'photon' ? 'q-photon.webp' : 'q-orbit-motion.webp'))
const image = ref<HTMLImageElement>()
const loaded = ref(false)
const pending = computed(() => props.variant === 'photon' && !loaded.value)
watch(motion, () => { loaded.value = false })

function onLoad(event: Event) {
  // An earlier palette's detached img can finish after its replacement.
  if (event.currentTarget === image.value) loaded.value = true
}
</script>

<template>
  <picture
    :key="motion"
    class="startup-planet"
    :class="{ 'photon-pending': pending }"
    :style="pending ? { '--photon-poster': `url(${planetUrl('q-photon-start.webp')})` } : undefined"
    aria-hidden="true"
  >
    <source media="(prefers-reduced-motion: no-preference)" :srcset="motion" />
    <img ref="image" :src="planetUrl('q-orbit.webp')" alt="" @load="onLoad" />
  </picture>
</template>

<style scoped>
/* Keep the first frame in place while a cold request downloads the orbit. */
@media (prefers-reduced-motion: no-preference) {
  .photon-pending {
    background: center / contain no-repeat var(--photon-poster);
  }

  .photon-pending > img {
    visibility: hidden;
  }
}
</style>
