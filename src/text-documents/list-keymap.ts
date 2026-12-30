import { Extension, type Editor } from '@tiptap/core';
import { joinTextblockBackward, joinTextblockForward } from '@tiptap/pm/commands';

const LIST_TYPES = new Set(['bulletList', 'orderedList', 'taskList']);
const LIST_ITEM_TYPES = new Set(['listItem', 'taskItem']);

/**
 * Predictable Backspace and Delete behaviour at list boundaries for
 * `bulletList`, `orderedList` and `taskList`.
 *
 * Bare StarterKit / ProseMirror `joinBackward` + `joinForward` produce
 * surprising intermediate states on lists:
 *  - Backspace at the start of a 2nd+ item leaves an un-bulleted second `<p>`
 *    inside the previous `<li>` (or a blank indented line for an empty item)
 *    instead of merging into the previous item in one step.
 *  - Backspace at the start of the first item of a nested list collapses it
 *    into an un-bulleted `<p>` under its parent instead of outdenting it.
 *  - Backspace at the start of a `<p>` immediately after a list wraps that
 *    `<p>` into a new list item instead of joining it onto the last item.
 *  - Backspace at the start of `<ol>` right after `<ul>` pulls the ordered
 *    item into the unordered list instead of lifting it out first.
 *  - Delete at the end of a list item before a nested list, next item, or
 *    following `<p>` produces the same un-bulleted `<p>` / phantom item.
 */
export function handleListBackspace(editor: Editor): boolean {
  const { state, view } = editor;
  const { selection } = state;
  if (!selection.empty) return false;

  const { $from } = selection;
  if (!$from.parent.isTextblock || $from.parentOffset !== 0) return false;

  // Let a just-triggered input rule ("- ", "1. ", ...) revert first.
  if (editor.commands.undoInputRule()) return true;

  // Case 1: Caret is directly inside a listItem / taskItem's first textblock.
  if ($from.depth >= 2) {
    const itemDepth = $from.depth - 1;
    const itemNode = $from.node(itemDepth);
    if (LIST_ITEM_TYPES.has(itemNode.type.name)) {
      // A second paragraph inside the same <li> joins with the paragraph above
      // it via ProseMirror's default handler.
      if ($from.index(itemDepth) > 0) return false;

      const listDepth = itemDepth - 1;
      const itemIndex = $from.index(listDepth);
      if (itemIndex === 0) {
        // First item of a top-level list lifts out to a paragraph (also avoids
        // merging <ol> straight into a preceding <ul>); first item of a nested
        // list outdents one level.
        return editor.commands.liftListItem(itemNode.type.name);
      }

      // 2nd+ item: merge directly into the previous item's trailing textblock
      // (preserving any nested sublist attached to the current item).
      return joinTextblockBackward(state, view.dispatch, view);
    }
  }

  // Case 2: Caret is at the start of a paragraph immediately following a list.
  if ($from.parent.type.name === 'paragraph' && $from.depth >= 1) {
    const containerDepth = $from.depth - 1;
    const blockIndex = $from.index(containerDepth);
    if (blockIndex > 0) {
      const prevSibling = $from.node(containerDepth).child(blockIndex - 1);
      if (LIST_TYPES.has(prevSibling.type.name)) {
        return joinTextblockBackward(state, view.dispatch, view);
      }
    }
  }

  return false;
}

export function handleListDelete(editor: Editor): boolean {
  const { state, view } = editor;
  const { selection } = state;
  if (!selection.empty) return false;

  const { $from } = selection;
  if (!$from.parent.isTextblock || $from.parentOffset !== $from.parent.content.size) {
    return false;
  }

  if ($from.depth < 2) return false;
  const itemDepth = $from.depth - 1;
  const itemNode = $from.node(itemDepth);
  if (!LIST_ITEM_TYPES.has(itemNode.type.name)) return false;

  const childIndex = $from.index(itemDepth);
  // Next sibling inside the same <li> is a nested list: pull its first item up.
  if (childIndex + 1 < itemNode.childCount) {
    const nextInItem = itemNode.child(childIndex + 1);
    if (LIST_TYPES.has(nextInItem.type.name)) {
      return joinTextblockForward(state, view.dispatch, view);
    }
    return false;
  }

  // Walk up through enclosing lists while at the last item of each.
  for (let depth = itemDepth; depth >= 2; depth -= 2) {
    const listDepth = depth - 1;
    const listNode = $from.node(listDepth);
    if (!LIST_TYPES.has(listNode.type.name)) break;

    if ($from.index(listDepth) + 1 < listNode.childCount) {
      return joinTextblockForward(state, view.dispatch, view);
    }

    const containerDepth = listDepth - 1;
    const containerNode = $from.node(containerDepth);
    const listIndex = $from.index(containerDepth);

    // Nested list inside a parent <li>: keep walking up if this list is the
    // last child of that parent <li>.
    if (LIST_ITEM_TYPES.has(containerNode.type.name)) {
      if (listIndex + 1 < containerNode.childCount) {
        const nextSibling = containerNode.child(listIndex + 1);
        if (nextSibling.type.name === 'paragraph' || LIST_TYPES.has(nextSibling.type.name)) {
          return joinTextblockForward(state, view.dispatch, view);
        }
        return false;
      }
      continue;
    }

    // Outermost list boundary: join a following paragraph or list cleanly into
    // this item instead of wrapping the paragraph into a new list item.
    if (listIndex + 1 < containerNode.childCount) {
      const nextSibling = containerNode.child(listIndex + 1);
      if (nextSibling.type.name === 'paragraph' || LIST_TYPES.has(nextSibling.type.name)) {
        return joinTextblockForward(state, view.dispatch, view);
      }
    }
    return false;
  }

  return false;
}

export const ListKeymap = Extension.create({
  name: 'listKeymap',
  // Run ahead of TipTap's default Keymap (priority 100) so our list boundary
  // handlers intercept Backspace/Delete before generic joinBackward/joinForward.
  priority: 120,

  addKeyboardShortcuts() {
    return {
      Backspace: () => handleListBackspace(this.editor),
      Delete: () => handleListDelete(this.editor),
    };
  },
});
