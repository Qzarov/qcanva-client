// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import StarterKit from '@tiptap/starter-kit';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { ySyncPluginKey } from 'y-prosemirror';
import Collaboration from './collaboration';
import { BlockId } from './block-id';
import { withoutBlockIds } from '../test-support/block-id';

let editor: Editor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
});

function makeEditor(content: string): Editor {
  editor = new Editor({ extensions: [StarterKit, TaskList, TaskItem.configure({ nested: true }), BlockId], content });
  return editor;
}

function blockIds(ed: Editor): string[] {
  const ids: string[] = [];
  ed.state.doc.descendants((node) => {
    if ('blockId' in node.attrs) ids.push(node.attrs.blockId as string);
  });
  return ids;
}

describe('BlockId', () => {
  it('gives every block a distinct id after the first change', () => {
    const ed = makeEditor('<p>a</p><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>t</p></li></ul>');
    ed.commands.insertContentAt(ed.state.doc.content.size, '<p>b</p>');
    const ids = blockIds(ed);
    expect(ids.length).toBeGreaterThanOrEqual(4);
    expect(ids.every((id) => /^[a-z0-9]+-[a-z0-9]+$/.test(id))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps the first half of a split paragraph and gives the second a new id', () => {
    const ed = makeEditor('<p data-block-id="keep-me">hello world</p>');
    ed.commands.setTextSelection(6);
    ed.commands.splitBlock();
    const [first, second] = blockIds(ed);
    expect(first).toBe('keep-me');
    expect(second).not.toBe('keep-me');
    expect(second).toBeTruthy();
  });

  it('re-ids a pasted copy of a block', () => {
    const ed = makeEditor('<p data-block-id="orig">x</p>');
    ed.commands.insertContentAt(ed.state.doc.content.size, '<p data-block-id="orig">copy</p>');
    const ids = blockIds(ed);
    expect(ids.filter((id) => id === 'orig')).toHaveLength(1);
  });

  it('gives no ids for content that arrived through Yjs, and gives them with the next own edit', () => {
    const ed = makeEditor('');
    // What y-prosemirror dispatches for a loaded document or a collaborator's
    // change: marked as a change that came FROM Yjs.
    const remote = ed.state.tr.insertText('loaded', 1).setMeta(ySyncPluginKey, { isChangeOrigin: true });
    ed.view.dispatch(remote);
    expect(blockIds(ed).filter(Boolean)).toEqual([]);

    ed.commands.insertContentAt(ed.state.doc.content.size, '<p>typed</p>');
    const ids = blockIds(ed);
    expect(ids).toHaveLength(2);
    expect(ids.every(Boolean)).toBe(true);
  });

  it('renders data-block-id', () => {
    const ed = makeEditor('<p data-block-id="b1">x</p>');
    expect(ed.getHTML()).toContain('data-block-id="b1"');
  });

  it('preserves inputRules undo state when assigning blockId to a newly wrapped list item', () => {
    const ed = makeEditor('<p>-</p>');
    ed.commands.setTextSelection(2);
    ed.view.someProp('handleTextInput', (handler) =>
      handler(ed.view, 2, 2, ' ', () => ed.state.tr.insertText(' ', 2, 2)),
    );
    expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p></p></li></ul>');
    expect(blockIds(ed).every(Boolean)).toBe(true);

    expect(ed.commands.undoInputRule()).toBe(true);
    expect(withoutBlockIds(ed.getHTML())).toBe('<p>- </p>');
  });

  it('does not pollute standalone StarterKit History undo/redo on list split, sink, and lift', () => {
    editor = new Editor({
      extensions: [StarterKit, BlockId],
      content: '<ul><li data-block-id="li-1"><p data-block-id="p-1">One</p></li></ul>',
    });
    const ed = editor;
    let end = -1;
    ed.state.doc.descendants((node, pos) => {
      if (node.isTextblock && node.textContent === 'One') end = pos + node.nodeSize - 1;
    });
    ed.commands.setTextSelection(end);
    ed.commands.splitListItem('listItem');
    ed.view.dispatch(closeHistory(ed.state.tr));
    ed.commands.insertContent('Two');
    ed.view.dispatch(closeHistory(ed.state.tr));
    expect(ed.commands.sinkListItem('listItem')).toBe(true);

    const idsAfterSink = blockIds(ed);
    expect(idsAfterSink).toHaveLength(4);
    expect(new Set(idsAfterSink).size).toBe(4);
    expect(idsAfterSink[0]).toBe('li-1');
    expect(idsAfterSink[1]).toBe('p-1');

    // Undo sink -> undo typing "Two" -> undo splitListItem — each in a single
    // Undo step, without BlockId firing on history$ transactions or wiping Redo.
    expect(ed.commands.undo()).toBe(true);
    expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>One</p></li><li><p>Two</p></li></ul>');
    expect(ed.commands.undo()).toBe(true);
    expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>One</p></li><li><p></p></li></ul>');
    expect(ed.commands.undo()).toBe(true);
    expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>One</p></li></ul>');
    expect(blockIds(ed)).toEqual(['li-1', 'p-1']);
    expect(ed.can().redo()).toBe(true);

    expect(ed.commands.redo()).toBe(true);
    expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>One</p></li><li><p></p></li></ul>');
    expect(ed.commands.redo()).toBe(true);
    expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>One</p></li><li><p>Two</p></li></ul>');
    expect(ed.commands.redo()).toBe(true);
    expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>One</p><ul><li><p>Two</p></li></ul></li></ul>');
  });

  it('keeps list split/sink/lift undoable in one step under Collaboration (y-prosemirror)', async () => {
    const ydoc = new Y.Doc();
    editor = new Editor({
      extensions: [
        StarterKit.configure({ history: false }),
        BlockId,
        Collaboration.configure({ document: ydoc }),
      ],
    });
    const ed = editor;
    ed.commands.setContent('<ul><li><p>One</p></li></ul>');
    await new Promise((resolve) => setTimeout(resolve, 600));

    let end = -1;
    ed.state.doc.descendants((node, pos) => {
      if (node.isTextblock && node.textContent === 'One') end = pos + node.nodeSize - 1;
    });
    ed.commands.setTextSelection(end);
    ed.commands.splitListItem('listItem');
    ed.commands.insertContent('Two');

    // Critically: BlockId must NOT set addToHistory:false under y-prosemirror,
    // otherwise ySyncPlugin drops the user's splitListItem from Yjs UndoManager.
    expect(ed.can().undo()).toBe(true);
    const ids = blockIds(ed);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    await new Promise((resolve) => setTimeout(resolve, 600));

    expect(ed.commands.sinkListItem('listItem')).toBe(true);
    expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>One</p><ul><li><p>Two</p></li></ul></li></ul>');
    await new Promise((resolve) => setTimeout(resolve, 600));

    expect(ed.commands.undo()).toBe(true);
    expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>One</p></li><li><p>Two</p></li></ul>');
    expect(ed.commands.undo()).toBe(true);
    expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>One</p></li></ul>');
    expect(ed.commands.redo()).toBe(true);
    expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>One</p></li><li><p>Two</p></li></ul>');
    expect(ed.commands.redo()).toBe(true);
    expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>One</p><ul><li><p>Two</p></li></ul></li></ul>');
  });
});
