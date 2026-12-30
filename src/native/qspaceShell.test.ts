// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const getPlatform = vi.hoisted(() => vi.fn(() => 'web'));
const convertFileSrc = vi.hoisted(() =>
  vi.fn((path: string) => `https://localhost/_capacitor_file_${path}`),
);
const sharedListeners = vi.hoisted(() => new Set<(payload: any) => void>());
const removeListenerMock = vi.hoisted(() => vi.fn(async () => {}));

const plugin = vi.hoisted(() => ({
  haptic: vi.fn(async () => ({ triggered: true })),
  setSystemBars: vi.fn(async () => undefined),
  getPendingSharedFiles: vi.fn(async () => ({ files: [] as SharedIncomingFile[], skippedCount: 0 })),
  clearSharedFiles: vi.fn(async () => ({ cleared: 0 })),
  addListener: vi.fn(async (_eventName: string, listener: (payload: any) => void) => {
    sharedListeners.add(listener);
    return {
      remove: async () => {
        sharedListeners.delete(listener);
        await removeListenerMock();
      },
    };
  }),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform, convertFileSrc },
  registerPlugin: vi.fn(() => plugin),
}));

import {
  _resetNativeShellStateForTests,
  clearSharedFiles,
  computeLightSystemBars,
  createSharedFilesUploadCoordinator,
  HAPTIC_EVENT_NAME,
  HAPTIC_MIN_INTERVAL_MS,
  initNativeShell,
  readSharedFileAsWebFile,
  triggerHaptic,
  type SharedIncomingFile,
} from './qspaceShell';

function mockReducedMotion(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? matches : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
}

async function flushMicrotasks() {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  sharedListeners.clear();
  _resetNativeShellStateForTests();
  getPlatform.mockReturnValue('web');
  mockReducedMotion(false);
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.palette;
  delete document.documentElement.dataset.viewerFullscreen;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('qspaceShell haptics', () => {
  it('is a safe no-op on web/desktop', () => {
    triggerHaptic('tick');
    const dispose = initNativeShell();
    window.dispatchEvent(new CustomEvent(HAPTIC_EVENT_NAME, { detail: { kind: 'confirm' } }));
    dispose();

    expect(plugin.haptic).not.toHaveBeenCalled();
    expect(plugin.setSystemBars).not.toHaveBeenCalled();
  });

  it('respects 18ms rate limit and prefers-reduced-motion on Android', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T12:00:00.000Z'));
    getPlatform.mockReturnValue('android');

    triggerHaptic('tick');
    triggerHaptic('selection'); // within 18ms -> suppressed
    expect(plugin.haptic).toHaveBeenCalledTimes(1);
    expect(plugin.haptic).toHaveBeenCalledWith({ kind: 'tick' });

    vi.advanceTimersByTime(HAPTIC_MIN_INTERVAL_MS - 1);
    triggerHaptic('confirm'); // still 17ms -> suppressed
    expect(plugin.haptic).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    triggerHaptic('confirm'); // 18ms -> allowed
    expect(plugin.haptic).toHaveBeenCalledTimes(2);
    expect(plugin.haptic).toHaveBeenLastCalledWith({ kind: 'confirm' });

    // Reduced motion suppresses all haptics
    mockReducedMotion(true);
    vi.advanceTimersByTime(100);
    triggerHaptic('longPress');
    expect(plugin.haptic).toHaveBeenCalledTimes(2);
  });

  it('listens to global qspace:haptic CustomEvent and cleans up on dispose', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T12:00:00.000Z'));
    getPlatform.mockReturnValue('android');

    const dispose = initNativeShell();
    window.dispatchEvent(new CustomEvent(HAPTIC_EVENT_NAME, { detail: { kind: 'longPress' } }));
    expect(plugin.haptic).toHaveBeenCalledWith({ kind: 'longPress' });

    // Ignores unknown haptic kinds
    vi.advanceTimersByTime(50);
    window.dispatchEvent(new CustomEvent(HAPTIC_EVENT_NAME, { detail: { kind: 'invalid' } }));
    expect(plugin.haptic).toHaveBeenCalledTimes(1);

    dispose();
    vi.advanceTimersByTime(50);
    window.dispatchEvent(new CustomEvent(HAPTIC_EVENT_NAME, { detail: { kind: 'tick' } }));
    expect(plugin.haptic).toHaveBeenCalledTimes(1);
  });
});

