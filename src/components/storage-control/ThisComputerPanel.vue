<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { FolderOpen, Laptop, MoreHorizontal, Pause, Play } from '@lucide/vue';
import UiModal from '../ui/UiModal.vue';
import { useI18n } from '../../composables/useI18n';
import { bridge } from '../../desktop/bridge';
import { useLocalNode } from '../../desktop/useLocalNode';
import { filesPluralKey, formatBytes } from '../../utils/deviceStatus';
import ConnectComputerDialog from '../../desktop/ConnectComputerDialog.vue';
import CleanupMode from './CleanupMode.vue';
import GuardStopNotice from './GuardStopNotice.vue';
import HeldFoldersNotice from './HeldFoldersNotice.vue';
import DisconnectBody from './DisconnectBody.vue';

const props = withDefaults(defineProps<{
  /** Bytes the table says this computer should keep (rows set to «Хранится»). */
  wantBytes?: number;
  /** Bytes a hovered or focused option would add (negative: free). */
  previewBytes?: number;
}>(), { wantBytes: 0, previewBytes: 0 });

const { t, locale } = useI18n();
const node = useLocalNode();

const busy = ref(false);
const error = ref<string | null>(null);
const menuOpen = ref(false);
const disconnectOpen = ref(false);
const autostart = ref<boolean | null>(null);
const menuBtn = ref<HTMLButtonElement | null>(null);
const menuEl = ref<HTMLElement | null>(null);

const state = node.state;
/** Before the service has answered, `not_connected` is only the empty default and must not be shown as a fact. */
const loaded = computed(() => node.infoLoaded?.value !== false);
const notConnected = computed(() => state.value === 'not_connected' && loaded.value);
const connectOpen = ref(false);
const own = computed(() => node.ownership.value === 'own');
const root = computed(() => node.info.value?.root ?? null);

const configuredStates = new Set(['offline', 'guard_stop', 'paused', 'syncing', 'synced']);
const configured = computed(() => configuredStates.has(state.value));
const canDisconnect = computed(() =>
  state.value === 'wrong_account' || (own.value && state.value !== 'unavailable' && state.value !== 'not_connected'
    && state.value !== 'agent_missing' && state.value !== 'agent_too_old'));

/** Not for a computer connected to another account, nor while there is no service to say anything. */
const held = computed(() => (own.value && configured.value ? node.held?.value ?? [] : []));

const stateClass = computed(() => {
  switch (state.value) {
    case 'syncing': return 'st-sync';
    case 'paused': return 'st-pause';
    case 'offline': return 'st-off';
    case 'guard_stop': return 'st-stop';
    case 'synced': return held.value.length ? 'st-pause' : '';
    default: return '';
  }
});

const line = computed(() => {
  switch (state.value) {
    case 'agent_missing': return t('qcPcMissing');
    case 'agent_too_old': return t('qcPcOld');
    case 'not_connected': return loaded.value ? t('qcPcNotConnectedText') : '';
    case 'wrong_account': return t('qcPcWrongText');
    case 'service_stopped': return t('qcPcServiceStopped');
    case 'offline': return t('qcPcOffline');
    case 'guard_stop': return t('qcPcStopped');
    case 'paused': return t('qcPcPaused');
    case 'syncing': {
      const left = node.progress.value.totalBytes - node.progress.value.doneBytes;
      return left > 0 ? t('qcPcSyncingLeft').replace('{size}', formatBytes(left)) : t('qcPcSyncing');
    }
    case 'synced': {
      const n = held.value.length;
      // «All» would not be true while a folder is held back.
      if (!n) return t('qcPcSynced');
      const one = filesPluralKey(n, locale.value) === 'one';
      // «Folders» only when the service says each of them is one: a single file can be held too.
      const key = held.value.every((f) => f.kind === 'folder')
        ? (one ? 'qcPcSyncedButOne' : 'qcPcSyncedBut')
        : (one ? 'qcPcSyncedButAnyOne' : 'qcPcSyncedButAny');
      return t(key).replace('{n}', String(n));
    }
    default: return '';
  }
});

