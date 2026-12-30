import { PROBE_TIMEOUT_MS, type LivenessResult } from './useCharacterSheetSocket';
import { ref, shallowRef, onUnmounted } from 'vue';
import { io, type Socket } from 'socket.io-client';
import { getAccessToken } from '../api/client';
import { resolveWsOrigin } from '../api/hubOverride';

const WS_URL = resolveWsOrigin();
const PENDING_UPDATE_TIMEOUT_MS = 10000;

export interface PendingTextDocumentUpdate {
  update: string;
}

export interface TextDocumentReject {
  clientUpdateId?: string;
  reason: 'forbidden' | 'invalid_update' | 'target_missing' | 'timeout';
  pending?: PendingTextDocumentUpdate;
}

export interface TextDocumentRoomState {
  documentId?: string;
  revision: number;
  yjsState?: string;
}

export interface TextDocumentAwareness {
  documentId?: string;
  socketId: string;
  userId: string;
  state: unknown;
}

export function useTextDocumentSocket(documentIdInput: string | { value: string }) {
  const resolveDocumentId = () =>
    typeof documentIdInput === 'string' ? documentIdInput : documentIdInput.value;

  const socket = shallowRef<Socket | null>(null);
  const connected = ref(false);
  const currentRevision = ref(0);
  const yjsState = ref<string | null>(null);
  // `timeout` is null for an update that was never emitted because the room
  // was not joined yet: it only keeps the saving indicator honest until the
  // next room-state, whose resync diff carries the change instead.
  const pendingUpdates = ref<Map<string, PendingTextDocumentUpdate & { timeout: ReturnType<typeof setTimeout> | null }>>(new Map());
  const pendingUpdatesCount = ref(0);

  let onRemoteUpdateCb: ((update: string, revision: number, userId?: string) => void) | null = null;
  let onRejectCb: ((reject: TextDocumentReject) => void) | null = null;
  let onAckCb: ((ack: { clientUpdateId: string; revision: number }) => void) | null = null;
  let onAwarenessCb: ((awareness: TextDocumentAwareness) => void) | null = null;
  let resetPresence: (() => void) | undefined;
  let accessRevoked: ((hasUnsent: boolean) => void) | undefined;
  let onRoomStateCb: ((state: TextDocumentRoomState) => void) | null = null;
  // True only between a `text-doc-room-state` and the next disconnect. The
  // server drops a `text-doc-update` that arrives before its join handler has
  // finished, and socket.io flushes updates buffered while offline BEFORE the
  // `connect` handler re-joins - so nothing may be emitted until joined.
  let joined = false;
  // Set once the server state can no longer be merged into this client's
  // ydoc (see mergeServerState): from then on nothing is sent or re-joined.
  let halted = false;
  let boundId = resolveDocumentId();
  const sameRoom = () => !halted && boundId === resolveDocumentId();

  const genClientUpdateId = () =>
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  function updatePendingUpdatesCount() {
    pendingUpdatesCount.value = pendingUpdates.value.size;
  }

  function removePendingUpdate(clientUpdateId: string) {
    const pending = pendingUpdates.value.get(clientUpdateId);
    if (pending?.timeout) clearTimeout(pending.timeout);
    pendingUpdates.value.delete(clientUpdateId);
    updatePendingUpdatesCount();
    return pending ? { update: pending.update } : undefined;
  }

  function clearPendingUpdates() {
    for (const pending of pendingUpdates.value.values()) {
      if (pending.timeout) clearTimeout(pending.timeout);
    }
    pendingUpdates.value.clear();
    updatePendingUpdatesCount();
  }

  function connect() {
    if (halted || socket.value) return;
    const s = io(`${WS_URL}/text-docs-ws`, {
      auth: (cb) => {
        const t = getAccessToken();
        cb(t ? { token: t } : {});
      },
      transports: ['websocket', 'polling'],
    });

    const documentId = resolveDocumentId();
    boundId = documentId;
    const current = () => socket.value === s && !halted && resolveDocumentId() === documentId;
    s.on('connect', () => {
      if (!current()) return;
      connected.value = true;
      joined = false;
      s.emit('join-text-document', { documentId: resolveDocumentId() });
    });

    s.on('disconnect', () => {
      if (socket.value !== s) return;
      resetPresence?.();
      connected.value = false;
      joined = false;
      // In-flight updates may never have reached the server and will not be
      // acked on this connection. Keep them counted (so the UI still shows
      // "saving") but stop their timeouts: the room-state after reconnect
      // re-sends everything the server is missing as one diff.
      for (const pending of pendingUpdates.value.values()) {
        if (pending.timeout) clearTimeout(pending.timeout);
        pending.timeout = null;
      }
    });

    s.on('text-doc-room-state', (data: TextDocumentRoomState) => {
      if (!current() || !connected.value || (data.documentId != null && data.documentId !== documentId)) return;
      joined = true;
      // The server reads the revision before building the state it sends,
      // and on a re-join broadcasts newer than it may already have arrived:
      // never move backwards, or the next broadcast looks like a gap.
      currentRevision.value = Math.max(currentRevision.value, data.revision ?? 0);
      yjsState.value = data.yjsState ?? yjsState.value;
      // Everything pending is superseded by the diff the room-state callback
      // computes against the server's state.
      clearPendingUpdates();
      onRoomStateCb?.(data);
    });

    s.on('text-doc-update', (data: { update: string; revision: number; userId?: string }) => {
      if (!current()) return;
      // Never drop by revision: Yjs ignores updates it already has, while a
      // dropped update it lacks stalls every later edit from the same author.
      const gap = typeof data.revision === 'number' && data.revision > currentRevision.value + 1;
      if (typeof data.revision === 'number') {
        currentRevision.value = Math.max(currentRevision.value, data.revision);
      }
      onRemoteUpdateCb?.(data.update, currentRevision.value, data.userId);
      if (gap) resync();
    });

    s.on('text-doc-update-ack', (data: { clientUpdateId: string; revision: number }) => {
      if (!current()) return;
      removePendingUpdate(data.clientUpdateId);
      if (typeof data.revision === 'number') {
        currentRevision.value = Math.max(currentRevision.value, data.revision);
      }
      onAckCb?.(data);
    });

    s.on('text-doc-update-reject', (data: TextDocumentReject) => {
      if (!current()) return;
      const pending = data.clientUpdateId ? removePendingUpdate(data.clientUpdateId) : undefined;
      onRejectCb?.({ ...data, pending });
    });

    function revoke() {
      if (!current()) return;
      const hasUnsent = pendingUpdates.value.size > 0;
      halt();
      disconnect();
      accessRevoked?.(hasUnsent);
    }

    // The hub rejects a failed join with an error. It is not a delivery
    // timeout: in particular never replay pending edits over REST on denial.
    s.on('error', () => {
      if (!joined) revoke();
    });
    s.on('text-doc-access-revoked', (data: { documentId?: string }) => {
      if (data?.documentId === documentId) revoke();
    });

    s.on('awareness-update', (data: TextDocumentAwareness) => {
      if (!current() || !joined || !connected.value || !data || data.socketId === s.id) return;
      if (data.documentId != null && data.documentId !== documentId) return;
      onAwarenessCb?.(data);
    });

    socket.value = s;
  }

  function sendUpdate(update: string, options: { clientUpdateId?: string } = {}) {
    const clientUpdateId = options.clientUpdateId || genClientUpdateId();
    if (!sameRoom()) return clientUpdateId;
    if (!joined) {
      pendingUpdates.value.set(clientUpdateId, { update, timeout: null });
      updatePendingUpdatesCount();
      return clientUpdateId;
    }
    const timeout = setTimeout(() => {
      const pending = removePendingUpdate(clientUpdateId);
      if (!sameRoom()) return;
      onRejectCb?.({ clientUpdateId, reason: 'timeout', pending });
    }, PENDING_UPDATE_TIMEOUT_MS);
    pendingUpdates.value.set(clientUpdateId, { update, timeout });
    updatePendingUpdatesCount();
    socket.value?.emit('text-doc-update', { update, clientUpdateId });
    return clientUpdateId;
  }

  /**
   * Asks the server for a fresh room-state (re-joining is idempotent). Used
   * when the client notices it missed an update; the room-state callback then
   * merges the server state and re-sends whatever the server lacks.
   */
  function resync() {
    if (!sameRoom() || !socket.value || !connected.value || !joined) return;
    joined = false;
    resetPresence?.();
    socket.value.emit('join-text-document', { documentId: resolveDocumentId() });
  }

  /** Liveness check: see useCharacterSheetSocket's probe. Pending updates survive a forced reconnect. */
  async function probe(): Promise<LivenessResult> {
    const s = socket.value;
    if (!sameRoom() || !s) return 'idle'; // not connected yet: a fresh connection needs no check
    if (!s.connected) { s.connect(); return 'reconnecting'; }
    try {
      const answer = await s.timeout(PROBE_TIMEOUT_MS).emitWithAck('text-doc-ping', { documentId: resolveDocumentId() }) as { joined?: boolean; revision?: number | null };
      if (s !== socket.value || !sameRoom()) return 'idle';
      if (!answer?.joined) {
        joined = false;
        resetPresence?.();
        s.emit('join-text-document', { documentId: boundId });
        return 'rejoined';
      }
      if (typeof answer.revision === 'number' && answer.revision > currentRevision.value) { resync(); return 'stale'; }
      return 'ok';
    } catch {
      if (s !== socket.value || !sameRoom()) return 'idle';
      s.disconnect();
      s.connect();
      return 'reconnecting';
    }
  }

  function sendAwareness(state: unknown) {
    // An offline cursor has no delivery guarantee and must not be queued.
    if (!sameRoom() || !connected.value || !joined) return;
    socket.value?.volatile.emit('awareness-update', { state });
  }

  function onPresenceReset(cb: () => void) { resetPresence = cb; }
  function onAccessRevoked(cb: (hasUnsent: boolean) => void) { accessRevoked = cb; }

  function onRemoteUpdate(cb: (update: string, revision: number, userId?: string) => void) {
    onRemoteUpdateCb = cb;
  }

  function onReject(cb: (reject: TextDocumentReject) => void) {
    onRejectCb = cb;
  }

  function onAck(cb: (ack: { clientUpdateId: string; revision: number }) => void) {
    onAckCb = cb;
  }

  function onAwareness(cb: (awareness: TextDocumentAwareness) => void) {
    onAwarenessCb = cb;
  }

  /** Stops sending and re-joining for good; the page has to be reloaded. */
  function halt() {
    halted = true;
    resetPresence?.();
    clearPendingUpdates();
  }

  function onRoomState(cb: (state: TextDocumentRoomState) => void) {
    onRoomStateCb = cb;
  }

  function setRevision(revision: number) {
    currentRevision.value = revision;
  }

  function disconnect() {
    resetPresence?.();
    if (socket.value) {
      socket.value.emit('leave-text-document');
      socket.value.disconnect();
      socket.value = null;
    }
    connected.value = false;
    joined = false;
    clearPendingUpdates();
  }

  onUnmounted(disconnect);

  return {
    connected,
    currentRevision,
    yjsState,
    pendingUpdatesCount,
    connect,
    disconnect,
    sendUpdate,
    sendAwareness,
    resync,
    probe,
    halt,
    onRemoteUpdate,
    onRoomState,
    onReject,
    onAck,
    onAwareness,
    onPresenceReset,
    onAccessRevoked,
    clearPendingUpdates,
    setRevision,
  };
}
