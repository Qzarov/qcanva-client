import { onMounted, ref, shallowRef } from 'vue';
import { driveApi, type DriveLogoutImpact } from '../api/drive';
import { isDesktop } from './bridge';
import type { LocalNodeState } from './types';

/**
 * Signing out in the desktop shell first asks what to do with the sync service. The account menu only
 * calls `interceptLogout(proceed)`; the question itself is drawn by `DesktopShellHost`, so the menu
 * stays untouched and outside the shell nothing changes.
 */
const pending = ref<{ proceed: () => void; state: LocalNodeState } | null>(null);
/** The mounted host(s), each with a way to read the service state; the last one is asked. */
const hosts: Array<() => LocalNodeState> = [];
let bypass = false;

/** States in which there is a service of this account worth asking about. */
const NO_SERVICE: ReadonlySet<LocalNodeState> = new Set(['unavailable', 'agent_missing', 'agent_too_old', 'not_connected']);

export function registerLogoutHost(getState: () => LocalNodeState): () => void {
  hosts.push(getState);
  return () => {
    const i = hosts.indexOf(getState);
    if (i >= 0) hosts.splice(i, 1);
  };
}

/** True when the question took over: the caller must stop and let the dialog finish the sign-out. */
export function interceptLogout(proceed: () => void): boolean {
  if (bypass) { bypass = false; return false; }
  const getState = hosts[hosts.length - 1];
  if (!isDesktop() || !getState) return false;
  const state = getState();
  if (NO_SERVICE.has(state)) return false;
  pending.value = { proceed, state };
  return true;
}

export function useLogoutRequest() {
  return {
    pending,
    cancel(): void { pending.value = null; },
    /** The person chose: run the normal sign-out once, and let it through the interceptor. */
    finish(): void {
      const p = pending.value;
      pending.value = null;
      if (!p) return;
      bypass = true;
      try { p.proceed(); } finally { bypass = false; }
    },
  };
}

export const LOGOUT_IMPACT_TIMEOUT_MS = 3_000;

/**
 * What disconnecting this computer would cost, asked of the hub. Null when nothing is at risk, and also when
 * the hub cannot say (old hub, feature off, error, no answer in time): the check never blocks signing out.
 */
export async function readLogoutImpact(nodeId: string | null, timeoutMs = LOGOUT_IMPACT_TIMEOUT_MS): Promise<DriveLogoutImpact | null> {
  if (!nodeId) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const r = await Promise.race([
      driveApi.getLogoutImpact(nodeId),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); }),
    ]);
    const atRisk = r !== null && r.toZero.files + r.belowRequired.files > 0
      && Array.isArray(r.toZero.sample) && Array.isArray(r.belowRequired.sample);
    return atRisk ? r : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** For a confirmation dialog: asks once on mount; `checking` is true until the answer or the timeout. */
export function useLogoutImpact(nodeId: () => string | null) {
  const impact = shallowRef<DriveLogoutImpact | null>(null);
  const checking = ref(true);
  onMounted(async () => {
    impact.value = await readLogoutImpact(nodeId());
    checking.value = false;
  });
  return { impact, checking };
}

export function __resetLogoutInterceptForTests(): void {
  pending.value = null;
  hosts.length = 0;
  bypass = false;
}
