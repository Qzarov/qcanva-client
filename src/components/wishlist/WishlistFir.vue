<template>
  <span class="wl-fir" :class="{ 'is-on': lit }" aria-hidden="true">
    <span v-for="edge in EDGES" :key="edge" class="wl-fir-bough" :class="`is-${edge}`">
      <GrowingBough :edge="edge" :lit="lit" :plant="plant" />
      <i
        v-for="([x, y], i) in lanterns[plant][edge]"
        :key="i"
        class="wl-fir-lamp"
        :style="{
          '--x': `${x}px`,
          '--y': `${y}px`,
          '--i': (edge === 'top' ? 0 : lanterns[plant].top.length) + i,
          '--tempo': 0.82 + ((i * 37 + (edge === 'top' ? 0 : 5) * 13) % 50) / 100,
        }"
      />
    </span>
  </span>
</template>

<script setup lang="ts">
import GrowingBough from './GrowingBough.vue';
import lanterns from './lanterns.json';
import type { Plant } from './botany';

defineProps<{ lit: boolean; plant: Plant }>();
const EDGES = ['top', 'corner'] as const;
</script>
