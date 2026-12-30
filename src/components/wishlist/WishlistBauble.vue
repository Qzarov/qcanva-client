<template>
  <span class="wl-bauble-back" aria-hidden="true" />
  <canvas ref="flameCanvasRef" class="wl-flame-canvas" aria-hidden="true" />
  <span class="wl-bauble-front" aria-hidden="true">
    <svg class="wl-bauble-hanger" viewBox="0 0 18 14" aria-hidden="true">
      <circle cx="9" cy="1.8" r="1.6" fill="#f3dd9e" stroke="#8b6724" stroke-width="0.6" />
      <line x1="9" y1="3.2" x2="9" y2="6.1" stroke="#e5c882" stroke-width="1.2" stroke-linecap="round" />
      <circle cx="9" cy="7.3" r="1.7" fill="none" stroke="#f5dfa2" stroke-width="1.1" />
      <path
        d="M4.3 12.1 L4.9 8.9 C5.0 8.4, 5.5 8.2, 6.1 8.2 L11.9 8.2 C12.5 8.2, 13.0 8.4, 13.1 8.9 L13.7 12.1 C12.1 11.3, 10.6 11.0, 9.0 11.0 C7.4 11.0, 5.9 11.3, 4.3 12.1 Z"
        fill="url(#bauble-gold-cap)"
        stroke="#8b6724"
        stroke-width="0.55"
      />
      <path
        class="wl-bauble-snow"
        d="M1.2 13.3 C2.5 10.9, 4.8 10.3, 6.8 10.8 C7.6 9.7, 10.4 9.7, 11.2 10.8 C13.2 10.3, 15.5 10.9, 16.8 13.3 C14.5 12.1, 11.8 11.6, 9.0 11.6 C6.2 11.6, 3.5 12.1, 1.2 13.3 Z"
        fill="#ffffff"
      />
    </svg>
    <span class="wl-lantern-frost-base" />
  </span>
</template>

<script setup lang="ts">
import { ref } from 'vue';
const flameCanvasRef = ref<HTMLCanvasElement | null>(null);
defineExpose({ flameCanvasRef });
</script>
