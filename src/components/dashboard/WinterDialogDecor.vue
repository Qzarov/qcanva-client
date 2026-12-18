<template>
  <div class="winter-dialog-decor" aria-hidden="true">
    <WinterSnowfall />
    <WinterGarland />
  </div>
</template>

<script setup lang="ts">
import WinterGarland from './WinterGarland.vue';
import WinterSnowfall from './WinterSnowfall.vue';
</script>

<style scoped>
.winter-dialog-decor {
  position: absolute;
  inset: 0;
  overflow: hidden;
  z-index: -1;
  pointer-events: none;
  user-select: none;
}
</style>
