import type {
  AgentEventMessage,
  AgentStatusLastCycle,
  AgentStatusPayload,
  DesktopDiskInfo,
  DesktopInfo,
  DesktopPauseCode,
  DesktopPauseInfo,
  LocalNodeOwnership,
  LocalNodeProgress,
  LocalNodeState,
} from './types';

const VALID_PAUSE_CODES = new Set<DesktopPauseCode>([
  'user',
  'root_empty',
  'local_files_missing',
  'hub_deletes_many',
  'root_changed',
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
  readonly diskGen: number;
  readonly accountSeq: number;

  readonly info: DesktopInfo | null;
  readonly infoErrorCode: string | null;
  readonly status: AgentStatusPayload | null;
  readonly statusErrorCode: string | null;
  readonly streamDisconnected: boolean;
  /**
   * Live pause override from `paused`/`resumed` events when fresher than `status`.
   * - `undefined`: follow `status`
   * - `DesktopPauseInfo`: live `paused` event
   * - `null`: live `resumed` event
   */
  readonly livePause: DesktopPauseInfo | null | undefined;
  readonly disk: DesktopDiskInfo | null;

  readonly signedIn: boolean;
  readonly devicesLoaded: boolean;
  readonly accountDeviceIds: ReadonlySet<string>;

  readonly activeTransfers: readonly ActiveTransfer[];
}

export type LocalNodeEffect =
  | { readonly type: 'fetchInfo'; readonly session: number; readonly gen: number }
  | { readonly type: 'fetchStatus'; readonly session: number; readonly gen: number }
  | { readonly type: 'scheduleStatusRefresh'; readonly session: number }
  | { readonly type: 'cancelStatusDebounce' }
  | { readonly type: 'fetchDevices'; readonly session: number; readonly gen: number; readonly accountSeq: number }
  | { readonly type: 'fetchDisk'; readonly session: number; readonly gen: number };

export type LocalNodeInput =
  | { readonly type: 'setDesktopAvailable'; readonly available: boolean; readonly currentHubUrl?: string }
  | { readonly type: 'start'; readonly signedIn: boolean; readonly currentHubUrl?: string }
  | { readonly type: 'stop' }
  | { readonly type: 'refresh'; readonly signedIn: boolean; readonly currentHubUrl?: string }
  | { readonly type: 'authChanged'; readonly signedIn: boolean }
  | { readonly type: 'pollDisk' }
  | { readonly type: 'debouncedStatusDue' }
  | { readonly type: 'infoOk'; readonly session: number; readonly gen: number; readonly info: DesktopInfo }
  | { readonly type: 'infoErr'; readonly session: number; readonly gen: number; readonly code: string }
  | { readonly type: 'statusOk'; readonly session: number; readonly gen: number; readonly payload: unknown }
  | { readonly type: 'statusErr'; readonly session: number; readonly gen: number; readonly code: string }
  | {
      readonly type: 'devicesOk';
      readonly session: number;
      readonly gen: number;
      readonly accountSeq: number;
      readonly deviceIds: readonly string[];
    }
  | { readonly type: 'devicesErr'; readonly session: number; readonly gen: number; readonly accountSeq: number }
  | { readonly type: 'diskOk'; readonly session: number; readonly gen: number; readonly disk: DesktopDiskInfo }
  | { readonly type: 'diskErr'; readonly session: number; readonly gen: number }
  | { readonly type: 'agentEvent'; readonly session: number; readonly message: AgentEventMessage };

export interface ReduceResult {
  readonly model: LocalNodeModel;
  readonly effects: readonly LocalNodeEffect[];
}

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
  if (reason === 'paused by user') {
    return { id: null, code: 'user', restorable: false };
  }
  return { id: null, code: 'other', restorable: false };
}

