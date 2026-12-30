import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MarkdownView, Plugin } from 'obsidian';
import type { Files } from '../files';
import { MarkdownEditors } from './index';

vi.mock('./host', () => ({ MarkdownView: class {}, Modal: class {}, Notice: class {}, css: '', js: '' }));
const frame = vi.hoisted(() => ({ receive: (_message: object) => {} }));
vi.mock('../frame', () => ({
  EditorFrame: class {
    ready = true;
    element = { addClass() {} };
    constructor(_host: unknown, _options: unknown, receive: (message: object) => void) {
      frame.receive = receive;
    }
    async flush() {}
    close() {}
  },
}));

afterEach(() => vi.unstubAllGlobals());

describe('MarkdownView lifecycle', () => {
  it.each([
    ['preview', false, true],
    ['source', false, true],
    ['source', true, false],
  ] as const)('handles modify for %s, writable %s', async (mode, writable, closes) => {
    vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
    const handlers = new Map<string, (data: unknown) => void>();
    const on = (name: string, fn: (data: unknown) => void) => handlers.set(name, fn);
    const file = { path: 'note.md', basename: 'note', extension: 'md' };
    const view = {
      file, getMode: () => mode, getViewData: () => 'A', editor: { getValue: () => 'A' },
      contentEl: {
        ownerDocument: { body: { classList: { contains: () => false } } },
        createDiv: () => ({ remove() {} }), contains: () => true, addClass() {}, removeClass() {},
      },
    } as unknown as MarkdownView;
    Object.assign(view, { leaf: { view } });
    let dispose = () => {};
    const plugin = {
      registerEvent() {}, register(cb: () => void) { dispose = cb; },
    } as unknown as Plugin;
    const files = {
      app: {
        workspace: { on, getLeavesOfType: () => [view.leaf] },
        vault: { on, getFileByPath: () => file },
      },
      current: () => ({ managed: false }),
      agent: { refresh: async () => {} },
    } as unknown as Files;
    const sessions = new MarkdownEditors(plugin, files);
    try {
      await sessions.toggle(view);
      frame.receive({ type: 'ready', editable: writable });
      handlers.get('modify')!({ path: 'other.md' });
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(sessions.active(view)).toBe(true);
      handlers.get('modify')!(file);
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(sessions.active(view)).toBe(!closes);
    } finally {
      dispose();
    }
  });
});
