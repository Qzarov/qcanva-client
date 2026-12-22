<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue';
import UiModal from '../components/ui/UiModal.vue';
import { useI18n } from '../composables/useI18n';
import { bridge } from './bridge';
import { useLocalNode } from './useLocalNode';
import { useOnlyHereWarning } from './onlyHere';
import { DesktopError } from './types';

defineProps<{ /** The service is not running now: the text must not say it works. */ stopped?: boolean }>();
const emit = defineEmits<{ cancel: []; /** Run the normal sign-out. */ done: [] }>();

const { t } = useI18n();
const busy = ref(false);
const error = ref<string | null>(null);
const keepBtn = ref<HTMLButtonElement | null>(null);
const node = useLocalNode();
const warn = useOnlyHereWarning(() => node.nodeId.value);

async function stopAndSignOut() {
  if (busy.value) return;
  busy.value = true;
  error.value = null;
  try {
    await bridge.logout();
  } catch (err) {
    // The person stays signed in: signing out while the service still runs would leave it working for nobody.
    error.value = err instanceof DesktopError && err.code === 'service_still_running'
      ? t('dskLogoutStillRunning')
      : t('dskLogoutFail').replace('{msg}', err instanceof Error ? err.message : String(err));
    busy.value = false;
    return;
  }
  busy.value = false;
  emit('done');
}

// «Sign out, keeping the computer connected» changes nothing on the computer, so it gets the focus.
onMounted(() => { void nextTick().then(() => nextTick()).then(() => keepBtn.value?.focus()); });
</script>

<template>
  <UiModal :label="t('dskLogoutTitle')" :dismissible="!busy" @close="emit('cancel')">
    <div class="dlg" data-logout-sync>
      <h2 class="dlg-h">{{ t('dskLogoutTitle') }}</h2>
      <p class="dlg-t">{{ stopped ? t('dskLogoutTextStopped') : t('dskLogoutText') }}</p>
      <p v-if="warn.risky()" class="warn" role="alert" data-logout-only-here :data-unknown="warn.unknown.value ? 'true' : undefined">{{ warn.text() }}</p>
      <p v-if="error" class="err" role="alert" data-logout-error>{{ error }}</p>
      <div class="dlg-a">
        <button type="button" class="btn primary" data-logout-stop :disabled="busy || warn.checking.value" :aria-busy="busy" @click="stopAndSignOut">
          {{ busy ? t('dskLogoutStopping') : warn.risky() ? t('dskDisconnectAnyway') : t('dskLogoutStop') }}
        </button>
        <button ref="keepBtn" type="button" class="btn" data-logout-keep :disabled="busy" @click="emit('done')">{{ t('dskLogoutKeep') }}</button>
        <button type="button" class="btn" data-logout-cancel :disabled="busy" @click="emit('cancel')">{{ t('qcConfirmCancel') }}</button>
      </div>
    </div>
  </UiModal>
</template>

<style scoped>
.dlg { display: flex; flex-direction: column; gap: 12px; padding: 20px; max-width: 480px; }
.dlg-h { margin: 0; font-size: 18px; }
.dlg-t { margin: 0; font-size: 14px; line-height: 1.5; color: var(--ui-text-secondary, var(--ui-text-muted)); }
.warn { margin: 0; font-size: 13.5px; color: var(--ui-warning-foreground, var(--ui-warning)); }
.err { margin: 0; font-size: 13.5px; color: var(--ui-danger-foreground); }
.dlg-a { display: flex; flex-direction: column; gap: 8px; margin-top: 4px; }
.dlg-a .btn { width: 100%; }
.btn { display: inline-flex; align-items: center; justify-content: center; min-height: 40px; padding: 8px 14px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: var(--ui-surface-subtle); color: var(--ui-text); font: inherit; font-size: 14px; cursor: pointer; }
.btn.primary { background: var(--ui-glass-accent-bg, var(--ui-surface-subtle)); border-color: var(--ui-glass-accent-border, var(--ui-border)); color: var(--ui-glass-accent-text, var(--ui-text)); }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
</style>
