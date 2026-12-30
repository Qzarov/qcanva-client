<script setup lang="ts">
import { ref } from 'vue'

defineProps<{ variant: 'synthesis' | 'photon' }>()
const loaded = ref(false)
</script>

<template>
  <picture class="startup-planet" :class="{ 'photon-pending': variant === 'photon' && !loaded }" aria-hidden="true">
    <source
      media="(prefers-reduced-motion: no-preference)"
      :srcset="variant === 'photon' ? '/q-photon.webp' : '/q-orbit-motion.webp?v=2'"
    />
    <img src="/q-orbit.webp" alt="" @load="loaded = true" />
  </picture>
</template>

<style scoped>
/* Keep the first frame in place while a cold request downloads the orbit. */
@media (prefers-reduced-motion: no-preference) {
  .photon-pending {
    background: center / contain no-repeat url('/q-photon-start.webp');
  }

  .photon-pending > img {
    visibility: hidden;
  }
}
</style>
