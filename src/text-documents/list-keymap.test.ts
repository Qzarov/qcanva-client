// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import TaskList from '@tiptap/extension-task-list';
import { afterEach, describe, expect, it } from 'vitest';
import { BlockId } from './block-id';
import { ListKeymap } from './list-keymap';
import { QuietTaskItem } from './task-item';
import { withoutBlockIds } from '../test-support/block-id';

let editor: Editor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
});

function makeEditor(content: string): Editor {
  editor = new Editor({
    extensions: [
      StarterKit,
      ListKeymap,
      TaskList,
      QuietTaskItem.configure({ nested: true }),
      BlockId,
    ],
    content,
  });
  return editor;
}

function caretAt(ed: Editor, text: string, position: 'start' | 'end' = 'start') {
  let target = -1;
  ed.state.doc.descendants((node, pos) => {
    if (target < 0 && node.isTextblock && node.textContent === text) {
      target = position === 'start' ? pos + 1 : pos + node.nodeSize - 1;
    }
  });
  if (target < 0) throw new Error(`no textblock "${text}"`);
  ed.commands.setTextSelection(target);
}

function pressKey(ed: Editor, key: string, opts: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts });
  return Boolean(ed.view.someProp('handleKeyDown', (handler) => handler(ed.view, event)));
}