describe('qspaceShell system bars', () => {
  it('computes lightBars from data-theme and data-viewer-fullscreen', () => {
    const root = document.documentElement;
    root.dataset.theme = 'dark';
    expect(computeLightSystemBars(root)).toBe(false);

    root.dataset.theme = 'light';
    expect(computeLightSystemBars(root)).toBe(true);

    root.dataset.viewerFullscreen = '1';
    expect(computeLightSystemBars(root)).toBe(false);

    delete root.dataset.viewerFullscreen;
    expect(computeLightSystemBars(root)).toBe(true);
  });

  it('syncs system bars on init and reacts to MutationObserver changes', async () => {
    getPlatform.mockReturnValue('android');
    const root = document.documentElement;
    root.dataset.theme = 'light';
    root.dataset.palette = 'emerald';

    const dispose = initNativeShell();
    expect(plugin.setSystemBars).toHaveBeenCalledWith({ lightBars: true, backgroundColor: '#e4eae5' });

    // Opening fullscreen PhotoViewer switches icons to light-on-dark
    root.dataset.viewerFullscreen = '1';
    await flushMicrotasks();
    expect(plugin.setSystemBars).toHaveBeenLastCalledWith({ lightBars: false, backgroundColor: '#1f2128' });

    // Closing fullscreen restores dark-on-light icons
    delete root.dataset.viewerFullscreen;
    await flushMicrotasks();
    expect(plugin.setSystemBars).toHaveBeenLastCalledWith({ lightBars: true, backgroundColor: '#e4eae5' });

    // Switching palette updates background color even without polarity change
    root.dataset.palette = 'twilight';
    await flushMicrotasks();
    expect(plugin.setSystemBars).toHaveBeenLastCalledWith({ lightBars: true, backgroundColor: '#e4e6ee' });

    // Switching app theme to dark uses dark twilight page color
    root.dataset.theme = 'dark';
    await flushMicrotasks();
    expect(plugin.setSystemBars).toHaveBeenLastCalledWith({ lightBars: false, backgroundColor: '#0e1326' });
    expect(plugin.setSystemBars).toHaveBeenCalledTimes(5);

    dispose();
    root.dataset.theme = 'light';
    await flushMicrotasks();
    expect(plugin.setSystemBars).toHaveBeenCalledTimes(5);
  });
});

