<!-- «A new Space»: the Space's planet with a plus beside it. -->
<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    :stroke-width="strokeWidth"
    stroke-linecap="round"
    stroke-linejoin="round"
    class="lucide space-plus-icon"
    aria-hidden="true"
    data-space-plus-icon
  >
    <!-- The planet of SpaceIcon, a little smaller and lower, so the plus has its own corner. -->
    <g transform="translate(.4 5) scale(.8)" :stroke-width="Number(strokeWidth) / 0.8">
      <circle cx="12" cy="12" r="7" />
      <path d="M5.3 9.7C3 11.4 1.700 13.100 2.200 14.400c.7 1.900 5.700 1.600 11-.500s9-5.300 8.300-7.100c-.400-1.100-2.200-1.500-4.700-1.100" />
    </g>
    <path d="M18.5 2v6M15.5 5h6" />
  </svg>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ size?: number | string; strokeWidth?: number | string }>(), { size: 16, strokeWidth: 2 });
</script>
