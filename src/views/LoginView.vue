<template>
  <div class="auth-page">
    <ThemeMenu class="public-theme-control" />
    <div class="auth-card">
      <h1>Canvas<span class="brand">.</span></h1>
      <form @submit.prevent="onSubmit">
        <input v-model="login" type="email" placeholder="Email" required />
        <input v-model="password" type="password" placeholder="Password" required />
        <p v-if="error" class="error">{{ error }}</p>
        <button type="submit" :disabled="loading">{{ loading ? 'Signing in...' : 'Sign In' }}</button>
      </form>
      <HubOverrideField v-if="isHubOverrideAllowed()" />
      <p class="auth-link"><router-link to="/">Go to Home</router-link></p>
      <p class="auth-link">No account? <router-link to="/register">Register</router-link></p>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { auth, setToken } from '../api/client';
import ThemeMenu from '../components/ThemeMenu.vue';
import HubOverrideField from '../components/HubOverrideField.vue';
import { isHubOverrideAllowed } from '../api/hubOverride';

export function isSafeLocalRedirect(v: unknown): v is string {
  return typeof v === 'string' && /^\/(?![/\\])/.test(v) && !v.startsWith('/login');
}

export default defineComponent({
  components: { ThemeMenu, HubOverrideField },
  setup() {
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

    return { login, password, error, loading, onSubmit, isHubOverrideAllowed };
  },
});
</script>

<style scoped>
.public-theme-control { position: fixed; z-index: 20; top: 20px; right: 20px; }
</style>
