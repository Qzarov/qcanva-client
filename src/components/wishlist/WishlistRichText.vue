<template>
  <span class="wl-rich-text">
    <template v-for="(token, index) in tokens" :key="index">
      <a v-if="token.type === 'link'" :href="token.href" target="_blank" rel="noopener noreferrer nofollow">{{ token.value }}</a>
      <template v-else>{{ token.value }}</template>
    </template>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { tokenizeWishlistText } from '../../utils/wishlistText';

const props = defineProps<{ text: string }>();
const tokens = computed(() => tokenizeWishlistText(props.text));
</script>
