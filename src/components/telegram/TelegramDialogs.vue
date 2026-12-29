<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { QrcodeCanvas } from 'qrcode.vue'
import { Settings2, X } from '@lucide/vue'
import { useI18n } from '../../composables/useI18n'
import { useTelegram } from '../../telegram/context'
import UiButton from '../ui/UiButton.vue'
import UiIconButton from '../ui/UiIconButton.vue'
import UiInput from '../ui/UiInput.vue'
import UiModal from '../ui/UiModal.vue'
import TelegramChatRows from './TelegramChatRows.vue'

const tg = useTelegram()
const { t } = useI18n()
const onlySelected = ref(false)
const draft = ref<number[]>([])
const search = ref('')
const title = computed(
  () =>
    ({
      connect: t('tgPanelConnect'),
      account: t('tgPanelAccount'),
      quick: t('tgPanelChange'),
      pick: t('tgPanelPick'),
      auth: tg.auth.step === 'qr' ? t('tgPanelConfirm') : t('tgPanelConnect'),
      '': '',
    })[tg.modal],
)
const filtered = computed(() => {
  const query = search.value.trim().toLowerCase()
  const peers = tg.modal === 'quick' ? tg.chosen : tg.chats
  return peers.filter(
    (chat) => (!onlySelected.value || draft.value.includes(chat.id)) && chat.title.toLowerCase().includes(query),
  )
})
watch(
  () => tg.modal,
  (modal) => {
    search.value = ''
    onlySelected.value = false
    draft.value = modal === 'pick' ? [...tg.selected] : []
  },
  { immediate: true },
)

const field = ref<InstanceType<typeof UiInput> | null>(null)
const value = ref('')
const error = computed(() => {
  if (tg.modal !== 'auth') return tg.error
  return tg.auth.error || tg.error || (tg.auth.step === 'error' ? t('tgPanelLoginFailed') : '')
})
const input = computed(() => {
  switch (tg.auth.step) {
    case 'phone':
      return { type: 'tel', label: t('tgPanelPhone') }
    case 'email':
      return { type: 'email', label: t('email') }
    case 'code':
      return { type: 'text', label: t('tgPanelCode') }
    case 'emailCode':
      return { type: 'text', label: t('tgPanelEmailCode') }
    case 'password':
      return { type: 'password', label: t('tgPanelPassword') }
    default:
      return null
  }
})
function clearField() {
  value.value = ''
  // UiModal clones the outgoing sheet for its closing transition.
  if (field.value?.field) field.value.field.value = ''
}
watch([() => tg.modal, () => tg.auth.step], clearField, { flush: 'sync' })
onBeforeUnmount(clearField)

function requestQr() {
  clearField()
  void tg.requestQr()
}

