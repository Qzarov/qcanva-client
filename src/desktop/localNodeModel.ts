import type {
  AgentEventMessage,
  AgentStatusPayload,
  DesktopInfo,
  DesktopPauseCode,
  DesktopPauseInfo,
  LocalNodeOwnership,
  LocalNodeProgress,
  LocalNodeState,
} from './types';

/**
 * Pure state machine for the local desktop storage node (no Vue, timers, or I/O).
 *
 * Generation rule:
 * Every transition that increments a request generation (`infoGen`, `statusGen`,
 * `devicesGen`) while the session is active MUST emit (or schedule) the replacement
 * request of that generation, answer it inline (`connected` / `event: 'status'`),
 * or transition to a state where no request of that kind applies (e.g. `stop`,
 * signed-out, service stopped, or agent missing/too old). In particular,
 * `connected` always emits `fetchInfo` alongside its bumped `infoGen`.
 */

const VALID_PAUSE_CODES = new Set<DesktopPauseCode>([
  'user',
  'root_empty',
  'local_files_missing',
  'folder_missing',
  'local_files_changed',
  'hub_deletes_many',
  'root_changed',
  'root_older',
  'other',
]);

export interface ActiveTransfer {
  readonly key: string;
  readonly direction: 'download' | 'upload';
  readonly hash: string | null;
  readonly path: string;
  readonly doneBytes: number;
  readonly totalBytes: number;
}

export interface LocalNodeModel {
  readonly desktopAvailable: boolean;
  readonly currentHubUrl: string;
  readonly active: boolean;
  readonly session: number;

  readonly infoGen: number;
  readonly statusGen: number;
  readonly devicesGen: number;

  readonly info: DesktopInfo | null;
  readonly infoErrorCode: string | null;
  readonly status: AgentStatusPayload | null;
  readonly statusFailed: boolean;
  readonly streamDisconnected: boolean;
  /**
   * Live pause override from `paused`/`resumed` events when fresher than `status`.
   * - `undefined`: follow `status`
   * - `DesktopPauseInfo`: live `paused` event
   * - `null`: live `resumed` event
   */
  readonly livePause: DesktopPauseInfo | null | undefined;

  readonly signedIn: boolean;
  readonly devicesLoaded: boolean;
  readonly accountDeviceIds: ReadonlySet<string>;

  readonly activeTransfers: readonly ActiveTransfer[];
}

export type LocalNodeEffect =
  | { readonly type: 'fetchInfo'; readonly session: number; readonly gen: number }
  | { readonly type: 'fetchStatus'; readonly session: number; readonly gen: number }
  | { readonly type: 'scheduleStatusRefresh'; readonly session: number }
  | { readonly type: 'cancelStatusDebounce'; readonly session: number }
  | { readonly type: 'fetchDevices'; readonly session: number; readonly gen: number }
  | { readonly type: 'fetchDisk'; readonly session: number };

export type LocalNodeInput =
  | { readonly type: 'start'; readonly desktopAvailable: boolean; readonly signedIn: boolean; readonly currentHubUrl?: string }
  | { readonly type: 'stop' }
  | { readonly type: 'refresh'; readonly desktopAvailable: boolean; readonly signedIn: boolean; readonly currentHubUrl?: string }
  | { readonly type: 'authChanged'; readonly signedIn: boolean }
  | { readonly type: 'debouncedStatusDue' }
  | { readonly type: 'infoOk'; readonly gen: number; readonly info: DesktopInfo }
  | { readonly type: 'infoErr'; readonly gen: number; readonly code: string }
  | { readonly type: 'statusOk'; readonly gen: number; readonly payload: unknown }
  | { readonly type: 'statusErr'; readonly gen: number; readonly code: string }
  | { readonly type: 'devicesOk'; readonly gen: number; readonly deviceIds: readonly string[] }
  | { readonly type: 'devicesErr'; readonly gen: number }
  | { readonly type: 'agentEvent'; readonly session: number; readonly message: AgentEventMessage };

export interface ReduceResult {
  readonly model: LocalNodeModel;
  readonly effects: readonly LocalNodeEffect[];
}

