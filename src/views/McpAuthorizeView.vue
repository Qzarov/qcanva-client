<template>
  <McpConsentSuccess v-if="approved" :title="t('consentGranted')" :subtitle="t('consentReturning')" />
  <main v-else class="consent">
    <section>
      <small>OAuth · MCP</small>
      <h1>{{ t('consentTitle') }}</h1>
      <p v-if="framed" role="alert">{{ t('consentFrame') }}</p>
      <p v-else-if="failed" role="alert">{{ t('consentFailed') }}</p>
      <p v-else-if="!details" role="status">{{ t('loading') }}</p>
      <template v-else>
        <dl>
          <dt>{{ t('consentAccount') }}</dt>
          <dd><bdi>{{ details.email }}</bdi></dd>
          <dt>{{ t('consentClient') }}</dt>
          <dd><bdi>{{ details.clientName }}</bdi></dd>
          <dt>{{ t('consentHost') }}</dt>
          <dd><strong dir="ltr">{{ details.host }}</strong></dd>
          <dt>{{ t('consentCallback') }}</dt>
          <dd><code dir="ltr">{{ details.redirectUri }}</code></dd>
        </dl>
        <p>{{ t('consentWarning') }}</p>
        <fieldset :disabled="busy">
          <McpAccessFields :form="form" />
        </fieldset>
        <p v-if="emptyScope" role="alert">{{ t('mcpScopeEmpty') }}</p>
        <p v-if="tokenLimit" role="alert">
          {{ t('consentTokenLimit') }}
          <a href="/settings?section=mcp" target="_blank" rel="noopener noreferrer">{{ t('mcpTokensTitle') }}</a>
        </p>
        <footer>
          <button type="button" class="btn-ghost" :disabled="busy" @click="decide(false)">{{ t('consentDeny') }}</button>
          <button type="button" class="btn-primary" :disabled="busy" @click="decide(true)">{{ t('consentAllow') }}</button>
        </footer>
      </template>
    </section>
  </main>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError, clearToken, getAccessToken, oauthConsent } from '../api/client';
import { useI18n } from '../composables/useI18n';
import McpConsentSuccess from '../components/McpConsentSuccess.vue';
import McpAccessFields from '../components/settings/McpAccessFields.vue';
import { accessGrant, newAccess } from '../components/settings/mcpAccess';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const framed = window.self !== window.top;
const details = ref<(Awaited<ReturnType<typeof oauthConsent.get>> & {
  requestId: string; host: string; email: string;
}) | null>(null);
const form = ref(newAccess());
const failed = ref(false);
const tokenLimit = ref(false);
const emptyScope = ref(false);
const busy = ref(false);
const approved = ref(false);
let redirectTimer: ReturnType<typeof setTimeout> | undefined;
let session: string | null;
let revision = 0;

function callback(value: string) {
  const url = new URL(value);
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((!local && url.protocol !== 'https:') || url.username || url.password || url.hash ||
      /[\u0000-\u001f\u007f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(value)) {
    throw new Error('Invalid callback');
  }
  return url;
}

function handleError(error: unknown) {
  failed.value = true;
  if (error instanceof ApiError && error.status === 401 && session === getAccessToken()) {
    clearToken();
    void router.replace({ name: 'login', query: { redirect: route.fullPath } });
  }
}

watch(() => route.query.requestId, async (requestId, _, onCleanup) => {
  const current = ++revision;
  onCleanup(() => {
    revision++;
    clearTimeout(redirectTimer);
    redirectTimer = undefined;
  });
  approved.value = false;
  details.value = null;
  failed.value = busy.value = emptyScope.value = tokenLimit.value = false;
  form.value = newAccess();
  session = getAccessToken();
  if (framed || !session || typeof requestId !== 'string' || !requestId.trim()) {
    failed.value = true;
    return;
  }
  try {
    const [client, account] = await Promise.all([oauthConsent.get(requestId), oauthConsent.account()]);
    if (revision !== current) return;
    if (session !== getAccessToken() || !account.email) throw new Error('Invalid session');
    details.value = { ...client, email: account.email, requestId, host: callback(client.redirectUri).host };
  } catch (error) {
    if (revision === current) handleError(error);
  }
}, { immediate: true });

async function decide(approve: boolean) {
  const client = details.value;
  if (busy.value || framed || failed.value || !client) return;
  if (session !== getAccessToken() || client.requestId !== route.query.requestId) {
    failed.value = true;
    return;
  }
  const grant = approve ? accessGrant(form.value) : null;
  emptyScope.value = approve && !grant;
  if (emptyScope.value) return;
  tokenLimit.value = false;
  busy.value = true;
  const current = revision;
  try {
    const { redirectUrl } = await oauthConsent.decide({ requestId: client.requestId, approve, ...grant });
    if (revision !== current) return;
    const expected = callback(client.redirectUri);
    const target = callback(redirectUrl);
    if (target.origin !== expected.origin || target.pathname !== expected.pathname) throw new Error('Unexpected callback');
    if (!approve || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      window.location.replace(redirectUrl);
      return;
    }
    approved.value = true;
    redirectTimer = setTimeout(() => {
      if (revision === current) window.location.replace(redirectUrl);
    }, 1800);
  } catch (error) {
    if (revision !== current) return;
    if (approve && error instanceof ApiError && error.status === 400 &&
        error.body?.error === 'access_denied') {
      tokenLimit.value = true;
      busy.value = false;
      return;
    }
    handleError(error);
  }
}
</script>

<style scoped>
.consent {
  height: 100dvh; overflow-y: auto; color: var(--ui-text); background: var(--ui-page);
  padding: max(16px, env(safe-area-inset-top)) 12px max(24px, env(safe-area-inset-bottom));
}
section {
  display: grid; gap: 16px; margin: auto; max-width: 660px; padding: clamp(14px, 4vw, 30px);
  border: 1px solid var(--ui-glass-border); border-radius: 20px; overflow-wrap: anywhere;
  background: var(--ui-glass-tint), var(--ui-glass-card-bg); box-shadow: var(--ui-shadow);
}
h1 { font-size: clamp(21px, 5vw, 26px); }
dl { padding: 14px; background: var(--ui-glass-btn-bg); border-radius: 14px; }
dt, small { color: var(--ui-text-secondary); font-size: 13px; }
dd { margin-top: 3px; user-select: text; }
dd + dt { margin-top: 12px; }
code { font-size: 14px; white-space: pre-wrap; }
p { line-height: 1.45; }
a { color: var(--ui-text); }
[role="alert"] { color: var(--ui-danger-foreground); }
fieldset { display: grid; gap: 18px; min-width: 0; border: 0; }
footer { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 10px; }
button { min-height: 44px; }
@media (max-width: 480px) {
  button { width: 100%; justify-content: center; }
}
</style>
