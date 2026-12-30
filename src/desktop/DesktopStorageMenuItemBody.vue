<script lang="ts">
let nextUid = 0;
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { storageRowIdOf, type StorageMenuEntry } from './storageRowId';
import { useRouter } from 'vue-router';
import { Check, HardDrive, MapPin } from '@lucide/vue';
import { useI18n } from '../composables/useI18n';
import { formatBytes } from '../utils/deviceStatus';
import { useStorageControl } from '../storage-control/useStorageControl';
import { isDesktop, isStorageControlEnabled } from './bridge';
import { holdStorage, keepStorageForMenu, thisComputerPlaceId, useStorageFlow } from './storageFlow';
import { useLocalNode } from './useLocalNode';

const props = defineProps<{
  /** The entries of a file-explorer menu (one of them: the folder or album under the cursor). */
  items?: ReadonlyArray<StorageMenuEntry>;
  /** Or an album of the gallery sidebar. */
  albumId?: string | null;
  /** Extra class of the host menu's own items. */
  itemClass?: string;
}>();
const emit = defineEmits<{ done: [] }>();

const { t } = useI18n();
const uid = `dsmi-${++nextUid}`;
const desktop = isDesktop() && isStorageControlEnabled();
const router = (() => { try { return useRouter(); } catch { return null; } })();
const node = useLocalNode();
// Not in a browser, not with the flag off: those keep the menu exactly as it was.
const sc = desktop ? useStorageControl() : null;
const flow = useStorageFlow();
if (sc) onBeforeUnmount(keepStorageForMenu());
const rootEl = ref<HTMLElement | null>(null);

const rowId = computed(() => (props.items?.length === 1 || props.albumId
  ? storageRowIdOf(props.items?.[0], props.albumId)
  : null));
const row = computed(() => (rowId.value && sc ? sc.rows.value.find((r) => r.id === rowId.value) ?? null : null));
const thisId = computed(() => (sc
  ? thisComputerPlaceId(sc.places.value, node.nodeId.value ?? node.info.value?.node_id ?? null)
  : null));
const place = computed(() => (sc && thisId.value ? sc.places.value.find((p) => p.id === thisId.value) ?? null : null));
const cell = computed(() => (row.value && thisId.value ? row.value.places[thisId.value] ?? null : null));

const visible = computed(() => {
  if (!desktop || !row.value || !cell.value || !place.value) return false;
  if (node.ownership.value !== 'own') return false;
  if (row.value.kind === 'album') {
    return place.value.supportsSubscriptions && node.features.value.includes('subscriptions');
  }
  return row.value.kind === 'folder';
});

const stored = computed(() => cell.value?.known === true && cell.value.mode === 'full');
const partial = computed(() => {
  const c = cell.value;
  if (!c) return false;
  return c.state === 'partial' || (c.mode === 'full' && c.hasExcludedNested === true);
});
const checked = computed<'true' | 'false' | 'mixed'>(() => {
  if (partial.value) return 'mixed';
  return stored.value ? 'true' : 'false';
});

const need = computed(() => Math.max(0, (row.value?.bytes ?? 0) - (cell.value?.haveBytes ?? 0)));
const free = computed(() => node.disk.value?.free ?? null);
const wantsOn = computed(() => cell.value?.mode !== 'full');

const reason = computed<string | null>(() => {
  const c = cell.value;
  if (!c) return null;
  if (!c.known) return t('dskStoreUnknown');
  if (wantsOn.value && free.value !== null && need.value > free.value) {
    return t('dskStoreNoSpace').replace('{need}', formatBytes(need.value)).replace('{free}', formatBytes(Math.max(0, free.value)));
  }
  return null;
});
const disabled = computed(() => reason.value !== null || flow.busy.value);
const meta = computed(() => (partial.value ? t('dskStorePartial') : formatBytes(row.value?.bytes ?? 0)));

