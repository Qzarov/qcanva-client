// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TextDocumentView from './TextDocumentView.vue';
import { withoutBlockIds } from '../test-support/block-id';

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { id: 'doc-1' }, fullPath: '/docs/doc-1', query: {} }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock('../api/client', () => ({
  accessRequests: { create: vi.fn() },
  ApiError: class ApiError extends Error {
    status: number;
    constructor(status: number, message = 'API error') {
      super(message);
      this.status = status;
    }
  },
  auth: { resourcePasswordLogin: vi.fn() },
  getCurrentUser: vi.fn(() => ({ id: 'user-1', email: 'owner@example.com' })),
  isAuthenticated: vi.fn(() => true),
  setToken: vi.fn(),
  uploadImage: vi.fn(),
  textDocuments: {
    get: vi.fn().mockResolvedValue({
      document: { id: 'doc-1', title: 'Lists doc', revision: 0, visibility: 'private', listedInPublic: true },
      role: 'owner',
    }),
    permissions: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../composables/useTextDocumentSocket', () => ({
  useTextDocumentSocket: () => ({
    connected: { value: true },
    currentRevision: { value: 0 },
    pendingUpdatesCount: { value: 0 },
    connect: vi.fn(),
    disconnect: vi.fn(),
    sendUpdate: vi.fn(),
    sendAwareness: vi.fn(),
    onRemoteUpdate: vi.fn(),
    onRoomState: vi.fn(),
    resync: vi.fn(),
    halt: vi.fn(),
    onReject: vi.fn(),
    onAck: vi.fn(),
    setRevision: vi.fn(),
    clearPendingUpdates: vi.fn(),
  }),
}));

vi.mock('../composables/useToast', () => ({ useToast: () => ({ show: vi.fn() }) }));

async function mountEditableDoc(): Promise<any> {
  const wrapper = mount(TextDocumentView, {
    global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    attachTo: document.body,
  });
  await flushPromises();
  await wrapper.vm.$nextTick();
  return wrapper;
}

function caretIn(editor: any, text: string, position: 'start' | 'end' = 'start') {
  let target = -1;
  editor.state.doc.descendants((node: any, pos: number) => {
    if (target < 0 && node.isTextblock && node.textContent === text) {
      target = position === 'start' ? pos + 1 : pos + node.nodeSize - 1;
    }
  });
  if (target < 0) throw new Error(`no textblock "${text}"`);
  editor.commands.setTextSelection(target);
}

function pressKey(editor: any, key: string, opts: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts });
  editor.view.someProp('handleKeyDown', (handler: any) => handler(editor.view, event));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('TextDocumentView lists integration (B-071)', () => {
  it('supports Enter, Tab, Shift+Tab, Backspace boundaries, and Undo/Redo with unique blockIds', async () => {
    const wrapper = await mountEditableDoc();
    const editor = wrapper.vm.editor;
    try {
      editor.commands.setContent('<ul><li><p>Alpha</p></li></ul>');
      await new Promise((resolve) => setTimeout(resolve, 600));

      caretIn(editor, 'Alpha', 'end');
      pressKey(editor, 'Enter');
      editor.commands.insertContent('Beta');
      await flushPromises();
      expect(withoutBlockIds(editor.getHTML())).toBe('<ul><li><p>Alpha</p></li><li><p>Beta</p></li></ul>');
      await new Promise((resolve) => setTimeout(resolve, 600));

      // Tab indents Beta under Alpha.
      pressKey(editor, 'Tab');
      await flushPromises();
      expect(withoutBlockIds(editor.getHTML())).toBe('<ul><li><p>Alpha</p><ul><li><p>Beta</p></li></ul></li></ul>');
      await new Promise((resolve) => setTimeout(resolve, 600));

      // Backspace at start of nested Beta outdents it back to level 1 cleanly.
      caretIn(editor, 'Beta', 'start');
      pressKey(editor, 'Backspace');
      await flushPromises();
      expect(withoutBlockIds(editor.getHTML())).toBe('<ul><li><p>Alpha</p></li><li><p>Beta</p></li></ul>');

      // Undo restores the nested state in a single step; Redo re-applies outdent.
      expect(wrapper.vm.canUndo).toBe(true);
      wrapper.vm.undoEdit();
      await flushPromises();
      expect(withoutBlockIds(editor.getHTML())).toBe('<ul><li><p>Alpha</p><ul><li><p>Beta</p></li></ul></li></ul>');

      wrapper.vm.redoEdit();
      await flushPromises();
      expect(withoutBlockIds(editor.getHTML())).toBe('<ul><li><p>Alpha</p></li><li><p>Beta</p></li></ul>');

      // Every listItem and paragraph has a distinct non-empty blockId.
      const ids: string[] = [];
      editor.state.doc.descendants((node: any) => {
        if ('blockId' in node.attrs) ids.push(node.attrs.blockId);
      });
      expect(ids.every(Boolean)).toBe(true);
      expect(new Set(ids).size).toBe(ids.length);
    } finally {
      wrapper.unmount();
    }
  });

  it('inserts a top-level paragraph with "/" after the list when clicking DragHandle "+" on a list or listItem', async () => {
    const wrapper = await mountEditableDoc();
    const editor = wrapper.vm.editor;
    try {
      editor.commands.setContent('<ol><li><p>One</p></li><li><p>Two</p></li></ol><p>Tail</p>');
      await flushPromises();

      const dragHandleExt = editor.extensionManager.extensions.find((ext: any) => ext.name === 'dragHandle');
      const handle = wrapper.vm.getDragHandleElement() as HTMLElement;
      const addBtn = handle.querySelector('.text-doc-add-block') as HTMLButtonElement;

      // Simulate onNodeChange reporting a nested listItem pos inside <ol>.
      let secondItemPos = -1;
      editor.state.doc.descendants((node: any, pos: number) => {
        if (node.type.name === 'listItem' && node.textContent === 'Two') secondItemPos = pos;
      });
      expect(secondItemPos).toBeGreaterThan(0);

      dragHandleExt.options.onNodeChange({
        editor,
        node: editor.state.doc.nodeAt(secondItemPos),
        pos: secondItemPos,
      });
      addBtn.click();
      await flushPromises();

      expect(editor.state.doc.childCount).toBe(3);
      expect(editor.state.doc.child(0).type.name).toBe('orderedList');
      expect(editor.state.doc.child(1).type.name).toBe('paragraph');
      expect(editor.state.doc.child(1).textContent).toBe('/');
      expect(editor.state.doc.child(2).type.name).toBe('paragraph');
      expect(editor.state.doc.child(2).textContent).toBe('Tail');
    } finally {
      wrapper.unmount();
    }
  });

  it('positions mobile listArrows clear of 2-digit/3-digit ordered markers and nested levels', async () => {
    const origMatchMedia = window.matchMedia;
    const waitFrame = () => new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
    // Simulate phone viewport so isMobileEditorLayout() enables mobile listArrows.
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('max-width: 760px'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    const wrapper = await mountEditableDoc();
    const editor = wrapper.vm.editor;
    try {
      editor.commands.setContent(
        '<ol start="10"><li><p>Ten</p><ol><li><p>NestedA</p><ol><li><p>NestedI</p></li></ol></li></ol></li></ol>'
        + '<ol start="100"><li><p>Hundred</p></li></ol>',
      );
      await flushPromises();

      const paper = wrapper.find('.text-doc-paper').element as HTMLElement;
      vi.spyOn(paper, 'getBoundingClientRect').mockReturnValue({
        left: 0, top: 0, right: 390, bottom: 844, width: 390, height: 844, x: 0, y: 0, toJSON: () => ({}),
      });
      vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue({ left: 80, right: 80, top: 100, bottom: 126 });

      // Focus editor so hasCaret is true.
      editor.commands.focus();

      // Level-1 "Ten" inside <ol start="10">: paper pad 40 + ol pad 38 => itemRect.left = 78.
      caretIn(editor, 'Ten', 'end');
      const tenLi = wrapper.findAll('li').find((li: any) => li.text().startsWith('Ten'))!.element as HTMLElement;
      vi.spyOn(tenLi, 'getBoundingClientRect').mockReturnValue({
        left: 78, top: 100, right: 374, bottom: 126, width: 296, height: 26, x: 78, y: 100, toJSON: () => ({}),
      });
      caretIn(editor, 'Ten', 'start');
      await waitFrame();
      await wrapper.vm.$nextTick();

      expect(wrapper.vm.listArrows).toBeTruthy();
      expect(wrapper.vm.listArrows.level).toBe(1);
      // 78 - 38 (marker) - 26 (1 arrow) = 14px -> arrow right edge (40) stays left of "10." marker!
      expect(wrapper.vm.listArrows.left).toBe(14);

      // Level-3 "NestedI": paper pad 40 + 3 * 38 = 154 => 2 arrows (52px).
      const nestedILi = wrapper.findAll('li').find((li: any) => li.text() === 'NestedI')!.element as HTMLElement;
      vi.spyOn(nestedILi, 'getBoundingClientRect').mockReturnValue({
        left: 154, top: 160, right: 374, bottom: 186, width: 220, height: 26, x: 154, y: 160, toJSON: () => ({}),
      });
      caretIn(editor, 'NestedI', 'start');
      await waitFrame();
      await wrapper.vm.$nextTick();

      expect(wrapper.vm.listArrows.level).toBe(3);
      // 154 - 38 (marker) - 52 (2 arrows) = 64px -> arrow right edge (116) stays clear of level-3 marker!
      expect(wrapper.vm.listArrows.left).toBe(64);

      // Level-1 "Hundred" inside <ol start="100">: 3-digit clearance >= 44px => 78 - 44 - 26 = 8px.
      const hundredLi = wrapper.findAll('li').find((li: any) => li.text() === 'Hundred')!.element as HTMLElement;
      vi.spyOn(hundredLi, 'getBoundingClientRect').mockReturnValue({
        left: 78, top: 200, right: 374, bottom: 226, width: 296, height: 26, x: 78, y: 200, toJSON: () => ({}),
      });
      caretIn(editor, 'Hundred', 'start');
      await waitFrame();
      await wrapper.vm.$nextTick();

      expect(wrapper.vm.listArrows.level).toBe(1);
      expect(wrapper.vm.listArrows.left).toBe(8);
    } finally {
      wrapper.unmount();
      window.matchMedia = origMatchMedia;
    }
  });

  it('CSS enforces clean list rhythm, ordered gutter clearance, nested markers, and UiInput link-input specificity', () => {
    const docsCss = readFileSync(resolve(__dirname, '../styles/06-documents.css'), 'utf8');
    const glassCss = readFileSync(resolve(__dirname, '../styles/09-glass.css'), 'utf8');

    // List typography & gutter rules (B-071 Hypothesis 1).
    expect(docsCss).toMatch(/\.text-doc-paper \.ProseMirror li > p\s*\{[^}]*margin:\s*0;/);
    expect(docsCss).toMatch(/\.text-doc-paper \.ProseMirror li > p \+ p[\s\S]*?margin-top:\s*0\.35em;/);
    expect(docsCss).toMatch(/\.text-doc-paper \.ProseMirror li > ul,\s*\.text-doc-paper \.ProseMirror li > ol[\s\S]*?margin:\s*0\.2em 0 0;/);
    expect(docsCss).toMatch(/\.text-doc-paper \.ProseMirror ol\s*\{[^}]*padding-left:\s*2\.4rem;[^}]*font-variant-numeric:\s*tabular-nums;/);
    expect(docsCss).toContain('list-style-type: circle;');
    expect(docsCss).toContain('list-style-type: square;');
    expect(docsCss).toContain('list-style-type: lower-alpha;');
    expect(docsCss).toContain('list-style-type: lower-roman;');

    // UiInput specificity fix for link inputs (B-073 line 38 follow-up).
    expect(docsCss).toContain('.text-doc-bubble-link-form .ui-input.text-doc-bubble-link-input');
    expect(docsCss).toContain('.text-doc-bubble-link-form .ui-input.text-doc-bubble-link-input:focus-visible');
    expect(docsCss).toContain('.text-doc-link-sheet-form .ui-input.text-doc-link-sheet-input');
    expect(docsCss).toContain('.text-doc-link-sheet-form .ui-input.text-doc-link-sheet-input:focus-visible');
    expect(glassCss).toContain('.text-doc-bubble-link-form .ui-input.text-doc-bubble-link-input');
    expect(glassCss).toContain('.text-doc-link-sheet-form .ui-input.text-doc-link-sheet-input');
  });
});
