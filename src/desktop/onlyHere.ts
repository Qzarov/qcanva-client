import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue';
import { driveApi } from '../api/drive';
import {
  readYandexFolders, yandexOnDevice, yandexParts, yandexUncheckedText, type YandexFolders, type YandexUnchecked,
} from '../storage-control/yandexFolders';
import { useI18n } from '../composables/useI18n';
import { formatFiles, formatFilesAndSize } from '../utils/deviceStatus';
import { heldOnlyHereText, type HeldFolder } from './heldFolders';

export interface OnlyHere {
  files: number;
  /** Null when the count comes from the storage map, which has no byte count for «only here». */
  bytes: number | null;
  /** How many of them are under «не на Q Hub» and will never be uploaded; null when not known. */
  offHub: number | null;
  /** Yandex Disk folders whose files are not known to have reached it; unset when there are none. */
  unchecked?: YandexUnchecked[];
}
/** `unknown`: neither source answered in time. Nothing is claimed, and the person is told so. */
export type OnlyHereResult = OnlyHere | 'unknown' | null;

export const ONLY_HERE_TIMEOUT_MS = 10_000;
const SPLIT_TIMEOUT_MS = 3_000;

async function fromStorageMap(nodeId: string, folderIds: Promise<YandexFolders>): Promise<OnlyHereResult> {
  const [map, yandexIds] = await Promise.all([driveApi.getStorageMap(), folderIds]);
  const rows = map.folders ?? [];
  // Files of a Yandex Disk folder are stored there, not «only here».
  const yandex = yandexParts(rows, yandexIds);
  const ya = map.folders ? yandexOnDevice(rows, yandex, nodeId) : { unchecked: [], unconfirmed: 0 };
  const extra = ya.unchecked.length ? { unchecked: ya.unchecked } : {};
  // With hub rules the nested folders are rows too, and every row counts its whole subtree.
  let files = 0;
  for (const f of rows) {
    if (f.parentId) continue;
    let here = 0;
    for (const d of f.devices ?? []) if (d.nodeId === nodeId) here += d.onlyHereFiles ?? 0;
    const onYandex = f.folderId ? yandex.get(f.folderId)?.onlyHere.get(nodeId) ?? 0 : 0;
    files += Math.max(0, here - onYandex);
  }
  // The map cannot tell the files that are never uploaded (the rule skips some kinds, and a cut map may lack
  // the rule's own row), and counts a hub copy its own way: with a rule in sight the summary is asked too.
  const ruled = map.foldersTruncated || rows.some((f) => f.effectiveHubRule?.mode === 'device_only' && !(f.folderId && yandex.get(f.folderId)?.inside));
  const offOnly = ruled ? await keptOffOnly(nodeId) : 0;
  // No answer is not «none»: with nothing counted by the map, nothing is known.
  // Files not confirmed by Yandex are only here too.
  files += ya.unconfirmed;
  if (offOnly === null) return files > 0 ? { files, bytes: null, offHub: null, ...extra } : 'unknown';
  const total = Math.max(files, offOnly);
  // More in the summary than in the map: the two count different files, so what part of all is kept off is not proven.
  // No sentence may promise that they will be uploaded to Q Hub.
  const offHub = ya.unconfirmed > 0 || (files > 0 && offOnly > files) ? null : offOnly;
  return total > 0 || ya.unchecked.length ? { files: total, bytes: null, offHub, ...extra } : null;
}

type Safety = Awaited<ReturnType<typeof driveApi.getSafety>>;

/** Files under «не на Q Hub» that only this computer holds, by the summary; null when it does not tell. */
function offHubOnlyHere(safety: Safety, nodeId: string): number | null {
  const devices = safety.notOnHub.devices;
  const entry = devices.find((d) => d.nodeId === nodeId);
  if (entry?.offHubOnlyHereFiles !== undefined) return entry.offHubOnlyHereFiles;
  if (safety.deviceOnlyFiles === 0) return 0;
  // A hub that counts by device also lists a device that has only such files.
  return !entry && devices.some((d) => d.offHubOnlyHereFiles !== undefined) ? 0 : null;
}

/** The same, asked with its own time limit: null on a failure or no answer. */
function keptOffOnly(nodeId: string): Promise<number | null> {
  const asked = driveApi.getSafety().then((s) => offHubOnlyHere(s, nodeId), () => null);
  return Promise.race([asked, new Promise<null>((resolve) => setTimeout(() => resolve(null), SPLIT_TIMEOUT_MS))]);
}

async function fromSafety(nodeId: string): Promise<OnlyHere | null> {
  const safety = await driveApi.getSafety();
  const entry = safety.notOnHub.devices.find((d) => d.nodeId === nodeId);
  // A hub without folder rules sends no such total at all: it keeps nothing off.
  const offHub = offHubOnlyHere(safety, nodeId) ?? (safety.deviceOnlyFiles === undefined ? 0 : null);
  const files = (entry?.files ?? 0) + (offHub ?? 0);
  if (files > 0) return { files, bytes: entry!.bytes + (entry!.offHubOnlyHereBytes ?? 0), offHub };
  if (offHub === null) throw new Error('files kept off Q Hub are not counted by device');
  return null;
}

async function lookup(nodeId: string): Promise<OnlyHereResult> {
  // The storage map counts files whose only verified copy is on this node (`onlyHereFiles`): the exact number.
  const folderIds = readYandexFolders();
  try {
    return await fromStorageMap(nodeId, folderIds);
  } catch {
    // No map (old hub, error): the safety summary, the same source as removing a device. It counts files
    // that are not on the hub and are here, which can include files that other devices hold too.
  }
  try {
    const found = await fromSafety(nodeId);
    // Without a map the connected folders cannot be told apart: with any, say they were not checked.
    if (!(await folderIds)?.size) return found;
    return { ...(found ?? { files: 0, bytes: null, offHub: 0 }), unchecked: [{ name: null, files: null }] };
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
  /** The sentence about Yandex Disk folders ('' without them); shown whatever else the dialog says. */
  yandexText: () => string;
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
    heldText: () => heldOnlyHereText(held(), t),
    yandexText: () => yandexUncheckedText(onlyHere.value?.unchecked ?? [], t, locale.value),
    text: () => {
      if (unknown.value) return t('dskDisconnectUnknown');
      const o = onlyHere.value;
      if (!o || o.files <= 0) return '';
      const what = o.bytes === null ? formatFiles(o.files, locale.value, t) : formatFilesAndSize(o.files, o.bytes, locale.value, t);
      // Waiting for the upload is no advice for files that are never uploaded.
      // The split is not known: no upload is promised.
      if (o.offHub === null) return t('dskDisconnectOnlyNoWait').replace('{files}', what);
      if (o.offHub >= o.files) return t('dskDisconnectOnlyOff').replace('{files}', what);
      const text = t('dskDisconnectOnlyHere').replace('{files}', what);
      return o.offHub ? `${text} ${t('dskDisconnectSomeOff').replace('{files}', formatFiles(o.offHub, locale.value, t))}` : text;
    },
  };
}
