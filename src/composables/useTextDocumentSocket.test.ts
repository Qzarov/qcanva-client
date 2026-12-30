// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { useTextDocumentSocket } from './useTextDocumentSocket';

const sockets: any[] = [];

vi.mock('socket.io-client', () => ({
  io: vi.fn((url: string, options: unknown) => {
    const handlers = new Map<string, Function>();
    const socket = {
      url,
      options,
      emit: vi.fn(),
      get volatile() { return this; },
      on: vi.fn((event: string, cb: Function) => {
        handlers.set(event, cb);
      }),
      disconnect: vi.fn(),
      trigger(event: string, payload?: unknown) {
        handlers.get(event)?.(payload);
      },
    };
    sockets.push(socket);
    return socket;
  }),
}));

describe('useTextDocumentSocket', () => {
  afterEach(() => {
    sockets.length = 0;
    vi.restoreAllMocks();
    vi.clearAllTimers();
    localStorage.clear();
  });

  it('joins the text document websocket namespace and tracks room state', () => {
    const textSocket = useTextDocumentSocket('doc-1');

    textSocket.connect();
    sockets[0].trigger('connect');
    sockets[0].trigger('text-doc-room-state', { revision: 4, yjsState: 'state-1' });

    expect(sockets[0].url).toBe('http://localhost:3001/text-docs-ws');
    expect(sockets[0].emit).toHaveBeenCalledWith('join-text-document', { documentId: 'doc-1' });
    expect(textSocket.connected.value).toBe(true);
    expect(textSocket.currentRevision.value).toBe(4);
    expect(textSocket.yjsState.value).toBe('state-1');
  });

  it('sends updates, stores pending entry, and clears it on ack', () => {
    const textSocket = useTextDocumentSocket('doc-1');
    const ack = vi.fn();
    textSocket.onAck(ack);
    textSocket.connect();
    sockets[0].trigger('connect');
    sockets[0].trigger('text-doc-room-state', { revision: 4, yjsState: 'state-1' });

    const clientUpdateId = textSocket.sendUpdate('update-1');

    expect(sockets[0].emit).toHaveBeenCalledWith('text-doc-update', {
      clientUpdateId,
      update: 'update-1',
    });
    expect(textSocket.pendingUpdatesCount.value).toBe(1);

    sockets[0].trigger('text-doc-update-ack', { clientUpdateId, revision: 5 });

    expect(textSocket.currentRevision.value).toBe(5);
    expect(textSocket.pendingUpdatesCount.value).toBe(0);
    expect(ack).toHaveBeenCalledWith({ clientUpdateId, revision: 5 });
  });

  it('passes rejected pending update metadata to the reject callback', () => {
    const textSocket = useTextDocumentSocket('doc-1');
    const reject = vi.fn();
    textSocket.onReject(reject);
    textSocket.connect();
    sockets[0].trigger('connect');
    sockets[0].trigger('text-doc-room-state', { revision: 4 });

    const clientUpdateId = textSocket.sendUpdate('update-1');
    sockets[0].trigger('text-doc-update-reject', {
      clientUpdateId,
      reason: 'forbidden',
    });

    expect(textSocket.pendingUpdatesCount.value).toBe(0);
    expect(reject).toHaveBeenCalledWith({
      clientUpdateId,
      reason: 'forbidden',
      pending: expect.objectContaining({ update: 'update-1' }),
    });
  });

  it('emits remote update and awareness callbacks', () => {
    const textSocket = useTextDocumentSocket('doc-1');
    const remoteUpdate = vi.fn();
    const awareness = vi.fn();
    textSocket.onRemoteUpdate(remoteUpdate);
    textSocket.onAwareness(awareness);
    textSocket.connect();

    sockets[0].trigger('connect');
    sockets[0].trigger('text-doc-room-state', { documentId: 'doc-1', revision: 5 });
    sockets[0].trigger('text-doc-update', { update: 'remote-update', revision: 6, userId: 'user-2' });
    sockets[0].trigger('awareness-update', { socketId: 'socket-2', userId: 'user-2', state: { cursor: 1 } });

    expect(textSocket.currentRevision.value).toBe(6);
    expect(remoteUpdate).toHaveBeenCalledWith('remote-update', 6, 'user-2');
    expect(awareness).toHaveBeenCalledWith({ socketId: 'socket-2', userId: 'user-2', state: { cursor: 1 } });
  });

  it('limits presence to the current joined room, clears it on disconnect and stops on revocation', () => {
    const client = useTextDocumentSocket('doc-1');
    const receive = vi.fn(), revoked = vi.fn(), reset = vi.fn();
    client.onAwareness(receive);
    client.onAccessRevoked(revoked);
    client.onPresenceReset(reset);
    client.connect();
    const socket = sockets[0];
    const event = { socketId: 'other', userId: 'u', state: {} };
    socket.trigger('connect');
    client.sendAwareness({});
    socket.trigger('awareness-update', event);
    expect(socket.emit).not.toHaveBeenCalledWith('awareness-update', expect.anything());
    expect(receive).not.toHaveBeenCalled();
    socket.trigger('text-doc-room-state', { documentId: 'doc-1', revision: 0 });
    client.sendAwareness({ v: 1 });
    expect(socket.emit).toHaveBeenCalledWith('awareness-update', { state: { v: 1 } });
    socket.trigger('awareness-update', { ...event, documentId: 'other' });
    expect(receive).not.toHaveBeenCalled();
    socket.trigger('disconnect');
    expect(reset).toHaveBeenCalled();
    socket.trigger('connect');
    socket.trigger('text-doc-room-state', { documentId: 'doc-1', revision: 0 });
    socket.trigger('text-doc-access-revoked', { documentId: 'other' });
    expect(revoked).not.toHaveBeenCalled();
    socket.trigger('text-doc-access-revoked', { documentId: 'doc-1' });
    expect(revoked).toHaveBeenCalledWith(false);
    socket.emit.mockClear();
    client.sendAwareness({});
    client.sendUpdate('late');
    socket.trigger('awareness-update', event);
    expect(receive).not.toHaveBeenCalled();
    expect(socket.emit).not.toHaveBeenCalled();
  });

  it('does not send to the old room when the document changes or reopen it on a late probe', async () => {
    const id = { value: 'doc-1' };
    const client = useTextDocumentSocket(id);
    client.connect();
    const socket = sockets[0];
    socket.trigger('connect');
    socket.trigger('text-doc-room-state', { documentId: id.value, revision: 1 });
    socket.connected = true;
    socket.connect = vi.fn();
    socket.timeout = () => ({ emitWithAck: () => Promise.reject(new Error('late timeout')) });
    const wait = client.probe();
    socket.emit.mockClear();
    id.value = 'doc-2';
    client.sendAwareness({});
    client.sendUpdate('late');
    client.resync();
    await wait;
    expect(socket.emit).not.toHaveBeenCalled();
    expect(socket.connect).not.toHaveBeenCalled();
  });

  it('never replays an old update against a different document after timeout', () => {
    vi.useFakeTimers();
    try {
      const id = { value: 'doc-1' };
      const client = useTextDocumentSocket(id);
      const reject = vi.fn();
      client.onReject(reject);
      client.connect();
      sockets[0].trigger('connect');
      sockets[0].trigger('text-doc-room-state', { documentId: id.value, revision: 1 });
      client.sendUpdate('old');
      id.value = 'doc-2';
      vi.advanceTimersByTime(60_000);
      expect(reject).not.toHaveBeenCalled();
      expect(client.pendingUpdatesCount.value).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not emit updates before the room is joined, and counts them as pending', () => {
    const textSocket = useTextDocumentSocket('doc-1');
    textSocket.connect();
    sockets[0].trigger('connect');

    textSocket.sendUpdate('early-update');

    expect(sockets[0].emit).not.toHaveBeenCalledWith('text-doc-update', expect.anything());
    expect(textSocket.pendingUpdatesCount.value).toBe(1);
  });

  it('hands every room-state to the callback and clears superseded pending updates', () => {
    const textSocket = useTextDocumentSocket('doc-1');
    const roomState = vi.fn();
    textSocket.onRoomState(roomState);
    textSocket.connect();
    sockets[0].trigger('connect');
    sockets[0].trigger('text-doc-room-state', { revision: 4, yjsState: 'state-1' });

    textSocket.sendUpdate('in-flight');
    sockets[0].trigger('disconnect');
    expect(textSocket.pendingUpdatesCount.value).toBe(1);

    textSocket.sendUpdate('offline-edit');
    sockets[0].trigger('connect');
    sockets[0].trigger('text-doc-room-state', { revision: 9, yjsState: 'state-2' });

    expect(sockets[0].emit).not.toHaveBeenCalledWith('text-doc-update', expect.objectContaining({ update: 'offline-edit' }));
    expect(textSocket.pendingUpdatesCount.value).toBe(0);
    expect(textSocket.currentRevision.value).toBe(9);
    expect(roomState).toHaveBeenLastCalledWith({ revision: 9, yjsState: 'state-2' });
    expect(roomState).toHaveBeenCalledTimes(2);
  });

  it('does not fire the REST-fallback timeout for updates lost to a disconnect', () => {
    vi.useFakeTimers();
    try {
      const textSocket = useTextDocumentSocket('doc-1');
      const reject = vi.fn();
      textSocket.onReject(reject);
      textSocket.connect();
      sockets[0].trigger('connect');
      sockets[0].trigger('text-doc-room-state', { revision: 1 });

      textSocket.sendUpdate('in-flight');
      sockets[0].trigger('disconnect');
      vi.advanceTimersByTime(60_000);

      expect(reject).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('applies a remote update older than an ack instead of dropping it', () => {
    const textSocket = useTextDocumentSocket('doc-1');
    const remoteUpdate = vi.fn();
    textSocket.onRemoteUpdate(remoteUpdate);
    textSocket.connect();
    sockets[0].trigger('connect');
    sockets[0].trigger('text-doc-room-state', { revision: 4 });

    const clientUpdateId = textSocket.sendUpdate('mine');
    sockets[0].trigger('text-doc-update-ack', { clientUpdateId, revision: 6 });
    sockets[0].trigger('text-doc-update', { update: 'theirs', revision: 5, userId: 'user-2' });

    expect(remoteUpdate).toHaveBeenCalledWith('theirs', 6, 'user-2');
    expect(textSocket.currentRevision.value).toBe(6);
  });

  it('re-joins to resync when a remote update skips a revision', () => {
    const textSocket = useTextDocumentSocket('doc-1');
    textSocket.connect();
    sockets[0].trigger('connect');
    sockets[0].trigger('text-doc-room-state', { revision: 4 });
    sockets[0].emit.mockClear();

    sockets[0].trigger('text-doc-update', { update: 'u6', revision: 6, userId: 'user-2' });

    expect(sockets[0].emit).toHaveBeenCalledWith('join-text-document', { documentId: 'doc-1' });
  });

  it('never moves the revision backwards on a room-state, so one gap resyncs once', () => {
    const textSocket = useTextDocumentSocket('doc-1');
    textSocket.connect();
    sockets[0].trigger('connect');
    sockets[0].trigger('text-doc-room-state', { revision: 4 });
    sockets[0].emit.mockClear();

    sockets[0].trigger('text-doc-update', { update: 'u6', revision: 6 });
    sockets[0].trigger('text-doc-update', { update: 'u7', revision: 7 });
    sockets[0].trigger('text-doc-room-state', { revision: 5 });
    sockets[0].trigger('text-doc-update', { update: 'u8', revision: 8 });

    const joins = sockets[0].emit.mock.calls.filter(([event]: [string]) => event === 'join-text-document');
    expect(joins).toHaveLength(1);
    expect(textSocket.currentRevision.value).toBe(8);
  });

  it('stops sending and re-joining once halted', () => {
    const textSocket = useTextDocumentSocket('doc-1');
    textSocket.connect();
    sockets[0].trigger('connect');
    sockets[0].trigger('text-doc-room-state', { revision: 4 });
    sockets[0].emit.mockClear();

    textSocket.halt();
    textSocket.sendUpdate('after-halt');
    sockets[0].trigger('text-doc-update', { update: 'u9', revision: 9 });

    expect(sockets[0].emit).not.toHaveBeenCalled();
    expect(textSocket.pendingUpdatesCount.value).toBe(0);
  });

  it('never replays offline edits over REST when the hub rejects a join', () => {
    const textSocket = useTextDocumentSocket('doc-1');
    const reject = vi.fn();
    textSocket.onReject(reject);
    textSocket.connect();
    sockets[0].trigger('connect');

    const revoked = vi.fn();
    textSocket.onAccessRevoked(revoked);
    textSocket.sendUpdate('held');
    sockets[0].trigger('error', { message: 'No access to this text document' });

    expect(reject).not.toHaveBeenCalled();
    expect(revoked).toHaveBeenCalledWith(true);
    expect(textSocket.pendingUpdatesCount.value).toBe(0);
  });

  it('guards duplicate connect() calls and resolves token dynamically via auth callback', () => {
    const textSocket = useTextDocumentSocket('doc-1');
    textSocket.connect();
    textSocket.connect();
    expect(sockets).toHaveLength(1);

    const authFn = sockets[0].options.auth as (cb: (data: Record<string, string>) => void) => void;
    const cb = vi.fn();
    localStorage.setItem('token', 'tok-1');
    authFn(cb);
    expect(cb).toHaveBeenLastCalledWith({ token: 'tok-1' });

    localStorage.removeItem('token');
    authFn(cb);
    expect(cb).toHaveBeenLastCalledWith({});
  });
});
