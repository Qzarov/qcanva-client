<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue';
import UiModal from '../components/ui/UiModal.vue';
import { useI18n } from '../composables/useI18n';
import { bridge } from './bridge';
import LogoutImpactList from './LogoutImpactList.vue';
import LogoutImpactUnknown from './LogoutImpactUnknown.vue';
import { useLogoutImpact } from './logoutIntercept';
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
const warn = useOnlyHereWarning(() => node.nodeId.value, () => node.held?.value ?? []);
const cancelBtn = ref<HTMLButtonElement | null>(null);
// Files that would lose copies. While the hub is being asked, disconnecting waits.
const { impact, unknown, checking: impactChecking, rechecking, recheck } = useLogoutImpact(() => node.nodeId.value);
watch([impact, unknown], () => { void nextTick().then(() => nextTick()).then(() => cancelBtn.value?.focus()); });
// The pressed button is disabled while it asks: the focus leaves it first.
function again() {
  cancelBtn.value?.focus();
  void recheck();
  if (warn.unknown.value) void warn.recheck();
}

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
  // `busy` stays on: the sign-out runs once, whatever is clicked while the dialog closes.
  emit('done');
}

// «Sign out, keeping the computer connected» changes nothing on the computer, so it gets the focus.
onMounted(() => { void nextTick().then(() => nextTick()).then(() => { if (!impact.value && !unknown.value) keepBtn.value?.focus(); }); });
</script>

<template>
  <UiModal class="dlg-fit" :label="t('dskLogoutTitle')" aria-describedby="logout-text logout-impact-intro logout-only-here logout-yandex logout-held logout-unknown" :dismissible="!busy" @close="emit('cancel')">
    <div class="dlg dlg-fit-root" data-logout-sync>
      <h2 class="dlg-h">{{ t('dskLogoutTitle') }}</h2>
      <div class="dlg-fit-scroll dlg-main">
      <p id="logout-text" class="dlg-t">{{ stopped ? t('dskLogoutTextStopped') : t('dskLogoutText') }}</p>
      <!-- The exact list says what the «only here» warning says, more precisely. -->
      <LogoutImpactList v-if="impact" :impact="impact" intro-id="logout-impact-intro" />
      <p v-else-if="warn.text()" id="logout-only-here" class="warn" role="alert" data-logout-only-here :data-unknown="warn.unknown.value ? 'true' : undefined">{{ warn.text() }}</p>
      <p v-if="warn.yandexText()" id="logout-yandex" class="warn" role="alert" data-logout-yandex>{{ warn.yandexText() }}</p>
      <p v-if="warn.heldText()" id="logout-held" class="warn" role="alert" data-logout-held>{{ warn.heldText() }}</p>
      <LogoutImpactUnknown v-if="unknown" text-id="logout-unknown" :explained-by="warn.unknown.value ? 'logout-only-here' : undefined" :rechecking="rechecking" @recheck="again" />
      </div>
      <p class="dlg-t dlg-wait" role="status" data-logout-checking>{{ warn.checking.value ? t('qcDialogChecking') : '' }}</p>
      <p v-if="error" class="err" role="alert" data-logout-error>{{ error }}</p>
      <!-- With files at risk, or not known, «Cancel» comes first and has the focus; disconnecting comes last. -->
      <div v-if="impact || unknown" class="dlg-a">
        <button ref="cancelBtn" type="button" class="btn primary" data-logout-cancel :disabled="busy" @click="emit('cancel')">{{ t('qcConfirmCancel') }}</button>
        <button type="button" class="btn" data-logout-keep :disabled="busy" @click="emit('done')">{{ t('dskLogoutKeep') }}</button>
        <button type="button" class="btn danger" data-logout-anyway :disabled="busy || warn.checking.value" :aria-busy="busy" @click="stopAndSignOut">
          {{ busy ? t('dskLogoutStopping') : t('qcLogoutLosesAnyway') }}
        </button>
      </div>
      <div v-else class="dlg-a">
        <button type="button" class="btn primary" data-logout-stop :disabled="busy || warn.checking.value || impactChecking" :aria-busy="busy" @click="stopAndSignOut">
          {{ busy ? t('dskLogoutStopping') : warn.risky() ? t('dskDisconnectAnyway') : t('dskLogoutStop') }}
        </button>
        <button ref="keepBtn" type="button" class="btn" data-logout-keep :disabled="busy" @click="emit('done')">{{ t('dskLogoutKeep') }}</button>
        <button ref="cancelBtn" type="button" class="btn" data-logout-cancel :disabled="busy" @click="emit('cancel')">{{ t('qcConfirmCancel') }}</button>
      </div>
    </div>
  </UiModal>
</template>

<style scoped>
.dlg { display: flex; flex-direction: column; gap: 12px; padding: 20px; max-width: 480px; }
.dlg-h { margin: 0; font-size: 18px; }
.dlg-main { gap: 12px; }
.dlg-t { margin: 0; font-size: 14px; line-height: 1.5; color: var(--ui-text-secondary, var(--ui-text-muted)); }
.dlg-wait:empty { margin-top: -12px; }
.warn { margin: 0; font-size: 13.5px; color: var(--ui-warning-foreground, var(--ui-warning)); }
.err { margin: 0; font-size: 13.5px; color: var(--ui-danger-foreground); }
.dlg-a { display: flex; flex-direction: column; gap: 8px; margin-top: 4px; }
.dlg-a .btn { width: 100%; }
.btn { display: inline-flex; align-items: center; justify-content: center; min-height: 40px; padding: 8px 14px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: var(--ui-surface-subtle); color: var(--ui-text); font: inherit; font-size: 14px; cursor: pointer; }
.btn.primary { background: var(--ui-glass-accent-bg, var(--ui-surface-subtle)); border-color: var(--ui-glass-accent-border, var(--ui-border)); color: var(--ui-glass-accent-text, var(--ui-text)); }
.btn.danger { color: var(--ui-danger-foreground); }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
</style>