function toggle() {
  if (disabled.value || !rowId.value) return;
  // Take the shared data before the menu closes and this item goes away with it.
  holdStorage();
  void flow.request(rowId.value, wantsOn.value ? 'on' : 'off');
  emit('done');
}

/**
 * The host menus have no arrow navigation of their own, so once this item is in one, the arrows walk through all
 * its items (one listener per menu, on the menu itself, so they work from any item, not only from ours).
 */
function onMenuArrow(e: KeyboardEvent) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const menu = e.currentTarget as HTMLElement;
  const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemcheckbox"]'))
    .filter((el) => !el.hasAttribute('disabled'));
  const i = items.indexOf(document.activeElement as HTMLElement);
  if (i < 0 || items.length < 2) return;
  e.preventDefault();
  items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
}
let arrowMenu: HTMLElement | null = null;
watch(rootEl, (el) => {
  arrowMenu?.removeEventListener('keydown', onMenuArrow);
  arrowMenu = (el?.closest('[role="menu"]') as HTMLElement | null) ?? null;
  arrowMenu?.addEventListener('keydown', onMenuArrow);
}, { flush: 'post' });
onBeforeUnmount(() => arrowMenu?.removeEventListener('keydown', onMenuArrow));

function where() {
  if (!rowId.value) return;
  void router?.push({ path: '/settings', query: { section: 'devices', focus: rowId.value } });
  emit('done');
}
</script>

<template>
  <div v-if="visible" ref="rootEl" class="dsmi" role="none" data-desktop-storage-item>
    <button
      type="button"
      role="menuitemcheckbox"
      class="explorer-ctx-item dsmi-item"
      :class="itemClass"
      :aria-checked="checked"
      :aria-disabled="disabled ? 'true' : undefined"
      :aria-describedby="reason ? `${uid}-why` : undefined"
      :title="reason ?? undefined"
      data-ctx-action="store-on-computer"
      @click="toggle"
      @keydown.enter.prevent="toggle"
      @keydown.space.prevent
      @keyup.space.prevent="toggle"
    >
      <HardDrive :size="15" aria-hidden="true" />
      <span class="dsmi-name">{{ t('dskStoreHere') }}</span>
      <span class="dsmi-meta" data-dsmi-meta>{{ meta }}</span>
      <Check v-if="checked === 'true'" :size="13" class="dsmi-check" aria-hidden="true" />
      <span v-else-if="checked === 'mixed'" class="dsmi-dash" aria-hidden="true"></span>
    </button>
    <p v-if="reason" :id="`${uid}-why`" class="dsmi-why" data-dsmi-why>{{ reason }}</p>
    <button
      type="button"
      role="menuitem"
      class="explorer-ctx-item dsmi-item"
      :class="itemClass"
      data-ctx-action="store-where"
      @click="where"
    >
      <MapPin :size="15" aria-hidden="true" />
      <span class="dsmi-name">{{ t('dskStoreWhere') }}</span>
    </button>
  </div>
</template>

<style scoped>
.dsmi { display: flex; flex-direction: column; }
.dsmi-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 7px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}
.dsmi-item:hover { background: var(--ui-glass-btn-hover, var(--ui-surface-subtle)); }
.dsmi-item:focus-visible { outline: 2px solid var(--ui-focus); outline-offset: -2px; }
.dsmi-item[aria-disabled='true'] { color: var(--ui-text-muted); cursor: not-allowed; }
.dsmi-item[aria-disabled='true']:hover { background: transparent; }
.dsmi-name { flex: 1; min-width: 0; }
.dsmi-meta { flex: none; font-size: 11.5px; color: var(--ui-text-muted); font-variant-numeric: tabular-nums; }
.dsmi-check { flex: none; color: var(--ui-accent-strong, currentColor); }
.dsmi-dash { flex: none; width: 10px; height: 2px; border-radius: 1px; background: var(--ui-text-muted); }
.dsmi-why { margin: 0; padding: 0 10px 6px 34px; font-size: 11.5px; line-height: 1.35; color: var(--ui-danger-foreground, var(--ui-text-muted)); }
</style>
