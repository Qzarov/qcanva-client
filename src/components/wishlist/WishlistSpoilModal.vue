<template>
  <UiModal ref="modal" class="wl-modal wl-spoil-modal" :class="{ 'wl-spoil-winter': winterVisible }"
    :aria-describedby="descriptionId" backdrop-class="wl-modal-backdrop" :label="t('wlSpoilQuestion')" @close="emit('cancel')" @keydown.tab="trapTab">
    <header class="wl-modal-head">
      <WinterGarland v-if="winterVisible" header class="wl-spoil-garland" />
      <h2>{{ t('wlSpoilQuestion') }}</h2>
      <UiIconButton :label="t('wlClose')" variant="clear" class="wl-close-btn" data-testid="modal-close" @click="emit('cancel')">
        <X :size="20" aria-hidden="true" />
      </UiIconButton>
    </header>
    <div :id="descriptionId" class="wl-spoil-description">
      <p class="wl-spoil-hint">{{ t('wlSpoilHint') }}</p>
      <p class="wl-spoil-item"><Gift :size="17" aria-hidden="true" /><span>{{ itemTitle }}</span></p>
    </div>
    <div class="wl-spoil-actions">
      <UiButton variant="subtle" data-spoil="cancel" data-autofocus @click="emit('cancel')">
        <Lock :size="16" aria-hidden="true" />
        <span>{{ t('wlSpoilNo') }}</span>
      </UiButton>
      <UiButton variant="subtle" data-spoil="status" @click="emit('status')">
        <BookmarkCheck :size="16" aria-hidden="true" />
        <span>{{ t('wlSpoilStatus') }}</span>
      </UiButton>
      <UiButton variant="subtle" data-spoil="who" @click="emit('who')">
        <Users :size="16" aria-hidden="true" />
        <span>{{ t('wlSpoilWho') }}</span>
      </UiButton>
    </div>
  </UiModal>
</template>

<script setup lang="ts">
import { ref, useId } from 'vue';
import { BookmarkCheck, Gift, Lock, Users, X } from '@lucide/vue';
import WinterGarland from '../dashboard/WinterGarland.vue';
import { useWinterTheme } from '../../composables/useWinterTheme';
import { useI18n } from '../../composables/useI18n';
import UiButton from '../ui/UiButton.vue';
import UiIconButton from '../ui/UiIconButton.vue';
import UiModal from '../ui/UiModal.vue';
import { useWishlistDialog } from './useWishlistDialog';

/** Asks before a gift's status or givers are revealed; only emits - the board calls the API. */
defineProps<{ itemTitle: string }>();
const emit = defineEmits<{ cancel: []; status: []; who: [] }>();
const { t } = useI18n();
const { winterVisible } = useWinterTheme();
const descriptionId = useId();

const modal = ref<{ root: HTMLElement | null } | null>(null);
const { trapTab } = useWishlistDialog(modal, () => emit('cancel'));
</script>