const heading = computed(() => {
  if (notConnected.value) return t('qcPcNotConnected');
  if (state.value === 'wrong_account') return t('qcPcWrong');
  return t('qcPcTitle');
});

/* ---- capacity ---- */
const disk = node.disk;
const capacity = computed(() => {
  const d = disk.value;
  if (!configured.value || !d || !(d.total > 0)) return null;
  const used = Math.max(0, d.total - d.free);
  const mine = Math.min(used, Math.max(0, node.progress.value.materializedBytes));
  const other = used - mine;
  // What the service reports on disk (`materialized_bytes`) counts even when no folder is set to «Хранится»
  // (files left in an «По запросу» folder still take space); the preview moves it from there.
  // A preview is about the state the click would make, so it starts from the wanted size.
  const next = Math.max(0, (props.previewBytes !== 0 ? props.wantBytes : Math.max(props.wantBytes, mine)) + props.previewBytes);
  const over = other + next > d.total;
  const pct = (n: number) => `${Math.min(100, Math.max(0, (n / d.total) * 100)).toFixed(2)}%`;
  const label = over
    ? t('qcCapOver').replace('{size}', formatBytes(other + next - d.total))
    : t(props.previewBytes !== 0 ? 'qcCapWill' : 'qcCapUsing').replace('{size}', formatBytes(next));
  const free = Math.max(0, d.total - other - next);
  const right = t('qcCapFree').replace('{free}', formatBytes(free)).replace('{total}', formatBytes(d.total));
  return {
    over,
    label,
    right,
    otherW: pct(other),
    wantW: pct(Math.min(next, d.total - other)),
    mineW: pct(Math.min(mine, next || mine)),
    startLeft: pct(other),
  };
});

/* ---- actions ---- */
async function act(fn: () => Promise<unknown>) {
  if (busy.value) return;
  busy.value = true;
  error.value = null;
  try {
    await fn();
    await node.refresh();
  } catch (err) {
    error.value = t('qcPcFailed').replace('{msg}', err instanceof Error ? err.message : String(err));
  } finally {
    busy.value = false;
  }
}
const startService = () => act(() => bridge.service('start'));
const pause = () => act(() => bridge.request('pause'));
const resume = () => act(() => bridge.request('resume'));
const openFolder = () => act(() => bridge.openFolder(root.value ?? undefined));

async function toggleAutostart() {
  const next = !(autostart.value ?? false);
  try {
    autostart.value = await bridge.autostartSet(next);
  } catch (err) {
    error.value = t('qcPcFailed').replace('{msg}', err instanceof Error ? err.message : String(err));
  }
}

function askDisconnect() {
  closeMenu(false);
  disconnectOpen.value = true;
}
function closeDisconnect() {
  disconnectOpen.value = false;
  void nextTick(() => menuBtn.value?.focus());
}
async function disconnect() {
  disconnectOpen.value = false;
  await act(() => bridge.logout());
  void nextTick(() => menuBtn.value?.focus());
}

function closeMenu(restoreFocus: boolean) {
  menuOpen.value = false;
  if (restoreFocus) void nextTick(() => menuBtn.value?.focus());
}
async function toggleMenu() {
  menuOpen.value = !menuOpen.value;
  if (menuOpen.value) {
    await nextTick();
    menuEl.value?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
  }
}
function onMenuKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.stopPropagation();
    closeMenu(true);
    return;
  }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const items = Array.from(menuEl.value?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([disabled])') ?? []);
  if (!items.length) return;
  e.preventDefault();
  const i = items.indexOf(document.activeElement as HTMLElement);
  items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
}
function onDocClick(e: MouseEvent) {
  if (!menuOpen.value) return;
  const target = e.target as Element | null;
  if (target?.closest?.('[data-pc-menu-root]')) return;
  closeMenu(false);
}

onMounted(() => {
  document.addEventListener('click', onDocClick);
  void bridge.autostartGet().then((v) => { if (autostart.value === null) autostart.value = v; }).catch(() => {});
});
onBeforeUnmount(() => document.removeEventListener('click', onDocClick));
watch(() => node.info.value?.autostart, (v) => { if (autostart.value === null && typeof v === 'boolean') autostart.value = v; }, { immediate: true });
</script>