export function unwrapStatus(payload: unknown): AgentStatusPayload | null {
  if (!payload || typeof payload !== 'object') return null;
  const rec = payload as Record<string, unknown>;
  if (rec.status && typeof rec.status === 'object') {
    return rec.status as AgentStatusPayload;
  }
  return rec as AgentStatusPayload;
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
    if (hash !== null && item.hash === hash) return false;
    if (path !== '' && item.path === path) return false;
    if (hash !== null && item.key === hash) return false;
    if (path !== '' && item.key === path) return false;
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
    diskGen: 0,
    accountSeq: 0,

    info: null,
    infoErrorCode: null,
    status: null,
    statusErrorCode: null,
    streamDisconnected: false,
    livePause: undefined,
    disk: null,

    signedIn: Boolean(options?.signedIn),
    devicesLoaded: false,
    accountDeviceIds: new Set<string>(),

    activeTransfers: [],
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
  if (agentHub !== null && model.currentHubUrl.length > 0) {
    if (normalizeHubUrl(agentHub) !== model.currentHubUrl) {
      return 'other';
    }
  }

  if (!model.devicesLoaded) {
    return 'unknown';
  }

  const agentNodeId = nonEmptyString(info.node_id);
  if (agentNodeId === null) {
    return 'unknown';
  }

  if (!model.accountDeviceIds.has(agentNodeId)) {
    return 'other';
  }

  if (agentHub === null) {
    return 'unknown';
  }

  return 'own';
}

export function derivePause(model: LocalNodeModel): DesktopPauseInfo | null {
  if (model.livePause !== undefined) {
    return model.livePause;
  }
  return normalizePause(model.status);
}

export function deriveNodeId(model: LocalNodeModel): string | null {
  if (!model.info || !model.info.configured || !model.info.signed_in) return null;
  const fromInfo = nonEmptyString(model.info.node_id);
  if (fromInfo !== null) return fromInfo;
  return nonEmptyString(model.status?.node_id);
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
    const pendingDown = typeof st.pending_download_bytes === 'number' && Number.isFinite(st.pending_download_bytes)
      ? st.pending_download_bytes
      : 0;
    const pendingUp = typeof st.pending_upload_bytes === 'number' && Number.isFinite(st.pending_upload_bytes)
      ? st.pending_upload_bytes
      : 0;
    totalBytes = pendingDown + pendingUp;
  }

  if (Array.isArray(st?.download_current_files)) {
    for (const p of st.download_current_files) {
      if (typeof p === 'string' && p.length > 0) pathSet.add(p);
    }
  }

  const materializedBytes = typeof st?.materialized_bytes === 'number' && Number.isFinite(st.materialized_bytes)
    ? st.materialized_bytes
    : 0;

  return {
    doneBytes,
    totalBytes,
    materializedBytes,
    activePaths: Array.from(pathSet),
  };
}

export function deriveState(model: LocalNodeModel): LocalNodeState {
  if (!model.desktopAvailable) return 'unavailable';
  if (model.infoErrorCode === 'agent_missing') return 'agent_missing';
  if (model.infoErrorCode === 'agent_too_old') return 'agent_too_old';
  if (!model.info || !model.info.configured || !model.info.signed_in) return 'not_connected';
  if (deriveOwnership(model) === 'other') return 'wrong_account';
  if (!model.info.running || model.streamDisconnected || model.statusErrorCode !== null) {
    return 'service_stopped';
  }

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
  if (hasPending) return 'syncing';

  return 'synced';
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

  const needsInfo =
    fromConnected
      ? (!model.info
          || !model.info.configured
          || !model.info.signed_in
          || model.infoErrorCode !== null
          || nodeChanged)
      : nodeChanged;

  const nextInfoGen = fromConnected || needsInfo ? model.infoGen + 1 : model.infoGen;

  let nextInfo = model.info;
  if (nextInfo) {
    if (nodeChanged && snapNodeId !== null) {
      // Clear hub_url until fresh `info` confirms the rebound agent's hub so
      // `ownership` can never report 'own' for the changed node.
      nextInfo = { ...nextInfo, running: true, node_id: snapNodeId, hub_url: null };
    } else if (fromConnected && !nextInfo.running) {
      nextInfo = { ...nextInfo, running: true };
    }
  }

  const effects: LocalNodeEffect[] = [{ type: 'cancelStatusDebounce' }];
  if (needsInfo) {
    effects.push({ type: 'fetchInfo', session: model.session, gen: nextInfoGen });
  }

  return {
    model: {
      ...model,
      info: nextInfo,
      infoGen: nextInfoGen,
      status: snapshot,
      statusGen: nextStatusGen,
      statusErrorCode: null,
      streamDisconnected: false,
      livePause: undefined,
      activeTransfers: nextTransfers,
    },
    effects,
  };
}

