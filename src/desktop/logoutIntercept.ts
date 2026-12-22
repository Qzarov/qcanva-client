import { ref } from 'vue';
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

export function __resetLogoutInterceptForTests(): void {
  pending.value = null;
  hosts.length = 0;
  bypass = false;
}
