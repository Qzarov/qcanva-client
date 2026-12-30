import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import { createEncoder, writeVarString, writeVarUint, toUint8Array } from 'lib0/encoding';
import type { TextDocumentAwareness } from '../composables/useTextDocumentSocket';

// The original TipTap provider is purely local. Keep it for file mode and
// clients without the cursors flag: no remote state, listeners or heartbeats.
export function createLocalAwarenessProvider(doc: Y.Doc) {
  const states = new Map<number, Record<string, unknown>>();
  let local: Record<string, unknown> = {};
  function setLocalState(state: Record<string, unknown>) {
    local = state || {};
    states.set(doc.clientID, local);
  }
  return {
    awareness: {
      clientID: doc.clientID, states,
      getStates: () => states,
      getLocalState: () => local,
      setLocalState,
      setLocalStateField: (field: string, value: unknown) => setLocalState({ ...local, [field]: value }),
      on: () => undefined,
      off: () => undefined,
    },
  };
}

interface PresenceOptions {
  send: (state: unknown) => void;
  canPublish: () => boolean;
  author: (userId: string, number: number) => string;
}

const colors = ['#a33d29', '#327450', '#6553c1', '#2367a9', '#a13776', '#86601d'];
const maxPeers = 512;
const integer = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function id(value: unknown) {
  return record(value) && integer(value.client) && value.client <= 0xffffffff && integer(value.clock);
}

// Accept only the relative form emitted by y-prosemirror. In particular an
// arbitrary tname would make Yjs create a new root type just by resolving it.
function position(value: unknown) {
  if (!record(value) || (value.assoc != null && value.assoc !== 0 && value.assoc !== -1)) return;
  if (value.item != null && !id(value.item)) return;
  if (value.tname == null ? !id(value.type) : value.tname !== 'default' || value.type != null) return;
  return Y.createRelativePositionFromJSON(value);
}

function cursor(value: unknown) {
  if (value === null) return null;
  if (!record(value)) return;
  const anchor = position(value.anchor);
  const head = position(value.head);
  return anchor && head ? { anchor, head } : undefined;
}

interface Peer {
  id: number;
  userId: string;
  generation: string;
  clientId: number;
  seq: number;
}

/**
 * One socket can update exactly one awareness state. The relay supplies
 * socketId and userId, while the inner state is entirely client-controlled.
 * Do not apply binary updates supplied by peers: they can contain any number
 * of other clients, including this editor. Encode a single checked record.
 */
function apply(awareness: Awareness, peer: Peer, state: object | null) {
  const out = createEncoder();
  writeVarUint(out, 1);
  writeVarUint(out, peer.id);
  writeVarUint(out, peer.seq);
  writeVarString(out, JSON.stringify(state));
  applyAwarenessUpdate(awareness, toUint8Array(out), 'socket');
}

export function createDocumentPresence(doc: Y.Doc, options: PresenceOptions) {
  const awareness = new Awareness(doc);
  const peers = new Map<string, Peer>();
  const generation = doc.guid;
  let room = '';
  let seq = 0;
  let nextId = 0x100000000; // disjoint from Y.Doc's uint32 client IDs
  let published = false;

  function publish(request = false) {
    if (!room) return;
    const current = options.canPublish() ? cursor(awareness.getLocalState()?.cursor) ?? null : null;
    if (!current && !published && !request) return;
    published = !!current;
    options.send({
      v: 1, documentId: room, clientId: awareness.clientID, generation, seq: ++seq,
      cursor: current, request,
    });
  }

  // Awareness maintains the heartbeat and its own 30-second expiry. Ignore
  // incoming updates and expiry events here, otherwise they would echo back.
  awareness.on('update', (_change: unknown, origin: unknown) => {
    if (origin === 'local') publish();
  });

  function forget(socket: string, peer: Peer) {
    removeAwarenessStates(awareness, [peer.id], 'socket');
    awareness.meta.delete(peer.id);
    peers.delete(socket);
  }

  function receive(message: TextDocumentAwareness) {
    if (!room || !message) return;
    const { socketId, userId, state } = message;
    if (typeof socketId !== 'string' || !socketId || typeof userId !== 'string' || !userId) return;
    let peer = peers.get(socketId);
    if (peer && peer.userId !== userId) return;
    if (state === null) {
      if (peer) forget(socketId, peer);
      return;
    }
    if (!record(state) || state.v !== 1 || state.documentId !== room ||
      !integer(state.clientId) || state.clientId > 0xffffffff || !integer(state.seq) || !state.seq ||
      typeof state.generation !== 'string' || !state.generation || state.generation.length > 80) return;
    const range = cursor(state.cursor);
    if (range === undefined) return;
    if (peer && (peer.generation !== state.generation || peer.clientId !== state.clientId || state.seq <= peer.seq))
      return;
    if (!peer) {
      if (peers.size >= maxPeers) {
        // Retain sequence numbers for blurred peers while there is room.
        const inactive = Array.from(peers).find(([, p]) => !awareness.states.has(p.id));
        if (!inactive) return;
        forget(...inactive);
      }
      peer = { id: nextId++, userId, generation: state.generation, clientId: state.clientId, seq: 0 };
      peers.set(socketId, peer);
    }
    peer.seq = state.seq;
    const number = peer.id - 0xffffffff;
    const name = options.author(userId, number);
    apply(awareness, peer, range ? {
      user: { name, color: colors[(number - 1) % colors.length] }, cursor: range,
    } : null);
    if (state.request === true) publish();
  }

  function stop() {
    room = '';
    published = false;
    for (const [socket, peer] of peers) forget(socket, peer);
  }

  function join(documentId: string) {
    stop();
    room = documentId;
    publish(true);
  }

  function leave() {
    if (room && published) {
      options.send({ v: 1, documentId: room, clientId: awareness.clientID, generation, seq: ++seq, cursor: null });
    }
    stop();
  }

  return { awareness, join, stop, leave, receive, refresh: () => publish() };
}