const CLEARED_STATUS_FIELDS = {
  status: null as AgentStatusPayload | null,
  livePause: undefined as DesktopPauseInfo | null | undefined,
  statusFailed: false,
  streamDisconnected: false,
  activeTransfers: [] as readonly ActiveTransfer[],
};

export function normalizeHubUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '').replace(/\/api$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const pathname = parsed.pathname.replace(/\/+$/, '').replace(/\/api$/, '');
    return `${parsed.origin.toLowerCase()}${pathname}`;
  } catch {
    return trimmed.toLowerCase();
  }
}

export function normalizePause(status: AgentStatusPayload | null): DesktopPauseInfo | null {
  if (!status) return null;

  if (status.pause && typeof status.pause === 'object') {
    const raw = status.pause;
    const code: DesktopPauseCode = VALID_PAUSE_CODES.has(raw.code) ? raw.code : 'other';
    const out: DesktopPauseInfo = {
      id: typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : null,
      code,
      restorable: Boolean(raw.restorable),
    };
    if (typeof raw.files === 'number' && Number.isFinite(raw.files)) out.files = raw.files;
    if (typeof raw.of === 'number' && Number.isFinite(raw.of)) out.of = raw.of;
    return out;
  }

  if (!status.paused) return null;

  const reason = typeof status.reason === 'string' ? status.reason.trim() : '';
  return {
    id: null,
    code: reason === 'paused by user' ? 'user' : 'other',
    restorable: false,
  };
}

export function unwrapStatus(payload: unknown): AgentStatusPayload | null {
  if (!payload || typeof payload !== 'object') return null;
  const rec = payload as Record<string, unknown>;
  return rec.status && typeof rec.status === 'object'
    ? (rec.status as AgentStatusPayload)
    : (rec as AgentStatusPayload);
}