describe('ListKeymap', () => {
  describe('Backspace boundaries', () => {
    it('reverts "- " and "1. " input rules on immediate Backspace even with BlockId active', () => {
      const edBullet = makeEditor('<p>-</p>');
      edBullet.commands.setTextSelection(2);
      edBullet.view.someProp('handleTextInput', (handler) =>
        handler(edBullet.view, 2, 2, ' ', () => edBullet.state.tr.insertText(' ', 2, 2)),
      );
      expect(withoutBlockIds(edBullet.getHTML())).toBe('<ul><li><p></p></li></ul>');

      pressKey(edBullet, 'Backspace');
      expect(withoutBlockIds(edBullet.getHTML())).toBe('<p>- </p>');
      edBullet.destroy();

      const edOrdered = makeEditor('<p>1.</p>');
      edOrdered.commands.setTextSelection(3);
      edOrdered.view.someProp('handleTextInput', (handler) =>
        handler(edOrdered.view, 3, 3, ' ', () => edOrdered.state.tr.insertText(' ', 3, 3)),
      );
      expect(withoutBlockIds(edOrdered.getHTML())).toBe('<ol><li><p></p></li></ol>');

      pressKey(edOrdered, 'Backspace');
      expect(withoutBlockIds(edOrdered.getHTML())).toBe('<p>1. </p>');
    });

    it('lifts the first list item out into a paragraph after a preceding paragraph', () => {
      const ed = makeEditor('<p>Intro</p><ul><li><p>First</p></li><li><p>Second</p></li></ul>');
      caretAt(ed, 'First', 'start');
      pressKey(ed, 'Backspace');
      expect(withoutBlockIds(ed.getHTML())).toBe('<p>Intro</p><p>First</p><ul><li><p>Second</p></li></ul>');
    });

    it('lifts the first item of an ordered list after a bullet list instead of merging into bullets', () => {
      const ed = makeEditor('<ul><li><p>Bullet</p></li></ul><ol><li><p>Number</p></li></ol>');
      caretAt(ed, 'Number', 'start');
      pressKey(ed, 'Backspace');
      expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>Bullet</p></li></ul><p>Number</p>');
    });

    it('outdents the first item of a nested list instead of creating an un-bulleted paragraph', () => {
      const ed = makeEditor('<ul><li><p>Parent</p><ul><li><p>Child</p></li></ul></li></ul>');
      caretAt(ed, 'Child', 'start');
      pressKey(ed, 'Backspace');
      expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>Parent</p></li><li><p>Child</p></li></ul>');
    });

    it('outdents an empty first nested item cleanly one level up', () => {
      const ed = makeEditor('<ul><li><p>Parent</p><ul><li><p></p></li></ul></li></ul>');
      caretAt(ed, '', 'start');
      pressKey(ed, 'Backspace');
      expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>Parent</p></li><li><p></p></li></ul>');
    });

    it('merges a 2nd item directly into the previous item without leaving a phantom paragraph', () => {
      const ed = makeEditor('<ul><li><p>One</p></li><li><p>Two</p></li></ul>');
      caretAt(ed, 'Two', 'start');
      pressKey(ed, 'Backspace');
      expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>OneTwo</p></li></ul>');
    });

    it('deletes an empty 2nd item in one Backspace and returns caret to the end of the previous item', () => {
      const ed = makeEditor('<ul><li><p>One</p></li><li><p></p></li></ul>');
      caretAt(ed, '', 'start');
      pressKey(ed, 'Backspace');
      expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>One</p></li></ul>');
      expect(ed.state.selection.$from.parent.textContent).toBe('One');
      expect(ed.state.selection.$from.parentOffset).toBe(3);
    });

    it('preserves a nested sublist attached to the 2nd item when merging it backwards', () => {
      const ed = makeEditor('<ul><li><p>One</p></li><li><p>Two</p><ul><li><p>Sub2</p></li></ul></li></ul>');
      caretAt(ed, 'Two', 'start');
      pressKey(ed, 'Backspace');
      expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>OneTwo</p><ul><li><p>Sub2</p></li></ul></li></ul>');
    });

    it('merges a 2nd item after a nested sublist into the last nested item cleanly', () => {
      const ed = makeEditor('<ul><li><p>One</p><ul><li><p>Sub</p></li></ul></li><li><p>Two</p></li></ul>');
      caretAt(ed, 'Two', 'start');
      pressKey(ed, 'Backspace');
      expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>One</p><ul><li><p>SubTwo</p></li></ul></li></ul>');
    });

    it('joins a paragraph immediately after a list into the last item instead of creating a new bullet', () => {
      const ed = makeEditor('<ul><li><p>One</p></li></ul><p>After</p>');
      caretAt(ed, 'After', 'start');
      pressKey(ed, 'Backspace');
      expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>OneAfter</p></li></ul>');
    });

    it('deletes an empty paragraph right after a list in one Backspace instead of sprouting a bullet', () => {
      const ed = makeEditor('<ul><li><p>One</p></li></ul><p></p>');
      caretAt(ed, '', 'start');
      pressKey(ed, 'Backspace');
      expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>One</p></li></ul>');
    });

    it('keeps normal paragraph merging between two paragraphs inside the same list item', () => {
      const ed = makeEditor('<ul><li><p>First</p><p>Second</p></li></ul>');
      caretAt(ed, 'Second', 'start');
      pressKey(ed, 'Backspace');
      expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>FirstSecond</p></li></ul>');
    });

    it('applies the same clean Backspace rules to taskList items', () => {
      const ed = makeEditor(
        '<ul data-type="taskList">'
        + '<li data-type="taskItem" data-checked="false"><p>First</p></li>'
        + '<li data-type="taskItem" data-checked="false"><p>Second</p></li>'
        + '</ul>',
      );
      caretAt(ed, 'Second', 'start');
      pressKey(ed, 'Backspace');
      expect(ed.state.doc.firstChild?.childCount).toBe(1);
      expect(ed.state.doc.firstChild?.firstChild?.textContent).toBe('FirstSecond');
    });

    it('does not hijack Backspace inside a blockquote nested within a list item', () => {
      const ed = makeEditor('<ul><li><p>Lead</p><blockquote><p>Quoted</p></blockquote></li></ul>');
      caretAt(ed, 'Quoted', 'start');
      pressKey(ed, 'Backspace');
      expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>Lead</p><p>Quoted</p></li></ul>');
    });
  });

  describe('Delete boundaries', () => {
    it('merges the next list item directly into the current item in one Delete', () => {
      const ed = makeEditor('<ul><li><p>One</p></li><li><p>Two</p><ul><li><p>Sub</p></li></ul></li></ul>');
      caretAt(ed, 'One', 'end');
      pressKey(ed, 'Delete');
      expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>OneTwo</p><ul><li><p>Sub</p></li></ul></li></ul>');
    });

    it('pulls the first child of a nested list into its parent item on Delete', () => {
      const ed = makeEditor('<ul><li><p>Parent</p><ul><li><p>Child</p></li></ul></li></ul>');
      caretAt(ed, 'Parent', 'end');
      pressKey(ed, 'Delete');
      expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>ParentChild</p></li></ul>');
    });

    it('joins a following paragraph directly into the last list item on Delete', () => {
      const ed = makeEditor('<ul><li><p>One</p></li></ul><p>After</p>');
      caretAt(ed, 'One', 'end');
      pressKey(ed, 'Delete');
      expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>OneAfter</p></li></ul>');
    });

    it('merges an outer sibling item when Delete is pressed at the end of a nested list', () => {
      const ed = makeEditor('<ul><li><p>One</p><ul><li><p>Sub</p></li></ul></li><li><p>Two</p></li></ul>');
      caretAt(ed, 'Sub', 'end');
      pressKey(ed, 'Delete');
      expect(withoutBlockIds(ed.getHTML())).toBe('<ul><li><p>One</p><ul><li><p>SubTwo</p></li></ul></li></ul>');
    });
  });
});
