export class DesktopError extends Error {
  readonly code: string;
  readonly files?: number;

  constructor(code: string, message: string, files?: number) {
    super(message);
    this.name = 'DesktopError';
    this.code = code;
    if (typeof files === 'number' && Number.isFinite(files)) {
      this.files = files;
    }
  }
}

export interface DesktopInfo {
  version: string;
  shell_version: string;
  configured: boolean;
  signed_in: boolean;
  autostart: boolean;
  running: boolean;
  socket: string | null;
  root: string | null;
  node_id: string | null;
  name: string | null;
  hub_url: string | null;
  email: string | null;
  default_root: string | null;
}

export interface DesktopSetupRequest {
  hubUrl: string;
  userToken: string;
  root: string;
  name?: string;
  mode?: 'full' | 'on_demand' | 'none';
  allowExisting?: boolean;
  autostart?: boolean;
}

export interface DesktopSetupResult {
  node_id: string;
  name: string;
  root: string;
  socket: string;
  started: string;
  autostart: boolean;
}

export type DesktopServiceAction = 'start' | 'stop';

export interface DesktopServiceResult {
  running: boolean;
}

export interface DesktopDiskInfo {
  total: number;
  free: number;
}

export type DesktopPauseCode =
  | 'user'
  | 'root_empty'
  | 'local_files_missing'
  | 'folder_missing'
  | 'local_files_changed'
  | 'hub_deletes_many'
  | 'root_changed'
  | 'root_older'
  | 'other';

export interface DesktopPauseInfo {
  id: string | null;
  code: DesktopPauseCode;
  restorable: boolean;
  files?: number;
  of?: number;
}

export type LocalNodeOwnership = 'own' | 'other' | 'unknown';

export type LocalNodeState =
  | 'unavailable'
  | 'agent_missing'
  | 'agent_too_old'
  | 'not_connected'
  | 'wrong_account'
  | 'service_stopped'
  | 'offline'
  | 'guard_stop'
  | 'paused'
  | 'syncing'
  | 'synced';

export interface LocalNodeProgress {
  doneBytes: number;
  totalBytes: number;
  materializedBytes: number;
  activePaths: string[];
}

export interface AgentStatusLastCycle {
  failed?: boolean | number;
  offline?: boolean;
}

export interface AgentStatusPayload {
  ok?: boolean;
  protocol?: number;
  agent_version?: string;
  features?: string[];
  paused?: boolean;
  reason?: string | null;
  pause?: DesktopPauseInfo | null;
  /** ISO-8601 UTC while cleanup mode is on, otherwise null. */
  cleanup_until?: string | null;
  running_cycle?: boolean;
  last_error?: string | null;
  last_cycle?: AgentStatusLastCycle | null;
  offline?: boolean;
  pending_download_files?: number;
  pending_upload_files?: number;
  pending_download_bytes?: number;
  pending_upload_bytes?: number;
  materialized_bytes?: number;
  download_current_files?: string[];
  root?: string | null;
  node_id?: string | null;
  [key: string]: unknown;
}

export type AgentStreamEvent =
  | { event: 'status'; status: AgentStatusPayload }
  | { event: 'cycle_started' }
  | {
      event: 'cycle_finished';
      last_cycle?: AgentStatusLastCycle;
      offline?: boolean;
      failed?: boolean | number;
      error?: string | null;
    }
  | { event: 'policy_changed' }
  | { event: 'paused'; reason?: string | null; pause?: DesktopPauseInfo | null }
  | { event: 'resumed' }
  | { event: 'cleanup_changed'; cleanup_until?: string | null }
  | { event: 'error'; message?: string | null; error?: string | null }
  | {
      event: 'download_progress';
      hash?: string;
      path?: string;
      name?: string;
      done_bytes?: number;
      total_bytes?: number;
      doneBytes?: number;
      totalBytes?: number;
    }
  | { event: 'download_finished'; hash?: string; path?: string; name?: string }
  | {
      event: 'upload_progress';
      hash?: string;
      path?: string;
      name?: string;
      done_bytes?: number;
      total_bytes?: number;
      doneBytes?: number;
      totalBytes?: number;
    }
  | { event: 'upload_finished'; hash?: string; path?: string; name?: string }
  | { event: string; [key: string]: unknown };

export type AgentEventMessage =
  | { type: 'connected'; status: AgentStatusPayload }
  | { type: 'disconnected' }
  | { type: 'event'; event: AgentStreamEvent };
