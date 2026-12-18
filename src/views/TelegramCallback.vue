<template>
  <main class="auth-page">
    <div class="auth-card">
      <h1>Telegram</h1>
      <p role="status">{{ t(message) }}</p>
      <p v-if="message !== 'telegramPending'" class="auth-link">
        <router-link replace :to="back">{{ t(linking ? 'settingsAccount' : 'telegramBack') }}</router-link>
      </p>
    </div>
  </main>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { Capacitor } from '@capacitor/core';
import { ApiError, getCurrentUser, isAuthenticated, setToken } from '../api/client';
import { telegram } from '../api/telegram';
import { useI18n } from '../composables/useI18n';
import { consumeCallback } from '../utils/telegramAuth';

const { t } = useI18n();
const router = useRouter();
const message = ref<'telegramPending' | 'telegramFailed' | 'telegramConflict' | 'telegramCancelled'>('telegramPending');
const back = ref('/login');
const linking = ref(false);

onMounted(async () => {
  try {
    const flow = consumeCallback(isAuthenticated() ? getCurrentUser()?.id : undefined);
    if (!flow || Capacitor.isNativePlatform()) {
      message.value = 'telegramFailed';
      return;
    }
    linking.value = flow.mode === 'link';
    back.value = linking.value ? flow.destination : '/login?next=' + encodeURIComponent(flow.destination);
    if (!flow.body) {
      message.value = flow.cancelled ? 'telegramCancelled' : 'telegramFailed';
      return;
    }
    if (linking.value) {
      await telegram.link(flow.body);
    } else {
      const { token, user } = await telegram.login(flow.body);
      setToken(token, user.role, 'user', user);
    }
    await router.replace(flow.destination);
  } catch (error) {
    message.value = error instanceof ApiError && error.status === 409 ? 'telegramConflict' : 'telegramFailed';
  }
});
</script>
