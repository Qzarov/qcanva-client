<template>
  <div class="auth-page">
    <ThemeMenu class="public-theme-control" />
    <div class="auth-card">
      <h1><img v-if="planetEnabled()" :src="logoUrl()" class="q-brand-inline" alt="" />Canvas<span class="brand">.</span></h1>
      <form @submit.prevent="onSubmit">
        <input v-model="login" type="email" :placeholder="t('loginEmail')" :aria-label="t('loginEmail')" required />
        <input v-model="password" type="password" :placeholder="t('loginPassword')" :aria-label="t('loginPassword')" required />
        <p v-if="error" class="error">{{ error }}</p>
        <button type="submit" :disabled="loading">{{ t(loading ? 'loginPending' : 'loginSubmit') }}</button>
      </form>
      <TelegramAuth mode="login" :disabled="loading" />
      <HubOverrideField v-if="isHubOverrideAllowed()" />
      <p class="auth-link"><router-link to="/">{{ t('loginHome') }}</router-link></p>
      <p class="auth-link">{{ t('loginNoAccount') }} <router-link :to="switchAuthLink($route.query, 'register')"> {{ t('register') }}</router-link></p>
    </div>
  </div>
</template>

<script lang="ts">
import { logoUrl, planetEnabled } from '../brand/planet';
import { switchAuthLink } from '../landing/intent';
import { defineComponent, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { auth, setToken } from '../api/client';
import ThemeMenu from '../components/ThemeMenu.vue';
import HubOverrideField from '../components/HubOverrideField.vue';
import { isHubOverrideAllowed } from '../api/hubOverride';

import { useI18n } from '../composables/useI18n';
import TelegramAuth from '../components/TelegramAuth.vue';
import { isSafeLocalRedirect } from '../utils/telegramAuth';
export { isSafeLocalRedirect };

export default defineComponent({
  components: { TelegramAuth, ThemeMenu, HubOverrideField },
  setup() {
    const { t } = useI18n();
    const router = useRouter();
    const route = useRoute();
    const login = ref('');
    const password = ref('');
    const error = ref('');
    const loading = ref(false);

    const onSubmit = async () => {
      error.value = '';
      loading.value = true;
      try {
        const res = await auth.login(login.value, password.value);
        setToken(res.token, res.user?.role, res.user?.accessMode || 'user', res.user);
        const rawNext = route.query.next ?? route.query.redirect;
        const redirectTarget = isSafeLocalRedirect(rawNext) ? rawNext : '/dashboard';
        router.push(redirectTarget);
      } catch (e: any) {
        error.value = e.message;
      } finally {
        loading.value = false;
      }
    };

    return { logoUrl, planetEnabled, switchAuthLink, t, login, password, error, loading, onSubmit, isHubOverrideAllowed };
  },
});
</script>

<style scoped>
.public-theme-control { position: fixed; z-index: 20; top: 20px; right: 20px; }
</style>
