<template>
  <!-- Whose Space: the owner's letters for another person's, a crown in an accent ring for one's own. -->
  <span
    class="space-owner-mark"
    :class="{ 'is-mine': mine, 'is-corner': corner }"
    role="img"
    :aria-label="label"
    :title="label"
    :data-space-owner-mark="mine ? 'mine' : initials ? 'other' : 'unknown'"
  >
    <Crown v-if="mine" :size="corner ? 9 : 11" :stroke-width="2.4" aria-hidden="true" />
    <span v-else-if="initials" aria-hidden="true">{{ initials }}</span>
    <UserRound v-else :size="corner ? 9 : 11" aria-hidden="true" />
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Crown, UserRound } from '@lucide/vue';
import { spaceOwnerLabel, spaceOwnerInitials } from '../composables/useSpaceOwners';
import { useI18n } from '../composables/useI18n';

const props = defineProps<{ mine: boolean; name?: string | null; /** A badge on a cover: one letter. */ corner?: boolean }>();
const { t } = useI18n();
const label = computed(() => spaceOwnerLabel(props.mine, props.name, t));
const initials = computed(() => spaceOwnerInitials(props.name, props.corner ? 1 : 2));
</script>

<style scoped>
.space-owner-mark {
  display: inline-grid;
  flex: none;
  place-items: center;
  box-sizing: border-box;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-surface-solid);
  color: var(--ui-text);
  font-size: 9px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: 0.02em;
}
.space-owner-mark.is-mine {
  border: 1.5px solid var(--ui-glass-accent-text);
  color: var(--ui-glass-accent-text);
}
.space-owner-mark.is-corner {
  position: absolute;
  right: -5px;
  bottom: -4px;
  width: 15px;
  height: 15px;
}
</style>
