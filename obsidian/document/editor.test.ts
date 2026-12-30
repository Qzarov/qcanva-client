// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { renderMarkdownForEditor } from '../../src/documents/markdown-viewer';
import type { Editor } from '@tiptap/core';
import FileDocument from './FileDocument.vue';

describe('offline document frame', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function open(text: string, reason = '') {
    const channel = { postMessage: vi.fn(), onmessage: (_event: unknown) => {} };
    const wrapper = mount(FileDocument, {
      props: { initial: { text, reason, title: 'Алтай' }, port: channel as unknown as MessagePort },
      attachTo: document.body,
    });
    return { wrapper, channel };
  }

  it('flushes new blank lines and terminal Shift+Enter, then reopens them in both editors', async () => {
    const { wrapper, channel } = open('A\n\nB');
    let text = '';
    try {
      await nextTick();
      const editor = (wrapper.get('.ProseMirror').element as HTMLElement & { editor: Editor }).editor;
      editor.commands.setTextSelection(2);
      editor.commands.splitBlock();
      expect(channel.postMessage.mock.lastCall![0].type).toBe('edit');
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      editor.commands.setHardBreak();
      text = channel.postMessage.mock.lastCall![0].text;
      expect(renderMarkdownForEditor(text).match(/<br>/g)).toHaveLength(2);
      channel.onmessage({ data: { type: 'flush', token: 8 } });
      expect(channel.postMessage).toHaveBeenLastCalledWith({ type: 'flushed', token: 8 });
    } finally {
      wrapper.unmount();
    }
    const second = open(text);
    try {
      await nextTick();
      expect(second.channel.postMessage.mock.calls).toEqual([[{ type: 'ready', editable: true }]]);
      second.channel.onmessage({ data: { type: 'flush', token: 9 } });
      expect(second.channel.postMessage.mock.calls.slice(1)).toEqual([[{ type: 'flushed', token: 9 }]]);
      const paragraphs = second.wrapper.findAll('.ProseMirror p');
      expect(paragraphs.map(p => p.text())).toEqual(['A', '', 'B']);
      expect(paragraphs[2].find('br:not(.ProseMirror-trailingBreak)').exists()).toBe(true);
    } finally {
      second.wrapper.unmount();
    }
  });

  it('posts exact edits, restores the original on undo and acknowledges flushes without another write', async () => {
    const text = '---\ntags: [план]\n---\n\n## Вещи\n\n- [ ] Палатка\n';
    const { wrapper, channel } = open(text);
    try {
      await nextTick();
      expect(channel.postMessage.mock.calls).toEqual([[{ type: 'ready', editable: true }]]);
      expect(wrapper.get('.ProseMirror').attributes('contenteditable')).toBe('true');
      await wrapper.get('input[type="checkbox"]').setValue(true);
      expect(channel.postMessage).toHaveBeenLastCalledWith({ type: 'edit', text: text.replace('[ ]', '[x]') });
      await wrapper.get('.ProseMirror').trigger('keydown', { key: 'z', ctrlKey: true });
      expect(channel.postMessage).toHaveBeenLastCalledWith({ type: 'edit', text });
      channel.onmessage({ data: { type: 'flush', token: 4 } });
      expect(channel.postMessage).toHaveBeenLastCalledWith({ type: 'flushed', token: 4 });
      expect(channel.postMessage).toHaveBeenCalledTimes(4);
    } finally {
      wrapper.unmount();
    }
  });

  it.each([
    ['В облаке', 'Только просмотр'],
    ['![file](https://example.org/external.png)', ''],
    ['---\nqspace_id: abc\n---\n\nСинхронизация', ''],
  ])('keeps protected or unrepresentable files read-only (%s)', async (text, reason) => {
    const { wrapper, channel } = open(text, reason);
    try {
      await nextTick();
      expect(wrapper.get('.ProseMirror').attributes('contenteditable')).toBe('false');
      expect(wrapper.find('img').exists()).toBe(false);
      expect(channel.postMessage.mock.calls).toEqual([[{ type: 'ready', editable: false }]]);
    } finally {
      wrapper.unmount();
    }
  });
});