async function submit() {
  if (!input.value || !value.value || tg.loading) return
  const answer = tg.auth.step === 'password' ? value.value : value.value.trim()
  if (!answer) return
  clearField()
  await tg.submit(answer)
}
function dismissKeyboard(e: KeyboardEvent) {
  if (!e.isComposing && e.target instanceof HTMLInputElement) e.target.blur()
}
</script>
<template>
  <UiModal v-if="tg.modal" teleport class="tg-dialog" :label="title" @close="tg.modal = ''">
    <header>
      <strong>{{ title }}</strong>
      <UiIconButton v-if="tg.modal === 'quick'" :label="t('tgPanelConnect')" @click="tg.modal = 'account'"
        ><Settings2 :size="17"
      /></UiIconButton>
      <UiIconButton :label="t('close')" @click="tg.modal = ''"><X :size="17" /></UiIconButton>
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="tg.modal === 'connect'">
      <p>{{ t('tgConsent') }}</p>
      <footer>
        <UiButton @click="tg.modal = ''">{{ t('cancel') }}</UiButton>
        <UiButton variant="primary" data-tg-connect @click="tg.connect()">{{ t('tgConnectHere') }}</UiButton>
      </footer>
    </template>
    <template v-else-if="tg.modal === 'quick' || tg.modal === 'pick'">
      <strong v-if="tg.modal === 'pick' && tg.accountName">{{ tg.accountName }}</strong>
      <p v-if="tg.modal === 'pick'">{{ t('tgPanelPickHint') }}</p>
      <UiInput
        v-model="search"
        type="search"
        autocomplete="off"
        :aria-label="t('tgPanelSearch')"
        :placeholder="t('tgPanelSearch')"
        @keydown.enter="dismissKeyboard"
      />
      <label v-if="tg.modal === 'pick'" class="tg-filter"
        ><input type="checkbox" v-model="onlySelected" />{{ t('tgPanelSelected') }} · {{ draft.length }}</label
      >
      <TelegramChatRows
        :key="tg.modal"
        v-model="draft"
        :peers="filtered"
        :picking="tg.modal === 'pick'"
        :more="tg.modal === 'pick' && !onlySelected && tg.hasMoreChats"
        @choose="tg.go($event, tg.host)"
      />
      <p v-if="tg.modal === 'pick' && tg.selected.some(id => !draft.includes(id))">{{ t('tgUnpick') }}</p>
      <footer v-if="tg.modal === 'quick'">
        <UiButton @click="tg.go(null, tg.host)">{{ t('tgPanelAll') }}</UiButton>
        <UiButton variant="primary" @click="tg.modal = 'pick'">{{ t('tgPanelPick') }}</UiButton>
      </footer>
      <footer v-else>
        <UiButton @click="tg.modal = ''">{{ t('cancel') }}</UiButton>
        <UiButton :disabled="!draft.length" variant="primary" @click="tg.applySelection([...draft])"
          >{{ t('apply') }} · {{ draft.length }}</UiButton
        >
      </footer>
    </template>
    <template v-else-if="tg.modal === 'account'">
      <strong v-if="tg.accountName">{{ tg.accountName }}</strong>
      <p>{{ t('tgPanelChatCount').replace('{n}', String(tg.selected.length)) }}</p>
      <footer>
        <UiButton :disabled="tg.loading" @click="tg.disconnect()">{{ t('tgPanelDisconnect') }}</UiButton>
        <UiButton variant="primary" @click="tg.modal = 'pick'">{{ t('tgPanelPick') }}</UiButton>
      </footer>
    </template>
    <template v-else-if="tg.modal === 'auth'">
      <p v-if="tg.auth.step === 'phone' || tg.auth.step === 'starting'">{{ t('tgPanelLoginHint') }}</p>
      <template v-if="input">
        <label class="tg-login-field"
          >{{ input.label }}
          <UiInput
            :key="tg.auth.step"
            ref="field"
            v-model="value"
            :type="input.type"
            :autocomplete="tg.auth.step === 'code' || tg.auth.step === 'emailCode' ? 'one-time-code' : 'off'"
            :spellcheck="false"
            autocapitalize="none"
            :disabled="tg.loading"
            @keydown.enter.prevent="!$event.isComposing && submit()"
          />
        </label>
      </template>
      <template v-else-if="tg.auth.step === 'qr'">
        <QrcodeCanvas
          v-if="tg.auth.link"
          class="tg-qr"
          :value="tg.auth.link"
          :size="200"
          :margin="4"
          level="M"
          role="img"
          :aria-label="t('tgPanelQr')"
        />
        <p v-else role="status">{{ t('loading') }}</p>
        <p>{{ t('tgPanelScan') }}</p>
      </template>
      <p v-else-if="!error" role="status">{{ tg.auth.step === 'closed' ? t('tgPanelClosed') : t('loading') }}</p>
      <footer>
        <UiButton @click="tg.modal = ''">{{ t('cancel') }}</UiButton>
        <UiButton
          v-if="tg.auth.step === 'phone'"
          :disabled="tg.loading"
          @click="requestQr"
          >{{ t('tgPanelQr') }}</UiButton
        >
        <UiButton v-if="input" variant="primary" :loading="tg.loading" :disabled="!value" @click="submit">{{
          t('tgPanelContinue')
        }}</UiButton>
        <UiButton
          v-else-if="tg.canConnect && (tg.auth.step === 'error' || tg.auth.step === 'closed')"
          variant="primary"
          :disabled="tg.loading"
          @click="tg.connect()"
          >{{ t('retry') }}</UiButton
        >
      </footer>
    </template>
  </UiModal>
</template>
