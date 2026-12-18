// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useCanvasKeyboardShortcuts } from './useCanvasKeyboardShortcuts';

const key = (value: string, extra: Partial<KeyboardEventInit> = {}) => new KeyboardEvent('keydown', { key: value, ...extra });

describe('useCanvasKeyboardShortcuts', () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  it('routes editing shortcuts and keeps text fields native', () => {
    const calls = {
      undo: vi.fn(), redo: vi.fn(), copy: vi.fn(), paste: vi.fn(), duplicate: vi.fn(),
      selectAll: vi.fn(), clear: vi.fn(), delete: vi.fn(),
    };
    const inputTarget = {} as EventTarget;
    const controller = useCanvasKeyboardShortcuts({
      rulerActive: () => false,
      isEditableTarget: (target) => target === inputTarget,
      isAddMenuOpen: () => false,
      closeAddMenu: vi.fn(),
      isDrawingActive: () => false,
      cancelDrawing: vi.fn(),
      undo: calls.undo,
      redo: calls.redo,
      copySelection: calls.copy,
      pasteSelection: calls.paste,
      duplicateSelection: calls.duplicate,
      canCopy: () => true,
      canPaste: () => true,
      canDuplicate: () => true,
      selectAll: calls.selectAll,
      clearSelection: calls.clear,
      isEditing: () => false,
      deleteSelection: calls.delete,
      canDelete: () => true,
    });

    controller.onKeyDown(key('z', { ctrlKey: true }));
    controller.onKeyDown(key('z', { ctrlKey: true, shiftKey: true }));
    controller.onKeyDown(key('c', { ctrlKey: true }));
    controller.onKeyDown(key('v', { ctrlKey: true }));
    controller.onKeyDown(key('d', { ctrlKey: true }));
    controller.onKeyDown(key('a', { ctrlKey: true }));
    controller.onKeyDown(key('Delete'));
    expect(calls.undo).toHaveBeenCalledOnce();
    expect(calls.redo).toHaveBeenCalledOnce();
    expect(calls.copy).toHaveBeenCalledOnce();
    expect(calls.paste).toHaveBeenCalledOnce();
    expect(calls.duplicate).toHaveBeenCalledOnce();
    expect(calls.selectAll).toHaveBeenCalledOnce();
    expect(calls.delete).toHaveBeenCalledOnce();

    vi.stubEnv('VITE_QSPACE_LAYOUT_SHORTCUTS_ENABLED', '1');
    controller.onKeyDown(key('Я', { code: 'KeyZ', ctrlKey: true }));
    controller.onKeyDown(key('Я', { code: 'KeyZ', metaKey: true, shiftKey: true }));
    expect(calls.undo).toHaveBeenCalledTimes(2);
    expect(calls.redo).toHaveBeenCalledTimes(2);
    controller.onKeyDown(key('м', { ctrlKey: true, shiftKey: true, code: 'KeyV' }));
    controller.onKeyDown(key('м', { ctrlKey: true, altKey: true, code: 'KeyV' }));
    expect(calls.paste).toHaveBeenCalledOnce();
    controller.onKeyDown(key('м', { ctrlKey: true, code: 'KeyV' }));
    expect(calls.paste).toHaveBeenCalledTimes(2);

    const inputEvent = key('с', { ctrlKey: true, code: 'KeyC' });
    Object.defineProperty(inputEvent, 'target', { value: inputTarget });
    controller.onKeyDown(inputEvent);
    expect(calls.copy).toHaveBeenCalledOnce();
  });

  it('prioritizes menu and drawing Escape handling', () => {
    const closeMenu = vi.fn();
    const cancelDrawing = vi.fn();
    let menuOpen = true;
    let drawing = false;
    const controller = useCanvasKeyboardShortcuts({
      rulerActive: () => false,
      isEditableTarget: () => false,
      isAddMenuOpen: () => menuOpen,
      closeAddMenu: () => { menuOpen = false; closeMenu(); },
      isDrawingActive: () => drawing,
      cancelDrawing: () => { drawing = false; cancelDrawing(); },
      undo: vi.fn(), redo: vi.fn(), copySelection: vi.fn(), pasteSelection: vi.fn(), duplicateSelection: vi.fn(),
      canCopy: () => false, canPaste: () => false, canDuplicate: () => false,
      selectAll: vi.fn(), clearSelection: vi.fn(), isEditing: () => false, deleteSelection: vi.fn(), canDelete: () => false,
    });
    controller.onKeyDown(key('Escape'));
    expect(closeMenu).toHaveBeenCalledOnce();
    drawing = true;
    controller.onKeyDown(key('Escape'));
    expect(cancelDrawing).toHaveBeenCalledOnce();
  });
});
