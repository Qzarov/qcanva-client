<template>
  <WishlistModalShell :title="t('wlSpoilQuestion')" @close="emit('cancel')">
    <p class="wl-spoil-item">{{ itemTitle }}</p>
    <div class="wl-spoil-actions">
      <button type="button" class="wl-btn wl-btn-primary" data-spoil="cancel" data-autofocus @click="emit('cancel')">{{ t('wlSpoilNo') }}</button>
      <button type="button" class="wl-btn" data-spoil="status" @click="emit('status')">{{ t('wlSpoilStatus') }}</button>
      <button type="button" class="wl-btn wl-btn-danger" data-spoil="who" @click="emit('who')">{{ t('wlSpoilWho') }}</button>
    </div>
  </WishlistModalShell>
</template>

<script setup lang="ts">
import { useI18n } from '../../composables/useI18n';
import WishlistModalShell from './WishlistModalShell.vue';

/** Asks before a gift's status or givers are revealed; only emits - the board calls the API. */
defineProps<{ itemTitle: string }>();
const emit = defineEmits<{ cancel: []; status: []; who: [] }>();
const { t } = useI18n();
</script>
