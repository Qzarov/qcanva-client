<template>
  <div v-if="config" class="telegram">
    <span v-if="linked">{{ t('telegramLinked') }}</span>
    <template v-else>
      <button type="button" :disabled="disabled || busy" @click="start">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M21.8 3.3 2.5 10.8c-1.2.5-1.2 1.2-.2 1.5l5 1.6L18.7 6.7c.5-.3.8-.1.4.3L10 15.3l-.4 5.1c.6 0 .9-.3 1.2-.6l2.5-2.4 5.2 3.9c1 .5 1.6.2 1.9-.9l3-15.6c.2-1.3-.5-1.9-1.6-1.5Z" />
        </svg>
        {{ t(mode === 'login' ? 'telegramLogin' : 'telegramLink') }}
      </button>
      <small v-if="mode === 'login'">{{ t('telegramHint') }}</small>
    </template>
    <small v-if="failed" role="alert">{{ t('telegramFailed') }}</small>
  </div>
</template>

<script setup lang="ts">
import { Capacitor } from '@capacitor/core';
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { getCurrentUser } from '../api/client';
import { telegram, type TelegramConfig } from '../api/telegram';
import { useI18n } from '../composables/useI18n';
import { authorizationUrl, available, type Mode } from '../utils/telegramAuth';

const props = defineProps<{ mode: Mode; disabled?: boolean }>();
const route = useRoute();
const { t } = useI18n();
const config = ref<TelegramConfig>();
const linked = ref(false);
const busy = ref(false);
const failed = ref(false);
let userId: string | undefined;

onMounted(async () => {
  if (Capacitor.isNativePlatform() || !globalThis.crypto?.subtle) return;
  try {
    const result = await telegram.config();
    if (!available(result)) return;
    userId = getCurrentUser()?.id;
    if (props.mode === 'link') {
      if (!userId) return;
      linked.value = (await telegram.status()).linked;
    }
    config.value = result;
  } catch {
    // Older hubs can still sign in with email.
  }
});

async function start() {
  if (!config.value || busy.value) return;
  busy.value = true;
  try {
    const next = props.mode === 'link' ? route.fullPath : route.query.next ?? route.query.redirect;
    location.assign(await authorizationUrl(config.value, props.mode, next, userId));
  } catch {
    failed.value = true;
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.telegram { display: grid; gap: 8px; margin-top: 14px; color: var(--ui-text); }
.telegram button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 44px;
  border: 1px solid var(--ui-border);
  border-radius: var(--radius-sm);
  background: var(--ui-surface-subtle);
  color: var(--ui-text);
  padding: 10px;
  font-weight: 600;
  cursor: pointer;
}
.telegram button:hover { border-color: var(--ui-accent-strong); }
.telegram small { color: var(--ui-text-secondary); line-height: 1.4; }
</style>