function isStatusIdle(status: AgentStatusPayload): boolean {
  return (
    !status.running_cycle
    && !(typeof status.pending_download_files === 'number' && status.pending_download_files > 0)
    && !(typeof status.pending_upload_files === 'number' && status.pending_upload_files > 0)
  );
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function upsertTransfer(
  transfers: readonly ActiveTransfer[],
  direction: 'download' | 'upload',
  ev: Record<string, unknown>,
): readonly ActiveTransfer[] {
  const hash = nonEmptyString(ev.hash);
  const path = nonEmptyString(ev.path) ?? nonEmptyString(ev.name) ?? '';
  const key = hash ?? (path || direction);
  const doneBytes = typeof ev.done_bytes === 'number' && Number.isFinite(ev.done_bytes)
    ? ev.done_bytes
    : typeof ev.doneBytes === 'number' && Number.isFinite(ev.doneBytes)
      ? ev.doneBytes
      : 0;
  const totalBytes = typeof ev.total_bytes === 'number' && Number.isFinite(ev.total_bytes)
    ? ev.total_bytes
    : typeof ev.totalBytes === 'number' && Number.isFinite(ev.totalBytes)
      ? ev.totalBytes
      : 0;

  const nextEntry: ActiveTransfer = { key, direction, hash, path, doneBytes, totalBytes };
  let replaced = false;
  const next = transfers.map((item) => {
    if (
      item.direction === direction
      && (item.key === key || (hash !== null && item.hash === hash) || (path !== '' && item.path === path))
    ) {
      replaced = true;
      return nextEntry;
    }
    return item;
  });
  return replaced ? next : [...next, nextEntry];
}

function removeTransfer(
  transfers: readonly ActiveTransfer[],
  direction: 'download' | 'upload',
  ev: Record<string, unknown>,
): readonly ActiveTransfer[] {
  const hash = nonEmptyString(ev.hash);
  const path = nonEmptyString(ev.path) ?? nonEmptyString(ev.name) ?? '';

  if (hash === null && path === '') {
    return transfers.filter((item) => !(item.direction === direction && item.key === direction));
  }

  return transfers.filter((item) => {
    if (item.direction !== direction) return true;
    if (hash !== null && (item.hash === hash || item.key === hash)) return false;
    if (path !== '' && (item.path === path || item.key === path)) return false;
    return true;
  });
}

export function createInitialLocalNodeModel(options?: {
  desktopAvailable?: boolean;
  currentHubUrl?: string;
  signedIn?: boolean;
}): LocalNodeModel {
  return {
    desktopAvailable: Boolean(options?.desktopAvailable),
    currentHubUrl: normalizeHubUrl(options?.currentHubUrl ?? ''),
    active: false,
    session: 0,

    infoGen: 0,
    statusGen: 0,
    devicesGen: 0,

    info: null,
    infoErrorCode: null,
    ...CLEARED_STATUS_FIELDS,

    signedIn: Boolean(options?.signedIn),
    devicesLoaded: false,
    accountDeviceIds: new Set<string>(),
  };
}

export function deriveOwnership(model: LocalNodeModel): LocalNodeOwnership {
  if (!model.desktopAvailable) return 'unknown';
  if (model.infoErrorCode === 'agent_missing' || model.infoErrorCode === 'agent_too_old') {
    return 'unknown';
  }
  const info = model.info;
  if (!info || !info.configured || !info.signed_in) return 'unknown';

  const agentHub = nonEmptyString(info.hub_url);
  if (agentHub !== null && model.currentHubUrl.length > 0 && normalizeHubUrl(agentHub) !== model.currentHubUrl) {
    return 'other';
  }

  if (!model.devicesLoaded) return 'unknown';

  const agentNodeId = nonEmptyString(info.node_id);
  if (agentNodeId === null) return 'unknown';
  if (!model.accountDeviceIds.has(agentNodeId)) return 'other';
  if (agentHub === null) return 'unknown';

  return 'own';
}

export function derivePause(model: LocalNodeModel): DesktopPauseInfo | null {
  return model.livePause !== undefined ? model.livePause : normalizePause(model.status);
}

export function deriveNodeId(model: LocalNodeModel): string | null {
  if (!model.info?.configured || !model.info?.signed_in) return null;
  return nonEmptyString(model.info.node_id) ?? nonEmptyString(model.status?.node_id);
}

/** Epoch ms until which cleanup mode is on; null when off or unparsable. */
export function deriveCleanupUntil(model: LocalNodeModel): number | null {
  const raw = model.status?.cleanup_until;
  if (typeof raw !== 'string' || raw.length === 0) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

export function deriveFeatures(model: LocalNodeModel): string[] {
  const list = model.status?.features;
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
}

export function deriveProgress(model: LocalNodeModel): LocalNodeProgress {
  let doneBytes = 0;
  let totalBytes = 0;
  const pathSet = new Set<string>();

  for (const item of model.activeTransfers) {
    doneBytes += item.doneBytes;
    totalBytes += item.totalBytes;
    if (item.path) pathSet.add(item.path);
  }

  const st = model.status;
  if (totalBytes === 0 && st) {
    const down = typeof st.pending_download_bytes === 'number' && Number.isFinite(st.pending_download_bytes)
      ? st.pending_download_bytes
      : 0;
    const up = typeof st.pending_upload_bytes === 'number' && Number.isFinite(st.pending_upload_bytes)
      ? st.pending_upload_bytes
      : 0;
    totalBytes = down + up;
  }

  if (Array.isArray(st?.download_current_files)) {
    for (const p of st.download_current_files) {
      if (typeof p === 'string' && p.length > 0) pathSet.add(p);
    }
  }

  const materializedBytes = typeof st?.materialized_bytes === 'number' && Number.isFinite(st.materialized_bytes)
    ? st.materialized_bytes
    : 0;

  return { doneBytes, totalBytes, materializedBytes, activePaths: Array.from(pathSet) };
}

export function deriveState(model: LocalNodeModel): LocalNodeState {
  if (!model.desktopAvailable) return 'unavailable';
  if (model.infoErrorCode === 'agent_missing') return 'agent_missing';
  if (model.infoErrorCode === 'agent_too_old') return 'agent_too_old';
  if (!model.info?.configured || !model.info?.signed_in) return 'not_connected';
  if (deriveOwnership(model) === 'other') return 'wrong_account';
  if (!model.info.running || model.streamDisconnected || model.statusFailed) return 'service_stopped';

  const currentPause = derivePause(model);
  if (currentPause) {
    return currentPause.code === 'user' ? 'paused' : 'guard_stop';
  }

  // Before the first real `status` snapshot arrives for a running service,
  // never report `synced`; report `syncing` with zero progress instead.
  const st = model.status;
  if (!st) return 'syncing';
  if (st.last_cycle?.offline === true || st.offline === true) return 'offline';

  const hasPending =
    st.running_cycle === true
    || (typeof st.pending_download_files === 'number' && st.pending_download_files > 0)
    || (typeof st.pending_upload_files === 'number' && st.pending_upload_files > 0)
    || model.activeTransfers.length > 0;
  return hasPending ? 'syncing' : 'synced';
}

function applySnapshotFromStream(
  model: LocalNodeModel,
  snapshot: AgentStatusPayload | null,
  fromConnected: boolean,
): ReduceResult {
  const nextStatusGen = model.statusGen + 1;
  const nextTransfers = snapshot && isStatusIdle(snapshot) ? [] : model.activeTransfers;
  const snapNodeId = nonEmptyString(snapshot?.node_id);
  const infoNodeId = nonEmptyString(model.info?.node_id);
  const nodeChanged = Boolean(snapNodeId !== null && infoNodeId !== null && snapNodeId !== infoNodeId);

  // `connected` always emits `fetchInfo` alongside its bumped `infoGen` so an
  // in-flight `refresh()` is never silently dropped without a replacement.
  const shouldFetchInfo = fromConnected || nodeChanged;
  const nextInfoGen = shouldFetchInfo ? model.infoGen + 1 : model.infoGen;

  let nextInfo = model.info;
  if (nextInfo) {
    if (nodeChanged && snapNodeId !== null) {
      nextInfo = { ...nextInfo, running: true, node_id: snapNodeId, hub_url: null };
    } else if (fromConnected && !nextInfo.running) {
      nextInfo = { ...nextInfo, running: true };
    }
  }

  const effects: LocalNodeEffect[] = [{ type: 'cancelStatusDebounce', session: model.session }];
  if (shouldFetchInfo) {
    effects.push({ type: 'fetchInfo', session: model.session, gen: nextInfoGen });
  }

  return {
    model: {
      ...model,
      info: nextInfo,
      infoGen: nextInfoGen,
      status: snapshot,
      statusGen: nextStatusGen,
      statusFailed: false,
      streamDisconnected: false,
      livePause: undefined,
      activeTransfers: nextTransfers,
    },
    effects,
  };
}

export function reduce(model: LocalNodeModel, input: LocalNodeInput): ReduceResult {
  switch (input.type) {
    case 'start': {
      const nextSession = model.session + 1;
      const nextHub = input.currentHubUrl !== undefined
        ? normalizeHubUrl(input.currentHubUrl)
        : model.currentHubUrl;
      const nextInfoGen = input.desktopAvailable ? model.infoGen + 1 : model.infoGen;

      const nextModel: LocalNodeModel = {
        ...model,
        desktopAvailable: input.desktopAvailable,
        active: true,
        session: nextSession,
        currentHubUrl: nextHub,
        signedIn: input.signedIn,
        devicesLoaded: false,
        accountDeviceIds: new Set<string>(),
        infoGen: nextInfoGen,
      };

      return {
        model: nextModel,
        effects: input.desktopAvailable
          ? [{ type: 'fetchInfo', session: nextSession, gen: nextInfoGen }]
          : [],
      };
    }

    case 'stop': {
      const nextSession = model.session + 1;
      return {
        model: {
          ...model,
          active: false,
          session: nextSession,
          infoGen: model.infoGen + 1,
          statusGen: model.statusGen + 1,
          devicesGen: model.devicesGen + 1,
          info: null,
          infoErrorCode: null,
          devicesLoaded: false,
          accountDeviceIds: new Set<string>(),
          ...CLEARED_STATUS_FIELDS,
        },
        effects: [{ type: 'cancelStatusDebounce', session: nextSession }],
      };
    }

    case 'refresh': {
      const nextHub = input.currentHubUrl !== undefined
        ? normalizeHubUrl(input.currentHubUrl)
        : model.currentHubUrl;
      if (!input.desktopAvailable) {
        return {
          model: { ...model, desktopAvailable: false, currentHubUrl: nextHub, signedIn: input.signedIn },
          effects: [],
        };
      }

      const authFlipped = input.signedIn !== model.signedIn;
      const nextInfoGen = model.infoGen + 1;
      const nextDevicesGen = authFlipped ? model.devicesGen + 1 : model.devicesGen;
      const effects: LocalNodeEffect[] = [{ type: 'fetchInfo', session: model.session, gen: nextInfoGen }];
      if (authFlipped && input.signedIn && model.info?.configured && model.info?.signed_in) {
        effects.push({ type: 'fetchDevices', session: model.session, gen: nextDevicesGen });
      }

      return {
        model: {
          ...model,
          desktopAvailable: true,
          currentHubUrl: nextHub,
          signedIn: input.signedIn,
          devicesLoaded: authFlipped ? false : model.devicesLoaded,
          accountDeviceIds: authFlipped ? new Set<string>() : model.accountDeviceIds,
          infoGen: nextInfoGen,
          devicesGen: nextDevicesGen,
        },
        effects,
      };
    }

    case 'authChanged': {
      const nextDevicesGen = model.devicesGen + 1;
      const nextModel: LocalNodeModel = {
        ...model,
        signedIn: input.signedIn,
        devicesGen: nextDevicesGen,
        devicesLoaded: false,
        accountDeviceIds: new Set<string>(),
      };

      const shouldFetchDevices =
        nextModel.desktopAvailable
        && nextModel.active
        && input.signedIn
        && Boolean(nextModel.info?.configured && nextModel.info?.signed_in);

      return {
        model: nextModel,
        effects: shouldFetchDevices
          ? [{ type: 'fetchDevices', session: nextModel.session, gen: nextDevicesGen }]
          : [],
      };
    }

    case 'debouncedStatusDue': {
      if (!model.desktopAvailable || !model.active) return { model, effects: [] };
      if (!model.info?.configured || !model.info?.signed_in || !model.info?.running) {
        return { model, effects: [] };
      }
      const nextStatusGen = model.statusGen + 1;
      return {
        model: { ...model, statusGen: nextStatusGen },
        effects: [{ type: 'fetchStatus', session: model.session, gen: nextStatusGen }],
      };
    }

    case 'infoOk': {
      if (input.gen !== model.infoGen) return { model, effects: [] };

      const prevNodeId = nonEmptyString(model.info?.node_id) ?? nonEmptyString(model.status?.node_id);
      const nextNodeId = nonEmptyString(input.info.node_id);
      const nodeChanged = Boolean(prevNodeId !== null && nextNodeId !== null && prevNodeId !== nextNodeId);

      const effects: LocalNodeEffect[] = [{ type: 'fetchDisk', session: model.session }];
      let nextDevicesGen = model.devicesGen;
      const nextStatusGen = model.statusGen + 1;

      if (input.info.configured && input.info.signed_in) {
        if (model.signedIn) {
          nextDevicesGen = model.devicesGen + 1;
          effects.push({ type: 'fetchDevices', session: model.session, gen: nextDevicesGen });
        }

        if (input.info.running) {
          effects.push({ type: 'fetchStatus', session: model.session, gen: nextStatusGen });
          return {
            model: {
              ...model,
              info: input.info,
              infoErrorCode: null,
              devicesGen: nextDevicesGen,
              statusGen: nextStatusGen,
              ...(nodeChanged ? CLEARED_STATUS_FIELDS : { statusFailed: false, streamDisconnected: false }),
            },
            effects,
          };
        }
      }

      effects.push({ type: 'cancelStatusDebounce', session: model.session });
      return {
        model: {
          ...model,
          info: input.info,
          infoErrorCode: null,
          devicesGen: nextDevicesGen,
          statusGen: nextStatusGen,
          ...CLEARED_STATUS_FIELDS,
        },
        effects,
      };
    }

    case 'infoErr': {
      if (input.gen !== model.infoGen) return { model, effects: [] };

      if (input.code === 'agent_missing' || input.code === 'agent_too_old') {
        return {
          model: {
            ...model,
            infoErrorCode: input.code,
            info: null,
            statusGen: model.statusGen + 1,
            ...CLEARED_STATUS_FIELDS,
          },
          effects: [{ type: 'cancelStatusDebounce', session: model.session }],
        };
      }

      return {
        model: { ...model, infoErrorCode: input.code },
        effects: [],
      };
    }

    case 'statusOk': {
      if (input.gen !== model.statusGen) return { model, effects: [] };

      const snapshot = unwrapStatus(input.payload);
      if (!snapshot) return { model, effects: [] };

      const snapNodeId = nonEmptyString(snapshot.node_id);
      const infoNodeId = nonEmptyString(model.info?.node_id);
      const nodeChanged = Boolean(snapNodeId !== null && infoNodeId !== null && snapNodeId !== infoNodeId);

      const nextInfoGen = nodeChanged ? model.infoGen + 1 : model.infoGen;
      const nextInfo = nodeChanged && model.info && snapNodeId !== null
        ? { ...model.info, running: true, node_id: snapNodeId, hub_url: null }
        : model.info;

      return {
        model: {
          ...model,
          info: nextInfo,
          infoGen: nextInfoGen,
          status: snapshot,
          livePause: undefined,
          statusFailed: false,
          streamDisconnected: false,
          activeTransfers: isStatusIdle(snapshot) ? [] : model.activeTransfers,
        },
        effects: nodeChanged
          ? [{ type: 'fetchInfo', session: model.session, gen: nextInfoGen }]
          : [],
      };
    }

    case 'statusErr': {
      if (input.gen !== model.statusGen) return { model, effects: [] };

      if (input.code === 'agent_missing' || input.code === 'agent_too_old') {
        return {
          model: {
            ...model,
            infoErrorCode: input.code,
            info: null,
            ...CLEARED_STATUS_FIELDS,
          },
          effects: [{ type: 'cancelStatusDebounce', session: model.session }],
        };
      }

      if (input.code === 'not_configured' || input.code === 'not_running') {
        const nextInfoGen = model.infoGen + 1;
        const nextInfo = model.info
          ? input.code === 'not_configured'
            ? { ...model.info, signed_in: false, running: false }
            : { ...model.info, running: false }
          : null;
        return {
          model: {
            ...model,
            info: nextInfo,
            infoGen: nextInfoGen,
            ...CLEARED_STATUS_FIELDS,
            statusFailed: true,
          },
          effects: [
            { type: 'cancelStatusDebounce', session: model.session },
            { type: 'fetchInfo', session: model.session, gen: nextInfoGen },
          ],
        };
      }

      // Other real Rust error codes: io_error, timeout, bad_reply, service_error,
      // stopped, internal_error, shutting_down, unsupported.
      return {
        model: {
          ...model,
          ...CLEARED_STATUS_FIELDS,
          statusFailed: true,
        },
        effects: [{ type: 'cancelStatusDebounce', session: model.session }],
      };
    }

    case 'devicesOk': {
      if (input.gen !== model.devicesGen) return { model, effects: [] };

      const ids = new Set<string>();
      for (const id of input.deviceIds) {
        if (typeof id === 'string' && id.length > 0) ids.add(id);
      }
      return {
        model: { ...model, devicesLoaded: true, accountDeviceIds: ids },
        effects: [],
      };
    }

    case 'devicesErr': {
      if (input.gen !== model.devicesGen) return { model, effects: [] };
      return {
        model: { ...model, devicesLoaded: false, accountDeviceIds: new Set<string>() },
        effects: [],
      };
    }

    case 'agentEvent': {
      if (!model.desktopAvailable || !model.active || input.session !== model.session) {
        return { model, effects: [] };
      }

      const msg = input.message;
      if (msg.type === 'connected') {
        return applySnapshotFromStream(model, unwrapStatus(msg.status), true);
      }

      if (msg.type === 'disconnected') {
        const nextStatusGen = model.statusGen + 1;
        return {
          model: {
            ...model,
            ...CLEARED_STATUS_FIELDS,
            statusGen: nextStatusGen,
            streamDisconnected: true,
          },
          effects: [
            { type: 'cancelStatusDebounce', session: model.session },
            { type: 'fetchStatus', session: model.session, gen: nextStatusGen },
          ],
        };
      }

      if (msg.type !== 'event' || !msg.event || typeof msg.event !== 'object') {
        return { model, effects: [] };
      }

      const ev = msg.event;
      const kind = ev.event;
      const scheduleEffect: readonly LocalNodeEffect[] = [
        { type: 'scheduleStatusRefresh', session: model.session },
      ];

      if (kind === 'status') {
        return applySnapshotFromStream(model, unwrapStatus(ev), false);
      }

      switch (kind) {
        case 'paused': {
          const reason = typeof ev.reason === 'string' ? ev.reason : null;
          const rawPause = ev.pause && typeof ev.pause === 'object' ? (ev.pause as DesktopPauseInfo) : null;
          const nextPause = normalizePause({ paused: true, reason, pause: rawPause });
          const nextStatus = model.status
            ? { ...model.status, paused: true, running_cycle: false, reason, pause: nextPause }
            : null;
          return {
            model: {
              ...model,
              status: nextStatus,
              statusGen: model.statusGen + 1,
              livePause: nextPause,
            },
            effects: scheduleEffect,
          };
        }

        case 'cleanup_changed': {
          const until = typeof ev.cleanup_until === 'string' && ev.cleanup_until ? ev.cleanup_until : null;
          return {
            model: {
              ...model,
              status: model.status ? { ...model.status, cleanup_until: until } : null,
            },
            effects: scheduleEffect,
          };
        }

        case 'resumed': {
          const nextStatus = model.status
            ? { ...model.status, paused: false, reason: null, pause: null }
            : null;
          return {
            model: {
              ...model,
              status: nextStatus,
              statusGen: model.statusGen + 1,
              livePause: null,
            },
            effects: scheduleEffect,
          };
        }

        case 'cycle_started': {
          return {
            model: {
              ...model,
              status: model.status ? { ...model.status, running_cycle: true } : null,
            },
            effects: scheduleEffect,
          };
        }

        case 'cycle_finished': {
          let nextStatus = model.status;
          if (nextStatus) {
            const offline = ev.last_cycle && typeof ev.last_cycle === 'object'
              ? Boolean((ev.last_cycle as { offline?: unknown }).offline)
              : 'offline' in ev
                ? Boolean(ev.offline)
                : Boolean(nextStatus.last_cycle?.offline);
            nextStatus = {
              ...nextStatus,
              running_cycle: false,
              pending_download_files: 0,
              pending_upload_files: 0,
              last_cycle: { ...nextStatus.last_cycle, offline },
            };
          }
          return {
            model: { ...model, status: nextStatus, activeTransfers: [] },
            effects: scheduleEffect,
          };
        }

        case 'error': {
          return {
            model: {
              ...model,
              status: model.status
                ? { ...model.status, running_cycle: false, pending_download_files: 0, pending_upload_files: 0 }
                : null,
            },
            effects: scheduleEffect,
          };
        }

        case 'download_progress':
        case 'upload_progress': {
          const direction = kind === 'download_progress' ? 'download' : 'upload';
          return {
            model: {
              ...model,
              activeTransfers: upsertTransfer(model.activeTransfers, direction, ev as Record<string, unknown>),
            },
            effects: scheduleEffect,
          };
        }

        case 'download_finished':
        case 'upload_finished': {
          const direction = kind === 'download_finished' ? 'download' : 'upload';
          return {
            model: {
              ...model,
              activeTransfers: removeTransfer(model.activeTransfers, direction, ev as Record<string, unknown>),
            },
            effects: scheduleEffect,
          };
        }

        default:
          return { model, effects: scheduleEffect };
      }
    }
  }
}