export function reduce(model: LocalNodeModel, input: LocalNodeInput): ReduceResult {
  switch (input.type) {
    case 'setDesktopAvailable': {
      return {
        model: {
          ...model,
          desktopAvailable: input.available,
          currentHubUrl: input.currentHubUrl !== undefined
            ? normalizeHubUrl(input.currentHubUrl)
            : model.currentHubUrl,
        },
        effects: [],
      };
    }

    case 'start': {
      const nextSession = model.session + 1;
      const nextHub = input.currentHubUrl !== undefined
        ? normalizeHubUrl(input.currentHubUrl)
        : model.currentHubUrl;
      const nextAccountSeq = model.accountSeq + 1;
      const nextInfoGen = model.infoGen + 1;
      const nextStatusGen = model.statusGen + 1;
      const nextDevicesGen = model.devicesGen + 1;
      const nextDiskGen = model.diskGen + 1;

      const nextModel: LocalNodeModel = {
        ...model,
        active: true,
        session: nextSession,
        currentHubUrl: nextHub,
        signedIn: input.signedIn,
        accountSeq: nextAccountSeq,
        devicesLoaded: false,
        accountDeviceIds: new Set<string>(),
        infoGen: nextInfoGen,
        statusGen: nextStatusGen,
        devicesGen: nextDevicesGen,
        diskGen: nextDiskGen,
      };

      if (!nextModel.desktopAvailable) {
        return { model: nextModel, effects: [] };
      }

      return {
        model: nextModel,
        effects: [{ type: 'fetchInfo', session: nextSession, gen: nextInfoGen }],
      };
    }

    case 'stop': {
      return {
        model: {
          ...model,
          active: false,
          session: model.session + 1,
          infoGen: model.infoGen + 1,
          statusGen: model.statusGen + 1,
          devicesGen: model.devicesGen + 1,
          diskGen: model.diskGen + 1,
          accountSeq: model.accountSeq + 1,
          devicesLoaded: false,
          accountDeviceIds: new Set<string>(),
        },
        effects: [{ type: 'cancelStatusDebounce' }],
      };
    }

    case 'refresh': {
      const nextHub = input.currentHubUrl !== undefined
        ? normalizeHubUrl(input.currentHubUrl)
        : model.currentHubUrl;
      if (!model.desktopAvailable) {
        return {
          model: { ...model, currentHubUrl: nextHub, signedIn: input.signedIn },
          effects: [],
        };
      }

      const authFlipped = input.signedIn !== model.signedIn;
      const nextAccountSeq = authFlipped ? model.accountSeq + 1 : model.accountSeq;
      const nextInfoGen = model.infoGen + 1;

      return {
        model: {
          ...model,
          currentHubUrl: nextHub,
          signedIn: input.signedIn,
          accountSeq: nextAccountSeq,
          devicesLoaded: authFlipped ? false : model.devicesLoaded,
          accountDeviceIds: authFlipped ? new Set<string>() : model.accountDeviceIds,
          infoGen: nextInfoGen,
        },
        effects: [{ type: 'fetchInfo', session: model.session, gen: nextInfoGen }],
      };
    }

    case 'authChanged': {
      const nextAccountSeq = model.accountSeq + 1;
      const nextDevicesGen = model.devicesGen + 1;
      const nextModel: LocalNodeModel = {
        ...model,
        signedIn: input.signedIn,
        accountSeq: nextAccountSeq,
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
          ? [{
              type: 'fetchDevices',
              session: nextModel.session,
              gen: nextDevicesGen,
              accountSeq: nextAccountSeq,
            }]
          : [],
      };
    }

    case 'pollDisk': {
      if (!model.desktopAvailable || !model.active) {
        return { model, effects: [] };
      }
      if (model.infoErrorCode === 'agent_missing' || model.infoErrorCode === 'agent_too_old') {
        return { model, effects: [] };
      }
      const nextDiskGen = model.diskGen + 1;
      return {
        model: { ...model, diskGen: nextDiskGen },
        effects: [{ type: 'fetchDisk', session: model.session, gen: nextDiskGen }],
      };
    }

    case 'debouncedStatusDue': {
      if (!model.desktopAvailable || !model.active) {
        return { model, effects: [] };
      }
      if (!model.info || !model.info.configured || !model.info.signed_in || !model.info.running) {
        return { model, effects: [] };
      }
      const nextStatusGen = model.statusGen + 1;
      return {
        model: { ...model, statusGen: nextStatusGen },
        effects: [{ type: 'fetchStatus', session: model.session, gen: nextStatusGen }],
      };
    }

    case 'infoOk': {
      if (input.session !== model.session || input.gen !== model.infoGen) {
        return { model, effects: [] };
      }

      const prevNodeId = nonEmptyString(model.info?.node_id) ?? nonEmptyString(model.status?.node_id);
      const nextNodeId = nonEmptyString(input.info.node_id);
      const nodeChanged = Boolean(prevNodeId !== null && nextNodeId !== null && prevNodeId !== nextNodeId);

      const nextDiskGen = model.diskGen + 1;
      const effects: LocalNodeEffect[] = [
        { type: 'fetchDisk', session: model.session, gen: nextDiskGen },
      ];

      let nextDevicesGen = model.devicesGen;
      let nextStatusGen = model.statusGen;
      let nextStatus = model.status;
      let nextLivePause = model.livePause;
      let nextStatusErrorCode = model.statusErrorCode;
      let nextStreamDisconnected = model.streamDisconnected;
      let nextTransfers = model.activeTransfers;

      if (input.info.configured && input.info.signed_in) {
        if (model.signedIn) {
          nextDevicesGen = model.devicesGen + 1;
          effects.push({
            type: 'fetchDevices',
            session: model.session,
            gen: nextDevicesGen,
            accountSeq: model.accountSeq,
          });
        }

        if (input.info.running) {
          if (nodeChanged) {
            nextStatus = null;
            nextLivePause = undefined;
            nextTransfers = [];
          }
          nextStatusErrorCode = null;
          nextStreamDisconnected = false;
          nextStatusGen = model.statusGen + 1;
          effects.push({ type: 'fetchStatus', session: model.session, gen: nextStatusGen });
        } else {
          nextStatus = null;
          nextLivePause = undefined;
          nextStatusErrorCode = null;
          nextStreamDisconnected = false;
          nextTransfers = [];
          nextStatusGen = model.statusGen + 1;
          effects.push({ type: 'cancelStatusDebounce' });
        }
      } else {
        nextStatus = null;
        nextLivePause = undefined;
        nextStatusErrorCode = null;
        nextStreamDisconnected = false;
        nextTransfers = [];
        nextStatusGen = model.statusGen + 1;
        effects.push({ type: 'cancelStatusDebounce' });
      }

      return {
        model: {
          ...model,
          info: input.info,
          infoErrorCode: null,
          diskGen: nextDiskGen,
          devicesGen: nextDevicesGen,
          statusGen: nextStatusGen,
          status: nextStatus,
          livePause: nextLivePause,
          statusErrorCode: nextStatusErrorCode,
          streamDisconnected: nextStreamDisconnected,
          activeTransfers: nextTransfers,
        },
        effects,
      };
    }

    case 'infoErr': {
      if (input.session !== model.session || input.gen !== model.infoGen) {
        return { model, effects: [] };
      }

      if (input.code === 'agent_missing' || input.code === 'agent_too_old') {
        return {
          model: {
            ...model,
            infoErrorCode: input.code,
            info: null,
            status: null,
            livePause: undefined,
            statusErrorCode: null,
            streamDisconnected: false,
            activeTransfers: [],
            statusGen: model.statusGen + 1,
          },
          effects: [{ type: 'cancelStatusDebounce' }],
        };
      }

      return {
        model: {
          ...model,
          infoErrorCode: input.code,
        },
        effects: [],
      };
    }

    case 'statusOk': {
      if (input.session !== model.session || input.gen !== model.statusGen) {
        return { model, effects: [] };
      }

      const snapshot = unwrapStatus(input.payload);
      if (!snapshot) return { model, effects: [] };

      const snapNodeId = nonEmptyString(snapshot.node_id);
      const infoNodeId = nonEmptyString(model.info?.node_id);
      const nodeChanged = Boolean(snapNodeId !== null && infoNodeId !== null && snapNodeId !== infoNodeId);

      const nextInfoGen = nodeChanged ? model.infoGen + 1 : model.infoGen;
      const nextInfo = nodeChanged && model.info && snapNodeId !== null
        ? { ...model.info, running: true, node_id: snapNodeId, hub_url: null }
        : model.info;

      const effects: LocalNodeEffect[] = nodeChanged
        ? [{ type: 'fetchInfo', session: model.session, gen: nextInfoGen }]
        : [];

      return {
        model: {
          ...model,
          info: nextInfo,
          infoGen: nextInfoGen,
          status: snapshot,
          livePause: undefined,
          statusErrorCode: null,
          streamDisconnected: false,
          activeTransfers: isStatusIdle(snapshot) ? [] : model.activeTransfers,
        },
        effects,
      };
    }

    case 'statusErr': {
      if (input.session !== model.session || input.gen !== model.statusGen) {
        return { model, effects: [] };
      }

      if (input.code === 'agent_missing' || input.code === 'agent_too_old') {
        return {
          model: {
            ...model,
            infoErrorCode: input.code,
            info: null,
            status: null,
            livePause: undefined,
            statusErrorCode: null,
            streamDisconnected: false,
            activeTransfers: [],
          },
          effects: [{ type: 'cancelStatusDebounce' }],
        };
      }

      if (input.code === 'not_configured') {
        const nextInfoGen = model.infoGen + 1;
        return {
          model: {
            ...model,
            info: model.info ? { ...model.info, signed_in: false, running: false } : null,
            infoGen: nextInfoGen,
            status: null,
            livePause: undefined,
            statusErrorCode: 'not_configured',
            activeTransfers: [],
          },
          effects: [
            { type: 'cancelStatusDebounce' },
            { type: 'fetchInfo', session: model.session, gen: nextInfoGen },
          ],
        };
      }

      if (input.code === 'not_running') {
        const nextInfoGen = model.infoGen + 1;
        return {
          model: {
            ...model,
            info: model.info ? { ...model.info, running: false } : null,
            infoGen: nextInfoGen,
            status: null,
            livePause: undefined,
            statusErrorCode: 'not_running',
            activeTransfers: [],
          },
          effects: [
            { type: 'cancelStatusDebounce' },
            { type: 'fetchInfo', session: model.session, gen: nextInfoGen },
          ],
        };
      }

      // Other real Rust error codes: io_error, timeout, bad_reply, service_error,
      // stopped, internal_error, shutting_down, unsupported.
      return {
        model: {
          ...model,
          status: null,
          livePause: undefined,
          statusErrorCode: input.code,
          activeTransfers: [],
        },
        effects: [{ type: 'cancelStatusDebounce' }],
      };
    }

    case 'devicesOk': {
      if (
        input.session !== model.session
        || input.gen !== model.devicesGen
        || input.accountSeq !== model.accountSeq
        || !model.signedIn
      ) {
        return { model, effects: [] };
      }

      const ids = new Set<string>();
      for (const id of input.deviceIds) {
        if (typeof id === 'string' && id.length > 0) ids.add(id);
      }

      return {
        model: {
          ...model,
          devicesLoaded: true,
          accountDeviceIds: ids,
        },
        effects: [],
      };
    }

    case 'devicesErr': {
      if (
        input.session !== model.session
        || input.gen !== model.devicesGen
        || input.accountSeq !== model.accountSeq
      ) {
        return { model, effects: [] };
      }

      return {
        model: {
          ...model,
          devicesLoaded: false,
          accountDeviceIds: new Set<string>(),
        },
        effects: [],
      };
    }

    case 'diskOk': {
      if (input.session !== model.session || input.gen !== model.diskGen) {
        return { model, effects: [] };
      }
      return {
        model: { ...model, disk: input.disk },
        effects: [],
      };
    }

    case 'diskErr': {
      return { model, effects: [] };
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
            status: null,
            statusGen: nextStatusGen,
            livePause: undefined,
            streamDisconnected: true,
            activeTransfers: [],
          },
          effects: [
            { type: 'cancelStatusDebounce' },
            { type: 'fetchStatus', session: model.session, gen: nextStatusGen },
          ],
        };
      }

      if (msg.type !== 'event' || !msg.event || typeof msg.event !== 'object') {
        return { model, effects: [] };
      }

      const ev = msg.event;
      const kind = ev.event;

      if (kind === 'status') {
        return applySnapshotFromStream(model, unwrapStatus(ev), false);
      }

      switch (kind) {
        case 'paused': {
          const reason = typeof ev.reason === 'string' ? ev.reason : null;
          const rawPause = ev.pause && typeof ev.pause === 'object' ? (ev.pause as DesktopPauseInfo) : null;
          const nextPause = normalizePause({ paused: true, reason, pause: rawPause });
          const nextStatusGen = model.statusGen + 1;
          const nextStatus = model.status
            ? { ...model.status, paused: true, running_cycle: false, reason, pause: nextPause }
            : null;
          return {
            model: {
              ...model,
              status: nextStatus,
              statusGen: nextStatusGen,
              livePause: nextPause,
            },
            effects: [{ type: 'scheduleStatusRefresh', session: model.session }],
          };
        }

        case 'resumed': {
          const nextStatusGen = model.statusGen + 1;
          const nextStatus = model.status
            ? { ...model.status, paused: false, reason: null, pause: null }
            : null;
          return {
            model: {
              ...model,
              status: nextStatus,
              statusGen: nextStatusGen,
              livePause: null,
            },
            effects: [{ type: 'scheduleStatusRefresh', session: model.session }],
          };
        }

        case 'cycle_started': {
          const nextStatus = model.status
            ? { ...model.status, running_cycle: true }
            : null;
          return {
            model: { ...model, status: nextStatus },
            effects: [{ type: 'scheduleStatusRefresh', session: model.session }],
          };
        }

        case 'cycle_finished': {
          let nextStatus = model.status;
          if (nextStatus) {
            let nextLastCycle: AgentStatusLastCycle | null | undefined = nextStatus.last_cycle;
            if (ev.last_cycle && typeof ev.last_cycle === 'object') {
              nextLastCycle = ev.last_cycle as AgentStatusLastCycle;
            } else if ('offline' in ev || 'failed' in ev) {
              nextLastCycle = {
                offline: Boolean(ev.offline),
                failed: Boolean(ev.failed),
              };
            }

            let nextLastError = nextStatus.last_error ?? null;
            const errText = nonEmptyString(ev.error);
            if (errText !== null) {
              nextLastError = errText;
            } else if (!nextLastCycle?.failed) {
              nextLastError = null;
            }

            nextStatus = {
              ...nextStatus,
              running_cycle: false,
              pending_download_files: 0,
              pending_upload_files: 0,
              last_cycle: nextLastCycle,
              last_error: nextLastError,
            };
          }
          return {
            model: {
              ...model,
              status: nextStatus,
              activeTransfers: [],
            },
            effects: [{ type: 'scheduleStatusRefresh', session: model.session }],
          };
        }

        case 'error': {
          let nextStatus = model.status;
          if (nextStatus) {
            const errMsg = nonEmptyString(ev.message) ?? nonEmptyString(ev.error);
            nextStatus = {
              ...nextStatus,
              running_cycle: false,
              pending_download_files: 0,
              pending_upload_files: 0,
              ...(errMsg !== null ? { last_error: errMsg } : {}),
            };
          }
          return {
            model: { ...model, status: nextStatus },
            effects: [{ type: 'scheduleStatusRefresh', session: model.session }],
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
            effects: [{ type: 'scheduleStatusRefresh', session: model.session }],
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
            effects: [{ type: 'scheduleStatusRefresh', session: model.session }],
          };
        }

        default: {
          return {
            model,
            effects: [{ type: 'scheduleStatusRefresh', session: model.session }],
          };
        }
      }
    }
  }
}
