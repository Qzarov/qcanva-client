<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue';
import LogoutImpactList from '../../desktop/LogoutImpactList.vue';
import LogoutImpactUnknown from '../../desktop/LogoutImpactUnknown.vue';
import { useLogoutImpact } from '../../desktop/logoutIntercept';
import { useI18n } from '../../composables/useI18n';
import { useOnlyHereWarning } from '../../desktop/onlyHere';
import { useLocalNode } from '../../desktop/useLocalNode';

/** Body of «Отключить этот компьютер?»: the text, the «only here» warning (same source as removing a device), the buttons. */
const props = defineProps<{ root: string | null; nodeId: string | null }>();
const emit = defineEmits<{ cancel: []; go: [] }>();
const { t } = useI18n();
const node = useLocalNode();
const warn = useOnlyHereWarning(() => props.nodeId, () => node.held?.value ?? []);
// Files that would lose copies. The list goes under the usual text and needs no other check.
const { impact, unknown, checking: impactChecking, rechecking, recheck } = useLogoutImpact(() => props.nodeId);
const cancelBtn = ref<HTMLButtonElement | null>(null);
watch(unknown, () => { void nextTick().then(() => cancelBtn.value?.focus()); });
// The pressed button is disabled while it asks: the focus leaves it first.
function again() {
  cancelBtn.value?.focus();
  void recheck();
  if (warn.unknown.value) void warn.recheck();
}
// The safe choice gets the focus; the modal itself does not manage it.
onMounted(() => { void nextTick().then(() => nextTick()).then(() => cancelBtn.value?.focus()); });
</script>

<template>
  <div class="dlg dlg-fit-root" data-pc-disconnect-dialog>
    <h2 class="dlg-h">{{ t('qcPcDisconnectTitle') }}</h2>
    <div class="dlg-fit-scroll dlg-main">
    <p id="pc-disconnect-text" class="dlg-t">{{ t('qcPcDisconnectText').replace('{root}', root ?? '') }}</p>
    <LogoutImpactList v-if="impact" :impact="impact" intro-id="pc-disconnect-impact-intro" />
    <p v-else-if="warn.text()" id="pc-disconnect-only-here" class="dlg-w" role="alert" data-pc-disconnect-only-here :data-unknown="warn.unknown.value ? 'true' : undefined">{{ warn.text() }}</p>
    <p v-if="warn.yandexText()" id="pc-disconnect-yandex" class="dlg-w" role="alert" data-pc-disconnect-yandex>{{ warn.yandexText() }}</p>
    <p v-if="warn.heldText()" id="pc-disconnect-held" class="dlg-w" role="alert" data-pc-disconnect-held>{{ warn.heldText() }}</p>
    <LogoutImpactUnknown v-if="unknown" text-id="pc-disconnect-unknown" :explained-by="warn.unknown.value ? 'pc-disconnect-only-here' : undefined" :rechecking="rechecking" @recheck="again" />
    </div>
    <p class="dlg-t dlg-wait" role="status" data-pc-disconnect-checking>{{ warn.checking.value ? t('qcDialogChecking') : '' }}</p>
    <div class="dlg-a">
      <button ref="cancelBtn" type="button" class="btn" data-pc-disconnect-cancel @click="emit('cancel')">{{ t('qcConfirmCancel') }}</button>
      <button type="button" class="btn primary" data-pc-disconnect-go :disabled="impactChecking || warn.checking.value" @click="emit('go')">
        {{ impact || unknown || warn.risky() ? t('dskDisconnectAnyway') : t('qcPcDisconnectGo') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.dlg { display: flex; flex-direction: column; gap: 12px; padding: 20px; max-width: 460px; }
.dlg-h { margin: 0; font-size: 18px; }
.dlg-main { gap: 12px; }
.dlg-t { margin: 0; font-size: 14px; line-height: 1.5; color: var(--ui-text-secondary, var(--ui-text-muted)); }
.dlg-wait:empty { margin-top: -12px; }
.dlg-w { margin: 0; font-size: 13.5px; line-height: 1.45; color: var(--ui-warning-foreground, var(--ui-warning)); }
.dlg-a { display: flex; justify-content: flex-end; gap: 8px; }
.btn { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 8px 14px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: var(--ui-surface-subtle); color: var(--ui-text); font: inherit; font-size: 14px; cursor: pointer; }
.btn.primary { background: var(--ui-glass-accent-bg, var(--ui-surface-subtle)); border-color: var(--ui-glass-accent-border, var(--ui-border)); color: var(--ui-glass-accent-text, var(--ui-text)); }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
</style>
