<template><div data-space-info-bar /></template>
<script setup lang="ts">
defineProps<{ spaceId: string; mode: 'files' | 'media'; refreshToken?: number }>();
defineEmits<{ share: [spaceId: string]; close: []; renamed: []; removed: []; add: [event: MouseEvent]; feedback: [kind: 'success' | 'error', message: string] }>();
</script>
