<script setup lang="ts">
import { Bookmark, Check, UsersRound } from '@lucide/vue'
import { useI18n } from '../../composables/useI18n'
import type { TelegramChat } from '../../telegram/history'
import { useTelegram } from '../../telegram/context'
import UiButton from '../ui/UiButton.vue'

defineProps<{ peers: readonly TelegramChat[]; picking?: boolean; more?: boolean }>()
const draft = defineModel<number[]>({ default: () => [] })
const emit = defineEmits<{ choose: [id: number] }>()
const tg = useTelegram()
const { t } = useI18n()
const kinds = {
  saved: 'tgPanelSaved',
  private: 'tgPanelPrivate',
  group: 'tgPanelGroup',
  channel: 'tgPanelChannel',
  other: 'chat',
} as const
</script>
<template>
  <TransitionGroup name="tg-peer" tag="div" class="tg-peers">
    <component
      :is="picking ? 'label' : 'button'"
      v-for="chat in peers"
      :key="chat.id"
      :type="picking ? undefined : 'button'"
      class="card-menu-item"
      :data-peer-id="chat.id"
      @click="!picking && emit('choose', chat.id)"
    >
      <span class="tg-peer-icon">
        <Bookmark v-if="chat.kind === 'saved'" :size="17" /><UsersRound v-else :size="17" />
      </span>
      <span
        >{{ chat.title }}<small>{{ t(kinds[chat.kind]) }}</small></span
      >
      <input v-if="picking" type="checkbox" :value="chat.id" v-model="draft" />
      <Check v-else-if="tg.chat === chat.id" :size="16" />
    </component>
    <p v-if="!peers.length" key="empty" role="status">{{ tg.loadingChats ? t('loading') : t('tgPanelNone') }}</p>
    <UiButton v-if="more" key="more" block :loading="tg.loadingChats" @click="tg.loadMoreChats()">{{
      t('loadMore')
    }}</UiButton>
  </TransitionGroup>
</template>
