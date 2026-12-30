// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
import { TextSelection } from '@tiptap/pm/state';
import Collaboration from './collaboration';
import { createDocumentPresence } from './presence';

const dispose: (() => void)[] = [];
function peer(label = 'Автор') {
  const doc = new Y.Doc();
  const send = vi.fn();
  const presence = createDocumentPresence(doc, {
    send, canPublish: () => true, author: () => label,
  });
  dispose.push(() => { presence.stop(); doc.destroy(); });
  return { doc, send, presence };
}
const relay = (state: unknown, socketId = 'socket-1') => ({
  socketId, userId: 'real-user', state: JSON.parse(JSON.stringify(state)),
});
const cursor = () => {
  const pos = Y.createRelativePositionFromTypeIndex(new Y.Doc().getXmlFragment('default'), 0);
  return { anchor: pos, head: pos };
};
afterEach(() => {
  while (dispose.length) dispose.pop()!();
  vi.useRealTimers();
});

describe('Q Space relative document presence', () => {
  it('exchanges only relative positions, requests a current selection on join and clears it on blur', () => {
    const a = peer();
    const b = peer();
    a.presence.awareness.setLocalState({ user: { name: 'private@example.org' }, cursor: cursor() });
    expect(a.send).not.toHaveBeenCalled();
    a.presence.join('doc');
    b.presence.join('doc');
    a.presence.receive(relay(b.send.mock.calls[0]![0]));
    expect(a.send).toHaveBeenCalledTimes(2);
    const state = a.send.mock.lastCall![0];
    expect(JSON.stringify(state)).not.toContain('private');
    expect(state.cursor.anchor.tname).toBe('default');
    b.presence.receive(relay(state));
    expect(b.presence.awareness.states.size).toBe(2);
    expect(b.send).toHaveBeenCalledTimes(1);
    a.presence.awareness.setLocalStateField('cursor', null);
    b.presence.receive(relay(a.send.mock.lastCall![0]));
    expect(b.presence.awareness.states.size).toBe(1);
    b.presence.receive(relay(state));
    expect(b.presence.awareness.states.size).toBe(1);
  });

  it('keeps different sockets distinct even with a copied clientId, ignores stale generations, absolute and foreign state', () => {
    const a = peer();
    const b = peer();
    a.presence.join('doc');
    b.presence.join('doc');
    a.presence.awareness.setLocalStateField('cursor', cursor());
    const message = { ...a.send.mock.lastCall![0], clientId: b.doc.clientID, user: { name: 'impersonated', color: 'bad' } };
    const receive = (state: unknown) => b.presence.receive(relay(state));
    receive({ ...message, cursor: { anchor: 1, head: 3 } });
    receive({ ...message, cursor: { anchor: {}, head: {} } });
    receive({ ...message, documentId: 'other' });
    receive({ anchor: 1, head: 7 });
    expect(b.presence.awareness.states.size).toBe(1);
    receive(message);
    b.presence.receive(relay(message, 'socket-2'));
    expect(b.presence.awareness.states.size).toBe(3);
    expect(b.presence.awareness.getLocalState()).toEqual({});
    expect(JSON.stringify([...b.presence.awareness.states.values()])).not.toContain('impersonated');
    receive({ ...message, generation: 'other', seq: message.seq + 1, cursor: null });
    expect(b.presence.awareness.states.size).toBe(3);
    receive(null);
    expect(b.presence.awareness.states.size).toBe(2);
    b.presence.stop();
    receive(message);
    expect(b.presence.awareness.states.size).toBe(1);
  });

  it('expires inactive remote cursors without any new editor transactions', () => {
    vi.useFakeTimers();
    const a = peer();
    const b = peer();
    a.presence.join('doc');
    b.presence.join('doc');
    a.presence.awareness.setLocalStateField('cursor', cursor());
    b.presence.receive(relay(a.send.mock.lastCall![0]));
    expect(b.presence.awareness.states.size).toBe(2);
    // lib0 captures Date.now at import. Age the presence records and run
    // its expiry interval, without changing the global clock for other tests.
    for (const client of [a, b]) {
      client.presence.awareness.meta.forEach(m => { m.lastUpdated -= 34_000; });
    }
    vi.advanceTimersByTime(3100);
    expect(a.send.mock.calls.length).toBeGreaterThan(2);
    expect(b.presence.awareness.states.size).toBe(1);
  });

  it('paints a selection on the shared fragment, follows an insertion, and never writes the marker into Yjs', async () => {
    const a = peer();
    const b = peer('Аня');
    function mount(client: ReturnType<typeof peer>) {
      const element = document.body.appendChild(document.createElement('div'));
      const editor = new Editor({ element, extensions: [
        StarterKit.configure({ history: false }), Collaboration.configure({ document: client.doc }),
        CollaborationCursor.configure({ provider: client.presence, user: { name: 'local' } }),
      ] });
      dispose.push(() => { editor.destroy(); element.remove(); });
      return editor;
    }
    const writer = mount(a);
    writer.commands.insertContent('Дорога домой');
    const reader = mount(b);
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));
    a.presence.join('doc');
    b.presence.join('doc');
    const unchanged = Y.encodeStateAsUpdate(b.doc);
    writer.view.focus();
    writer.view.dispatch(writer.state.tr.setSelection(TextSelection.create(writer.state.doc, 13, 8)));
    expect(a.send.mock.lastCall![0].cursor.head.item).toBeTruthy();
    b.presence.receive(relay(a.send.mock.lastCall![0]));
    const selection = () => reader.view.dom.querySelector('.ProseMirror-yjs-selection')?.textContent;
    await vi.waitFor(() => expect(selection()).toBe('домой'));
    expect(reader.view.dom.querySelector('.collaboration-cursor__label')?.textContent).toBe('Аня');
    expect(Y.encodeStateAsUpdate(b.doc)).toEqual(unchanged);
    writer.commands.insertContentAt(1, 'Наша ');
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));
    expect(selection()).toBe('домой');
    expect(reader.getText()).toBe('Наша Дорога домой');
    b.presence.stop();
    await vi.waitFor(() => expect(selection()).toBeUndefined());
  });
});
