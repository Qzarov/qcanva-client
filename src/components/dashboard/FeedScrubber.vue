<template><div data-feed-scrubber /></template>
<script setup lang="ts">
defineProps<{ groups: Array<{ key: string; label: string; count: number }>; kind?: 'date' | 'other'; root: HTMLElement | null }>();
</script>
