import { effectScope, ref, watch, type EffectScope } from 'vue';
import { useToast } from '../composables/useToast';
import { useI18n } from '../composables/useI18n';
import { changeMode, refusalText } from '../storage-control/changeMode';
import { modeErrorText } from '../storage-control/releaseDecision';
import {
  useStorageControl,
  type StoragePlace,
  type UseStorageControlReturn,
} from '../storage-control/useStorageControl';
import type { DriveStorageMode } from '../api/drive';
import { useLocalNode } from './useLocalNode';

/**
 * Turning «Keep on this computer» on or off from a folder or album menu. The menu closes the moment an item is
 * chosen, and a question may follow, so the work lives here and outlives the menu: while it runs this module
 * itself holds one `useStorageControl()` consumer, so the shared data is not dropped under it.
 */
export interface FlowConfirm {
  rowId: string;
  placeId: string;
  mode: DriveStorageMode;
  kind: 'warn' | 'unknown';
  offline: string[];
  /** «Folder — computer», for the dialog. */
  subtitle: string;
}

const confirm = ref<FlowConfirm | null>(null);
const busy = ref(false);

let holdScope: EffectScope | null = null;
let held: UseStorageControlReturn | null = null;

/** Keep the shared storage data alive until `releaseHold()`. Call it before the menu goes away. */
export function holdStorage(): UseStorageControlReturn {
  if (!holdScope) {
    holdScope = effectScope(true);
    held = holdScope.run(() => useStorageControl()) ?? null;
  }
  return held!;
}

let stopRowWatch: (() => void) | null = null;

/** Shows a question, and drops it again if its folder or album disappears (another device, a sign-out). */
function setConfirm(c: FlowConfirm | null): void {
  stopRowWatch?.();
  stopRowWatch = null;
  confirm.value = c;
  if (!c || !holdScope) return;
  stopRowWatch = holdScope.run(() => watch(
    () => held?.rows.value.some((r) => r.id === c.rowId) ?? false,
    (present) => {
      if (present) return;
      stopRowWatch?.();
      stopRowWatch = null;
      confirm.value = null;
      releaseHold();
    },
  )) ?? null;
}

/** How long the data stays after the last menu closed: the next right click must not load it all again. */
const MENU_LINGER_MS = 60_000;
let openMenus = 0;
let linger: ReturnType<typeof setTimeout> | null = null;

function clearLinger(): void {
  if (linger !== null) clearTimeout(linger);
  linger = null;
}

/** A menu with the storage item is open. The returned function is its closing. */
export function keepStorageForMenu(): () => void {
  openMenus += 1;
  clearLinger();
  holdStorage();
  return () => {
    openMenus = Math.max(0, openMenus - 1);
    if (openMenus > 0) return;
    linger = setTimeout(() => {
      linger = null;
      releaseHold();
    }, MENU_LINGER_MS);
  };
}

function releaseHold(): void {
  if (confirm.value || busy.value || openMenus > 0 || linger !== null) return;
  stopRowWatch?.();
  stopRowWatch = null;
  holdScope?.stop();
  holdScope = null;
  held = null;
}

/** This computer's place: by the service's node id first (the hook's flag is set only for a confirmed-own service). */
export function thisComputerPlaceId(
  places: readonly StoragePlace[],
  nodeId: string | null | undefined,
): string | null {
  if (nodeId && places.some((p) => p.id === nodeId)) return nodeId;
  return places.find((p) => p.isThisDevice)?.id ?? null;
}

function ownsService(): boolean {
  return useLocalNode().ownership.value === 'own';
}

function currentThisId(sc: UseStorageControlReturn): string | null {
  const node = useLocalNode();
  return thisComputerPlaceId(sc.places.value, node.nodeId.value ?? node.info.value?.node_id ?? null);
}

export function useStorageFlow() {
  const toast = useToast();
  const { t } = useI18n();

  function say(text: string) {
    toast.show(text, 'error', 6500, { key: 'storage-control' });
  }

  /** One change, by the same path as the Q Control table (`changeMode`): it asks, refuses or applies. */
  async function apply(sc: UseStorageControlReturn, rowId: string, placeId: string, mode: DriveStorageMode, confirmed: boolean) {
    if (busy.value) return;
    busy.value = true;
    try {
      const res = await changeMode(sc, rowId, placeId, mode, { confirmed });
      const row = sc.rows.value.find((r) => r.id === rowId);
      const place = sc.places.value.find((p) => p.id === placeId);
      if (res.ok) {
        const state = mode === 'full' ? t('qcModeStored') : mode === 'on_demand' ? t('qcModeOnDemand') : t('qcModeHidden');
        toast.show(
          t('qcSaved')
            .replace('{row}', row ? row.name : '')
            .replace('{place}', place?.name ?? '')
            .replace('{state}', state),
          'success',
          4500,
          { key: 'storage-control' },
        );
      } else if ('ask' in res) {
        setConfirm({
          rowId, placeId, mode, kind: res.ask, offline: res.offline,
          subtitle: t('qcPopTitle').replace('{row}', row?.name ?? '').replace('{place}', place?.name ?? ''),
        });
      } else if ('refuse' in res) {
        say(refusalText(res.refuse, t, row?.places[placeId]?.onlyHereYandex === true));
      } else {
        if (res.error.code === 'changed_elsewhere') void sc.refresh();
        say(modeErrorText(res.error, t));
      }
    } catch (err) {
      say(modeErrorText(err, t));
    } finally {
      busy.value = false;
      releaseHold();
    }
  }

  /** The person turned the switch: `on` keeps the whole row here, `off` goes through `canRelease` first. */
  async function request(rowId: string, want: 'on' | 'off'): Promise<void> {
    // The menu was drawn for an own service; it may have changed hands since.
    if (!ownsService()) { say(t('qcOptNotOwn')); releaseHold(); return; }
    const sc = holdStorage();
    const placeId = currentThisId(sc);
    const row = sc.rows.value.find((r) => r.id === rowId);
    const place = sc.places.value.find((p) => p.id === placeId);
    if (!placeId || !row || !place) { releaseHold(); return; }

    if (want === 'on') {
      await apply(sc, rowId, placeId, 'full', false);
      return;
    }
    await apply(sc, rowId, placeId, 'on_demand', false);
  }

  function cancelConfirm(): void {
    setConfirm(null);
    releaseHold();
  }

  async function confirmGo(): Promise<void> {
    const c = confirm.value;
    if (!c) return;
    setConfirm(null);
    if (!ownsService()) { say(t('qcOptNotOwn')); releaseHold(); return; }
    const sc = holdStorage();
    await apply(sc, c.rowId, c.placeId, c.mode, true);
  }

  return { confirm, busy, request, cancelConfirm, confirmGo };
}

export function __resetStorageFlowForTests(): void {
  clearLinger();
  openMenus = 0;
  stopRowWatch?.();
  stopRowWatch = null;
  confirm.value = null;
  busy.value = false;
  holdScope?.stop();
  holdScope = null;
  held = null;
}
