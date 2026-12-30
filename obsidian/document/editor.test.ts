// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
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
