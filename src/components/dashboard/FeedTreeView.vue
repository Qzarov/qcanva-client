<template><div data-feed-tree /></template>
<script setup lang="ts">
import type { FeedTreeNode } from '../../dashboard/feed-tree';
defineProps<{ nodes: FeedTreeNode[]; selectedKeys: readonly string[]; previewOf?: (node: FeedTreeNode) => string | null; emptyText?: string }>();
defineEmits<{ open: [node: FeedTreeNode]; 'update:selectedKeys': [keys: string[]]; 'node-contextmenu': [node: FeedTreeNode, event: MouseEvent]; 'children-loaded': [nodes: FeedTreeNode[]] }>();
defineExpose({ collapseAll: () => {} });
</script>
