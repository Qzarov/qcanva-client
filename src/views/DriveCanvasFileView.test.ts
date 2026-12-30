// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { reactive } from 'vue';
import { driveApi, downloadDriveFile } from '../api/drive';
import { useI18n } from '../composables/useI18n';
import DriveCanvasFileView from './DriveCanvasFileView.vue';

const route = reactive({ params: { id: 'file' }, query: {} });
vi.mock('vue-router', async (actual) => ({
  ...await actual<typeof import('vue-router')>(), useRoute: () => route, useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('../api/drive', async (actual) => ({
  ...await actual<typeof import('../api/drive')>(),
  downloadDriveFile: vi.fn(),
  driveApi: { getFileMeta: vi.fn(), getDownloadLink: vi.fn() },
}));
const meta = {
  id: 'file', ownerId: 'owner', folderId: 'folder', name: 'Route.canvas', mime: 'application/json',
  hash: 'h', sizeBytes: 1024, updatedAt: '', createdAt: '', replicas: [], deletedAt: null,
};
const node = { id: 'a', type: 'text', x: -10, y: 0, width: 100, height: 100, text: 'Trip ![remote](https://example.org/a.png)' };
const mockFetch = vi.fn();
function mountView() {
  return mount(DriveCanvasFileView, { global: { stubs: { BackButton: true, ResourceLoader: true } } });
}
enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.stubEnv('VITE_JSON_CANVAS_PREVIEW_ENABLED', '1');
  route.params.id = 'file';
  useI18n().setLocale('ru');
  vi.clearAllMocks();
  vi.mocked(driveApi.getFileMeta).mockResolvedValue(meta);
  vi.mocked(driveApi.getDownloadLink).mockResolvedValue({ url: '/api/drive/files/file', expiresAt: '' });
  vi.stubGlobal('fetch', mockFetch);
  mockFetch.mockResolvedValue(new Response(JSON.stringify({ nodes: [node] })));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('Drive .canvas viewer', () => {
  it('does not contact Drive when the preview is disabled', async () => {
    vi.stubEnv('VITE_JSON_CANVAS_PREVIEW_ENABLED', undefined);
    const wrapper = mountView();
    await flushPromises();
    expect(driveApi.getFileMeta).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
    expect(wrapper.find('.canvas-viewport').exists()).toBe(false);
  });

  it('mounts the native camera only, without editing, embeds, import or writing', async () => {
    const wrapper = mountView();
    await flushPromises();
    expect(wrapper.get('.topbar-title-ro').text()).toBe(meta.name);
    expect(wrapper.get('.canvas-world').text()).toContain('Trip');
    expect(wrapper.get('.canvas-world').attributes('inert')).toBeDefined();
    expect(wrapper.find('.canvas-world img, .canvas-world a, input[type=file]').exists()).toBe(false);
    expect(wrapper.findAll('.canvas-controls button')).toHaveLength(3);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(downloadDriveFile).not.toHaveBeenCalled();
    const hotkey = new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, cancelable: true });
    window.dispatchEvent(hotkey);
    expect(hotkey.defaultPrevented).toBe(false);
    await wrapper.get('.canvas-viewport').trigger('dblclick');
    expect(wrapper.findAll('[data-node-id]')).toHaveLength(1);
    await wrapper.get('[data-canvas-download]').trigger('click');
    expect(downloadDriveFile).toHaveBeenCalledWith(meta.id, meta.name);
  });

  it.each([{ name: 'photo.jpg' }, { deletedAt: 'today' }, { id: 'other' }, { sizeBytes: 30_000_000 }])(
    'does not request bytes for mismatched or excessive file metadata %o', async patch => {
      vi.mocked(driveApi.getFileMeta).mockResolvedValue({ ...meta, ...patch });
      const wrapper = mountView();
      await flushPromises();
      expect(wrapper.find('.canvas-error').exists()).toBe(true);
      expect(driveApi.getDownloadLink).not.toHaveBeenCalled();
      expect(mockFetch).not.toHaveBeenCalled();
    },
  );

  it('refuses truncated, non-UTF8 and oversized responses even when metadata looks small', async () => {
    for (const response of [
      new Response('{}', { status: 206 }),
      new Response(new Uint8Array([0xff, 0x7b, 0x7d])),
      new Response('{}', { headers: { 'content-length': '11000000' } }),
      new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(10 * 1024 * 1024).fill(32));
          controller.enqueue(new TextEncoder().encode('{}'));
          controller.close();
        },
      })),
    ]) {
      mockFetch.mockResolvedValueOnce(response);
      const wrapper = mountView();
      await flushPromises();
      expect(wrapper.find('.canvas-world').exists()).toBe(false);
      expect(wrapper.find('.canvas-error').exists()).toBe(true);
      wrapper.unmount();
    }
  });

  it('keeps the original downloadable when the projection is invalid', async () => {
    mockFetch.mockResolvedValue(new Response('{'));
    const wrapper = mountView();
    await flushPromises();
    expect(wrapper.find('.canvas-world').exists()).toBe(false);
    expect(wrapper.find('.canvas-error').exists()).toBe(true);
    await wrapper.get('[data-canvas-download]').trigger('click');
    expect(downloadDriveFile).toHaveBeenCalledWith(meta.id, meta.name);
  });

  it('never reinstates the previous file while a new route is denied', async () => {
    let finish!: (r: Response) => void;
    mockFetch.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }));
    const wrapper = mountView();
    await flushPromises();
    vi.mocked(driveApi.getFileMeta).mockRejectedValueOnce(new Error('denied'));
    route.params.id = 'other';
    await flushPromises();
    finish(new Response(JSON.stringify({ nodes: [node] })));
    await flushPromises();
    expect(wrapper.find('.canvas-world').exists()).toBe(false);
    expect(wrapper.find('[data-canvas-download]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('Trip');
    expect(wrapper.text()).not.toContain('Route.canvas');
  });
});
