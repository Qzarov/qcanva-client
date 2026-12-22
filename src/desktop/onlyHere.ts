import { onMounted, ref, type Ref } from 'vue';
import { driveApi } from '../api/drive';
import { useI18n } from '../composables/useI18n';
import { formatFilesAndSize } from '../utils/deviceStatus';

/**
 * Files that exist only on this computer (no copy on the hub), from the safety summary, the same source the
 * device-removal dialog uses (`DriveDevicesView.removingOnlyHere`). Disconnecting takes the computer's copies out
 * of the account, so these files would be left without a copy anywhere else.
 */
export async function readOnlyHere(nodeId: string | null): Promise<{ files: number; bytes: number } | null> {
  if (!nodeId) return null;
  try {
    const safety = await driveApi.getSafety();
    const entry = safety.notOnHub.devices.find((d) => d.nodeId === nodeId && d.files > 0);
    return entry ? { files: entry.files, bytes: entry.bytes } : null;
  } catch {
    // An old hub without the summary, or no network: nothing is known, and nothing is claimed.
    return null;
  }
}

/** Loads the warning when the dialog opens; `checking` is true until the summary has answered. */
export function useOnlyHereWarning(nodeId: () => string | null): {
  onlyHere: Ref<{ files: number; bytes: number } | null>;
  checking: Ref<boolean>;
  text: () => string;
} {
  const { t, locale } = useI18n();
  const onlyHere = ref<{ files: number; bytes: number } | null>(null);
  const checking = ref(true);
  onMounted(async () => {
    onlyHere.value = await readOnlyHere(nodeId());
    checking.value = false;
  });
  return {
    onlyHere,
    checking,
    text: () => (onlyHere.value
      ? t('dskDisconnectOnlyHere').replace('{files}', formatFilesAndSize(onlyHere.value.files, onlyHere.value.bytes, locale.value, t))
      : ''),
  };
}
