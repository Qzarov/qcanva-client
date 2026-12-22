<template><div data-feed-layout-toggle /></template>
<script setup lang="ts">
defineProps<{ mode: 'feed' | 'tree' }>();
defineEmits<{ 'update:mode': [mode: 'feed' | 'tree'] }>();
</script>