describe('qspaceShell shared files receiver & upload coordinator', () => {
  const sampleItem: SharedIncomingFile = {
    id: 'share-1',
    name: 'Фото.jpg',
    mimeType: 'image/jpeg',
    size: 4096,
    path: '/data/user/0/pro.qzarov.qcanva/cache/shared_incoming/share-1_photo.jpg',
  };

  it('reads staged cache file via Capacitor.convertFileSrc as a Web File', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      blob: async () => new Blob(['jpeg-bytes'], { type: 'image/jpeg' }),
    })) as unknown as typeof fetch;

    const file = await readSharedFileAsWebFile(sampleItem, fetchMock);
    expect(convertFileSrc).toHaveBeenCalledWith(sampleItem.path);
    expect(fetchMock).toHaveBeenCalledWith(`https://localhost/_capacitor_file_${sampleItem.path}`);
    expect(file.name).toBe('Фото.jpg');
    expect(file.type).toBe('image/jpeg');
    expect(file.size).toBe(10);
  });

  it('deduplicates shared files across getPendingSharedFiles and sharedFilesReceived', async () => {
    getPlatform.mockReturnValue('android');
    plugin.getPendingSharedFiles.mockResolvedValueOnce({
      files: [sampleItem],
      skippedCount: 0,
    });

    const received: SharedIncomingFile[] = [];
    const dispose = initNativeShell({
      onSharedFiles: (payload) => {
        received.push(...payload.files);
      },
    });

    await flushMicrotasks();
    expect(received).toHaveLength(1);
    expect(received[0]?.id).toBe('share-1');

    // Re-emitting same id over event listener must be ignored
    for (const listener of sharedListeners) {
      listener({ files: [sampleItem], skippedCount: 0 });
    }
    expect(received).toHaveLength(1);

    // A new id is delivered
    const secondItem: SharedIncomingFile = { ...sampleItem, id: 'share-2', name: 'doc.pdf' };
    for (const listener of sharedListeners) {
      listener({ files: [secondItem], skippedCount: 0 });
    }
    expect(received).toHaveLength(2);

    dispose();
    await flushMicrotasks();
    expect(removeListenerMock).toHaveBeenCalledTimes(1);
  });

  it('uploads shared files into root when authenticated and clears native cache', async () => {
    const startTask = vi.fn(() => 'task-1');
    const updateTask = vi.fn();
    const completeTask = vi.fn();
    const failTask = vi.fn();
    const showToast = vi.fn();
    const clearFiles = vi.fn(async () => {});
    const haptic = vi.fn();
    const uploadFile = vi.fn((_folderId: string, _file: File, onProgress?: (p: number) => void) => {
      onProgress?.(50);
      return {
        promise: Promise.resolve({ items: [{ id: 'item-1' }] } as any),
        abort: vi.fn(),
      };
    });

    const coordinator = createSharedFilesUploadCoordinator({
      isAuthenticated: () => true,
      uploadFile,
      readFile: async (item) => new File(['abc'], item.name, { type: item.mimeType }),
      clearFiles,
      journal: { startTask, updateTask, completeTask, failTask },
      showToast,
      getLocale: () => 'ru',
      haptic,
    });

    coordinator.enqueue({ files: [sampleItem], skippedCount: 0 });
    await flushMicrotasks();

    expect(uploadFile).toHaveBeenCalledTimes(1);
    expect(uploadFile.mock.calls[0]?.[0]).toBe('root');
    expect(uploadFile.mock.calls[0]?.[1]?.name).toBe('Фото.jpg');
    expect(startTask).toHaveBeenCalledWith(expect.objectContaining({ kind: 'upload', title: 'Фото.jpg' }));
    expect(updateTask).toHaveBeenCalledWith('task-1', expect.objectContaining({ progress: 50 }));
    expect(completeTask).toHaveBeenCalledTimes(1);
    expect(failTask).not.toHaveBeenCalled();
    expect(clearFiles).toHaveBeenCalledWith(['share-1']);
    expect(haptic).toHaveBeenCalledWith('confirm');
    expect(showToast).toHaveBeenCalledWith('Файл загружен в Q Space', 'success');
  });

  it('holds shared files pending while unauthenticated and flushes after login', async () => {
    let loggedIn = false;
    const clearFiles = vi.fn(async () => {});
    const showToast = vi.fn();
    const uploadFile = vi.fn(() => ({
      promise: Promise.resolve({ items: [] } as any),
      abort: vi.fn(),
    }));

    const coordinator = createSharedFilesUploadCoordinator({
      isAuthenticated: () => loggedIn,
      uploadFile,
      readFile: async (item) => new File(['abc'], item.name, { type: item.mimeType }),
      clearFiles,
      journal: {
        startTask: () => 'task-1',
        updateTask: vi.fn(),
        completeTask: vi.fn(),
        failTask: vi.fn(),
      },
      showToast,
      getLocale: () => 'ru',
      haptic: vi.fn(),
    });

    coordinator.enqueue({ files: [sampleItem], skippedCount: 0 });
    await flushMicrotasks();

    expect(uploadFile).not.toHaveBeenCalled();
    expect(clearFiles).not.toHaveBeenCalled();
    expect(coordinator.getPendingCount()).toBe(1);
    expect(showToast).toHaveBeenCalledWith(
      expect.stringContaining('Войдите в аккаунт'),
      'info',
      4500,
    );

    // User logs in -> flushPending uploads the held file and clears cache
    loggedIn = true;
    coordinator.flushPending();
    await flushMicrotasks();

    expect(uploadFile).toHaveBeenCalledTimes(1);
    expect(clearFiles).toHaveBeenCalledWith(['share-1']);
    expect(coordinator.getPendingCount()).toBe(0);
  });

  it('keeps a share the hub is too busy for, and sends it again only when asked', async () => {
    const busy = Object.assign(new Error('Q Hub занят'), { status: 503, body: { code: 'hub_drop_in_progress' } });
    const clearFiles = vi.fn(async () => {});
    const failTask = vi.fn();
    const removeTask = vi.fn();
    const uploadFile = vi.fn(() => ({ promise: Promise.resolve({ items: [] }), abort: vi.fn() }))
      .mockImplementationOnce(() => ({ promise: Promise.reject(busy), abort: vi.fn() }));
    const coordinator = createSharedFilesUploadCoordinator({
      isAuthenticated: () => true,
      uploadFile,
      readFile: async (item) => new File(['abc'], item.name, { type: item.mimeType }),
      clearFiles,
      journal: { startTask: () => 'task-1', updateTask: vi.fn(), completeTask: vi.fn(), failTask, removeTask },
      showToast: vi.fn(),
      getLocale: () => 'ru',
      haptic: vi.fn(),
    });

    coordinator.enqueue({ files: [sampleItem], skippedCount: 0 });
    await flushMicrotasks();
    expect(failTask).toHaveBeenCalledWith('task-1', 'Q Hub занят', expect.any(Function));
    expect(clearFiles).not.toHaveBeenCalled();

    // No loop: neither a later flush nor a redelivery of the same file sends it by itself.
    coordinator.flushPending();
    coordinator.enqueue({ files: [sampleItem], skippedCount: 0 });
    await flushMicrotasks();
    expect(uploadFile).toHaveBeenCalledTimes(1);

    const retry = failTask.mock.calls[0]![2] as () => void;
    retry();
    retry();
    await flushMicrotasks();
    expect(uploadFile).toHaveBeenCalledTimes(2);
    expect(removeTask).toHaveBeenCalledWith('task-1');
    expect(clearFiles).toHaveBeenCalledWith(['share-1']);
  });

  it('calls native clearSharedFiles only on Android', async () => {
    await clearSharedFiles(['a']);
    expect(plugin.clearSharedFiles).not.toHaveBeenCalled();

    getPlatform.mockReturnValue('android');
    await clearSharedFiles(['a']);
    expect(plugin.clearSharedFiles).toHaveBeenCalledWith({ ids: ['a'] });
  });
});
