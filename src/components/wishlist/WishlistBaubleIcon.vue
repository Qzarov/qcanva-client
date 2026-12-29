<template>
  <span ref="root" class="wl-bauble-icon live-bauble" aria-hidden="true">
    <WishlistBauble ref="bauble" />
  </span>
</template>

<script setup lang="ts">
import { inject, onMounted, onBeforeUnmount, ref, useId } from 'vue';
import { WISHLIST_FIRE_KEY } from '../../composables/useWishlistFireShader';
import WishlistBauble from './WishlistBauble.vue';

const fire = inject(WISHLIST_FIRE_KEY)!;
const root = ref<HTMLElement>();
const bauble = ref<InstanceType<typeof WishlistBauble>>();
const id = 'filter-' + useId();
onMounted(() => fire.registerCard(id, root.value!, bauble.value?.flameCanvasRef ?? null, true, -1));
onBeforeUnmount(() => fire.unregisterCard(id, root.value));
</script>
