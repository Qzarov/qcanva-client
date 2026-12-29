<script setup lang="ts">
import { computed, nextTick, watch } from 'vue'
import { Maximize2, MessageCircle, Minimize2, X } from '@lucide/vue'
import { useI18n } from '../../composables/useI18n'
import { useTelegram } from '../../telegram/context'
import ChatPanel from '../ChatPanel.vue'
import UiButton from '../ui/UiButton.vue'
import UiIconButton from '../ui/UiIconButton.vue'
import TelegramChatRows from './TelegramChatRows.vue'
import TelegramAttachments from './TelegramAttachments.vue'
import TelegramDialogs from './TelegramDialogs.vue'
import { useChatMotion } from './useChatMotion'
import { chatRows } from './chatRows'
import './chat-motion.css'

const props = defineProps<{ drawerOpen: boolean }>()
const { t } = useI18n()
const tg = useTelegram()
const { track, panelEl, mobile, shown, shade, phase, pullOffset, scrollingFiles } = useChatMotion(props)
const rows = computed(() =>
  chatRows(tg.messages).map((row) =>
    row.restricted ? { ...row, text: t('tgPanelRestricted'), attachments: [] } : row,
  ),
)

// The first page may arrive after openChat has already tried to reveal it.
watch(
  () => rows.value.length,
  (count, old) => {
    if (!old && count && tg.active && tg.conversation !== null) tg.reveal()
  },
  { flush: 'post' },
)

function toggleExpanded() {
  tg.expanded = !tg.expanded
  tg.reveal()
}

function close() {
  tg.panel = false
  tg.expanded = false
}

async function earlier() {
  const list = panelEl.value?.querySelector<HTMLElement>('.chat-messages')
  if (!list || tg.loadingMessages) return
  const previous = list.scrollHeight
  const position = list.scrollTop
  await tg.loadMoreMessages()
  await nextTick()
  if (list.isConnected) list.scrollTop = position + list.scrollHeight - previous
}
</script>
<template>
  <UiIconButton
    v-if="mobile && !tg.preview && !tg.modal && !drawerOpen"
    variant="clear"
    class="tg-pull"
    data-tg-pull
    :style="{ top: 'calc(50% + ' + pullOffset + 'px)' }"
    :class="{ 'is-away': tg.panel || phase === 'dragging' || scrollingFiles }"
    :inert="tg.panel"
    :aria-hidden="tg.panel"
    :label="tg.chat !== null ? t('tgPanelOpen') : t('tgPanelOpenList')"
    :title="t('tgPanelPull')"
    @click.stop="tg.openChat()"
  >
    <span class="tg-grip" aria-hidden="true"><MessageCircle :size="17" :stroke-width="2" /></span>
  </UiIconButton>
  <button
    v-if="mobile && shown"
    class="tg-veil"
    type="button"
    :style="shade"
    :aria-label="t('tgPanelClose')"
    tabindex="-1"
    @click.stop="close"
  />
  <div
    ref="track"
    class="tg-track"
    :class="{ 'is-pager': mobile, 'is-shown': shown }"
    :data-phase="phase"
    :inert="mobile && !tg.panel"
    :aria-hidden="mobile && !tg.panel ? 'true' : undefined"
  >
    <Transition name="tg-side" :css="!mobile">
      <aside
        v-if="mobile || (tg.active && tg.connected && tg.panel)"
        ref="panelEl"
        class="tg-chat"
        :class="{ 'tg-full': mobile || tg.full }"
        :aria-label="t('tgPanelConversation')"
        :data-winter-frost="mobile ? '' : undefined"
      >
        <header>
          <strong>{{ tg.conversation === null ? t('tgPanelChats') : tg.conversationLabel }}</strong>
          <UiIconButton
            v-if="tg.wide"
            :label="tg.split ? t('driveExpand') : t('driveCollapse')"
            @click="toggleExpanded"
          >
            <Maximize2 v-if="tg.split" :size="15" /><Minimize2 v-else :size="15" />
          </UiIconButton>
          <UiIconButton v-if="!mobile" :label="t('close')" @click="close"><X :size="16" /></UiIconButton>
        </header>
        <TelegramChatRows v-if="tg.conversation === null" :peers="tg.chosen" @choose="tg.openChat(null, $event)" />
        <ChatPanel
          v-else
          :key="tg.conversation"
          :messages="rows"
          manual-scroll
          :can-post="false"
          :can-attach="false"
          :attached-node="null"
        >
          <template #history-start>
            <UiButton v-if="tg.hasMoreMessages" block size="sm" :loading="tg.loadingMessages" @click="earlier">{{
              t('tgPanelEarlier')
            }}</UiButton>
            <p v-if="tg.error" class="tg-chat-error" role="alert">{{ tg.error }}</p>
          </template>
          <template #empty>{{ tg.loadingMessages ? t('loading') : tg.error ? '' : t('chatNoMessages') }}</template>
          <template #attachment="{ message }">
            <TelegramAttachments
              v-if="message.attachments.length"
              :shown="shown"
              :items="message.attachments"
              :date="message.date"
            />
          </template>
        </ChatPanel>
      </aside>
    </Transition>
  </div>
  <TelegramDialogs />
</template>
