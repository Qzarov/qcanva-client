import type { LocalNodeState } from './types';

/** How this computer's service stands with the hub, for the screens that show «on the network or not». */
export type LocalLink = 'online' | 'paused' | 'offline';

/**
 * `synced` and `syncing` mean it talks to the hub, but `syncing` before the first real status is only
 * a guess, so it does not count. A paused service is shown as paused, and for safety counts as not online.
 */
export function localLink(state: LocalNodeState, statusKnown: boolean): LocalLink {
  if (state === 'synced') return 'online';
  if (state === 'syncing') return statusKnown ? 'online' : 'offline';
  if (state === 'paused') return 'paused';
  return 'offline';
}
