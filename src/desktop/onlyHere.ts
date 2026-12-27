import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue';
import { driveApi } from '../api/drive';
import { useI18n } from '../composables/useI18n';
import { formatFiles, formatFilesAndSize } from '../utils/deviceStatus';
import type { HeldFolder } from './heldFolders';

export interface OnlyHere {
  files: number;
  /** Null when the count comes from the storage map, which has no byte count for «only here». */
  bytes: number | null;
  /** How many of them are under «не на Q Hub» and will never be uploaded. */
  offHub: number;
}
/** `unknown`: neither source answered in time. Nothing is claimed, and the person is told so. */
export type OnlyHereResult = OnlyHere | 'unknown' | null;

export const ONLY_HERE_TIMEOUT_MS = 10_000;
const SPLIT_TIMEOUT_MS = 3_000;

async function fromStorageMap(nodeId: string): Promise<OnlyHere | null> {
  const map = await driveApi.getStorageMap();
  const rows = map.folders ?? [];
  // With hub rules the nested folders are rows too, and every row counts its whole subtree.
  let files = 0;
  for (const f of rows) {
    if (f.parentId) continue;
    for (const d of f.devices ?? []) if (d.nodeId === nodeId) files += d.onlyHereFiles ?? 0;
  }
  // The map cannot tell the files that are never uploaded (the rule skips some kinds, and a cut map may lack
  // the rule's own row), and counts a hub copy its own way: with a rule in sight the summary is asked too.
  const ruled = map.foldersTruncated || rows.some((f) => f.effectiveHubRule?.mode === 'device_only');
  const offOnly = ruled ? await keptOffOnly(nodeId) : 0;
  const total = Math.max(files, offOnly);
  return total > 0 ? { files: total, bytes: null, offHub: offOnly } : null;
}

/** Files under «не на Q Hub» that only this computer holds; 0 when the summary does not say in time. */
function keptOffOnly(nodeId: string): Promise<number> {
  const asked = driveApi.getSafety().then(
    (s) => s.notOnHub.devices.find((d) => d.nodeId === nodeId)?.offHubOnlyHereFiles ?? 0,
    () => 0,
  );
  return Promise.race([asked, new Promise<number>((resolve) => setTimeout(() => resolve(0), SPLIT_TIMEOUT_MS))]);
}

async function fromSafety(nodeId: string): Promise<OnlyHere | null> {
  const safety = await driveApi.getSafety();
  const devices = safety.notOnHub.devices;
  const entry = devices.find((d) => d.nodeId === nodeId);
  const offHub = entry?.offHubOnlyHereFiles ?? 0;
  const files = (entry?.files ?? 0) + offHub;
  if (files > 0) return { files, bytes: entry!.bytes + (entry!.offHubOnlyHereBytes ?? 0), offHub };
  // An older hub lists devices without the counts of kept-off files: nothing is known about them.
  // (A current hub also lists a device that has only such files, so an empty list means none.)
  if (safety.deviceOnlyFiles && devices.length && !devices.some((d) => d.offHubOnlyHereFiles !== undefined)) {
    throw new Error('files kept off Q Hub are not listed by device');
  }
  return null;
}

async function lookup(nodeId: string): Promise<OnlyHereResult> {
  // The storage map counts files whose only verified copy is on this node (`onlyHereFiles`): the exact number.
  try {
    return await fromStorageMap(nodeId);
  } catch {
    // No map (old hub, error): the safety summary, the same source as removing a device. It counts files
    // that are not on the hub and are here, which can include files that other devices hold too.
  }
  try {
    return await fromSafety(nodeId);
  } catch {
    return 'unknown';
  }
}

/** Files that exist only on this computer; `unknown` when it could not be checked within 10 s. */
export function readOnlyHere(nodeId: string | null, timeoutMs = ONLY_HERE_TIMEOUT_MS): Promise<OnlyHereResult> {
  if (!nodeId) return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve('unknown'), timeoutMs);
    void lookup(nodeId).then((r) => { clearTimeout(timer); resolve(r); });
  });
}

/** Loads the warning when the dialog opens; `checking` is true until the answer or the timeout. */
export function useOnlyHereWarning(nodeId: () => string | null, held: () => readonly HeldFolder[] = () => []): {
  onlyHere: Ref<OnlyHere | null>;
  unknown: Ref<boolean>;
  checking: Ref<boolean>;
  /** The main button must say «Отключить всё равно». */
  risky: () => boolean;
  text: () => string;
  /** The sentence about held folders ('' without them); shown whatever else the dialog says. */
  heldText: () => string;
  /** Asks again; the old sentence stays until the answer. */
  recheck: () => Promise<void>;
} {
  const { t, locale } = useI18n();
  const onlyHere = ref<OnlyHere | null>(null);
  const unknown = ref(false);
  const checking = ref(true);
  let gone = false;
  onBeforeUnmount(() => { gone = true; });
  async function recheck() {
    checking.value = true;
    const r = await readOnlyHere(nodeId());
    if (gone) return;
    unknown.value = r === 'unknown';
    onlyHere.value = r === 'unknown' ? null : r;
    checking.value = false;
  }
  onMounted(recheck);
  return {
    recheck,
    onlyHere,
    unknown,
    checking,
    risky: () => unknown.value || onlyHere.value !== null || held().length > 0,
    heldText: () => {
      const list = held();
      if (!list.length) return '';
      const names = list.slice(0, 3).map((f) => t('cupQuotedName').replace('{name}', () => f.name)).join(', ');
      return t('dskHeldOnlyHere').replace('{names}', () => (list.length > 3 ? `${names}…` : names));
    },
    text: () => {
      if (unknown.value) return t('dskDisconnectUnknown');
      const o = onlyHere.value;
      if (!o) return '';
      const what = o.bytes === null ? formatFiles(o.files, locale.value, t) : formatFilesAndSize(o.files, o.bytes, locale.value, t);
      // Waiting for the upload is no advice for files that are never uploaded.
      if (o.offHub >= o.files) return t('dskDisconnectOnlyOff').replace('{files}', what);
      const text = t('dskDisconnectOnlyHere').replace('{files}', what);
      return o.offHub ? `${text} ${t('dskDisconnectSomeOff').replace('{files}', formatFiles(o.offHub, locale.value, t))}` : text;
    },
  };
}
