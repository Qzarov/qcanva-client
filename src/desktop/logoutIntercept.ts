import { onMounted, ref, shallowRef } from 'vue';
import { ApiError } from '../api/client';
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

/** The hub measured 1.4 s on 50 000 files on a fast laptop: a slow one needs much more. */
export const LOGOUT_IMPACT_TIMEOUT_MS = 8_000;

/** `clear`: nothing is at risk, or the hub has no such check. `unknown`: it could not be found out. */
export type LogoutImpactResult =
  | { state: 'risk'; impact: DriveLogoutImpact }
  | { state: 'clear' }
  | { state: 'unknown' };

/** No check on this hub: the route is missing (old hub), or the feature or what it stands on is off. */
function unsupported(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 404 || (err.status === 409 && err.body?.code === 'prerequisite_flag_off'));
}

function isImpact(r: unknown): r is DriveLogoutImpact {
  const groups = r as Partial<DriveLogoutImpact> | null | undefined;
  return [groups?.toZero, groups?.belowRequired].every((g) => typeof g?.files === 'number' && Array.isArray(g.sample));
}

/** What disconnecting this computer would cost, asked of the hub. The check never blocks signing out. */
export async function readLogoutImpact(nodeId: string | null, timeoutMs = LOGOUT_IMPACT_TIMEOUT_MS): Promise<LogoutImpactResult> {
  if (!nodeId) return { state: 'clear' };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const r: unknown = await Promise.race([
      driveApi.getLogoutImpact(nodeId),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs); }),
    ]);
    if (!isImpact(r)) return { state: 'unknown' };
    return r.toZero.files + r.belowRequired.files > 0 ? { state: 'risk', impact: r } : { state: 'clear' };
  } catch (err) {
    return { state: unsupported(err) ? 'clear' : 'unknown' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * For a confirmation dialog: asks once on mount; `checking` is true until that first answer or the timeout.
 * `recheck` asks again (`rechecking`), leaving what is shown until the new answer.
 */
export function useLogoutImpact(nodeId: () => string | null) {
  const impact = shallowRef<DriveLogoutImpact | null>(null);
  const unknown = ref(false);
  const checking = ref(true);
  const rechecking = ref(false);
  async function ask() {
    const r = await readLogoutImpact(nodeId());
    impact.value = r.state === 'risk' ? r.impact : null;
    unknown.value = r.state === 'unknown';
  }
  async function recheck() {
    if (checking.value || rechecking.value) return;
    rechecking.value = true;
    await ask();
    rechecking.value = false;
  }
  onMounted(async () => {
    await ask();
    checking.value = false;
  });
  return { impact, unknown, checking, rechecking, recheck };
}

export function __resetLogoutInterceptForTests(): void {
  pending.value = null;
  hosts.length = 0;
  bypass = false;
}