<template>
  <section v-if="state !== 'unavailable'" class="pc" :data-pc-state="state" :aria-label="t('qcPcTitle')" data-this-computer>
    <div class="pc-top">
      <Laptop :size="22" aria-hidden="true" class="pc-icon" />
      <div class="pc-title">
        <h2 class="pc-h">{{ heading }}</h2>
        <p class="pc-line" :class="stateClass" role="status" data-pc-line>
          <span class="dot" aria-hidden="true" />{{ line }}
        </p>
      </div>

      <div class="pc-acts">
        <button v-if="notConnected" type="button" class="btn primary" data-pc-connect @click="connectOpen = true">
          {{ t('dskConnectThis') }}
        </button>
        <button v-if="state === 'service_stopped'" type="button" class="btn primary" data-pc-start :disabled="busy" @click="startService">
          {{ t('qcPcStart') }}
        </button>
        <template v-if="own && (state === 'synced' || state === 'syncing' || state === 'offline')">
          <button type="button" class="btn" data-pc-pause :disabled="busy" @click="pause">
            <Pause :size="16" aria-hidden="true" />{{ t('qcPcPause') }}
          </button>
        </template>
        <button v-if="own && state === 'paused'" type="button" class="btn" data-pc-resume :disabled="busy" @click="resume">
          <Play :size="16" aria-hidden="true" />{{ t('qcPcResume') }}
        </button>
        <button v-if="own && configured" type="button" class="btn" data-pc-open :disabled="busy" @click="openFolder">
          <FolderOpen :size="16" aria-hidden="true" />{{ t('qcPcOpenFolder') }}
        </button>
        <div v-if="canDisconnect || (own && configured)" class="pc-menu" data-pc-menu-root>
          <button
            ref="menuBtn"
            type="button"
            class="btn icon"
            data-pc-menu-btn
            :aria-label="t('qcPcMenu')"
            aria-haspopup="menu"
            :aria-expanded="menuOpen"
            @click="toggleMenu"
          >
            <MoreHorizontal :size="18" aria-hidden="true" />
          </button>
          <div v-if="menuOpen" ref="menuEl" class="menu" role="menu" data-floating-popup data-pc-menu @keydown="onMenuKey">
            <button
              v-if="own && configured"
              type="button"
              class="mi"
              role="menuitemcheckbox"
              :aria-checked="autostart === true"
              data-pc-autostart
              @click="toggleAutostart"
            >
              <span>{{ t('qcPcAutostart') }}</span><span class="tick" aria-hidden="true">{{ autostart ? '✓' : '' }}</span>
            </button>
            <div v-if="own && configured && root" class="mi static">
              <span>{{ t('qcPcFolder') }}</span><span class="muted">{{ root }}</span>
            </div>
            <button v-if="canDisconnect" type="button" class="mi danger" role="menuitem" data-pc-disconnect @click="askDisconnect">
              {{ t('qcPcDisconnect') }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <GuardStopNotice
      v-if="state === 'guard_stop' && node.pause.value"
      :key="`${node.pause.value.id ?? ''}|${node.pause.value.code}`"
      :pause="node.pause.value"
      :ownership="node.ownership.value"
      :root="root"
    />

    <HeldFoldersNotice v-if="held.length" :folders="held" />

    <div v-if="capacity" class="cap" :class="{ over: capacity.over }" data-pc-capacity>
      <div class="bar" role="img" :aria-label="`${capacity.label}. ${capacity.right}`">
        <i class="other" :style="{ width: capacity.otherW }" />
        <i class="want" :style="{ left: capacity.startLeft, width: capacity.wantW }" />
        <i class="mine" :style="{ left: capacity.startLeft, width: capacity.mineW }" />
      </div>
      <div class="cap-text">
        <span data-pc-cap-label>{{ capacity.label }}</span>
        <span class="muted" data-pc-cap-free>{{ capacity.right }}</span>
      </div>
    </div>

    <CleanupMode part="switch" />

    <p v-if="error" class="pc-error" role="status" data-pc-error>{{ error }}</p>

    <ConnectComputerDialog v-if="connectOpen" @close="connectOpen = false" />

    <UiModal v-if="disconnectOpen" class="dlg-fit" :label="t('qcPcDisconnectTitle')" aria-describedby="pc-disconnect-text pc-disconnect-impact-intro pc-disconnect-only-here pc-disconnect-yandex pc-disconnect-held pc-disconnect-unknown" @close="closeDisconnect">
      <DisconnectBody :root="root" :node-id="node.nodeId.value" @cancel="closeDisconnect" @go="disconnect" />
    </UiModal>
  </section>
</template>

<style scoped>
.pc { min-width: 0; max-width: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: 14px; padding: 16px; border-radius: var(--radius-md, 12px); border: 1px solid var(--ui-border); background: var(--ui-surface-subtle); }
.pc-top { display: flex; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
.pc-icon { flex: none; margin-top: 2px; color: var(--ui-text-muted); }
.pc-title { flex: 1 1 240px; min-width: 0; }
.pc-h { margin: 0; font-size: 16px; font-weight: 600; }
.pc-line { margin: 4px 0 0; display: flex; align-items: center; gap: 8px; font-size: 13.5px; color: var(--ui-text-secondary, var(--ui-text-muted)); max-width: 64ch; }
.dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--ui-success); }
.st-sync .dot { background: var(--ui-info); }
.st-pause .dot, .st-off .dot { background: var(--ui-warning); }
.st-stop .dot { background: var(--ui-danger); }
.pc-acts { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.btn { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 8px 14px; border-radius: var(--radius-sm, 8px); border: 1px solid var(--ui-border); background: var(--ui-surface-subtle); color: var(--ui-text); font: inherit; font-size: 14px; cursor: pointer; }
.btn.icon { padding: 8px 10px; }
.btn.primary { background: var(--ui-glass-accent-bg, var(--ui-surface-subtle)); border-color: var(--ui-glass-accent-border, var(--ui-border)); color: var(--ui-glass-accent-text, var(--ui-text)); }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn:focus-visible, .mi:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
.pc-menu { position: relative; }
.menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: var(--z-popover, 600); min-width: 260px; padding: 6px; border-radius: var(--radius-md, 12px); border: 1px solid var(--ui-border); background: var(--ui-surface-elevated, var(--ui-surface-subtle)); box-shadow: 0 8px 28px rgba(0, 0, 0, 0.25); display: flex; flex-direction: column; }
.mi { display: flex; justify-content: space-between; gap: 16px; align-items: center; min-height: 40px; padding: 8px 12px; border: 0; border-radius: var(--radius-sm, 8px); background: none; color: var(--ui-text); font: inherit; font-size: 14px; text-align: left; cursor: pointer; }
.mi:hover:not(.static) { background: var(--ui-surface-subtle); }
.mi.static { cursor: default; }
.mi.danger { color: var(--ui-danger-foreground); }
.muted { color: var(--ui-text-muted); }
.cap { display: flex; flex-direction: column; gap: 6px; }
.bar { position: relative; height: 10px; border-radius: 5px; overflow: hidden; background: var(--ui-border); }
.bar i { position: absolute; top: 0; bottom: 0; transition: width 380ms cubic-bezier(0.2, 0.8, 0.2, 1), left 380ms cubic-bezier(0.2, 0.8, 0.2, 1); }
.bar .other { left: 0; background: var(--ui-text-muted); opacity: 0.55; }
.bar .want { background: var(--ui-info); opacity: 0.35; }
.bar .mine { background: var(--ui-info); }
.cap.over .want { background: var(--ui-danger); opacity: 0.7; }
.cap-text { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; font-size: 13px; font-variant-numeric: tabular-nums; }
.cap.over .cap-text span:first-child { color: var(--ui-danger-foreground); }
.pc-error { margin: 0; font-size: 13px; color: var(--ui-danger-foreground); }
@media (prefers-reduced-motion: reduce) {
  .bar i { transition: none; }
}
</style>
