// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { reactive } from 'vue';

const { getPublicMock, unlockMock, pushMock } = vi.hoisted(() => ({
  getPublicMock: vi.fn(),
  unlockMock: vi.fn(),
  pushMock: vi.fn(),
}));

const mockRoute = reactive({
  params: { token: 'share-md-1' },
  query: {} as Record<string, string>,
  fullPath: '/s/share-md-1',
});

vi.mock('vue-router', () => ({
  useRoute: () => mockRoute,
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('../api/shares', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/shares')>();
  return {
    ...actual,
    sharesApi: {
      ...actual.sharesApi,
      getPublic: getPublicMock,
      unlock: unlockMock,
    },
  };
});

import SharedView from './SharedView.vue';
import { useI18n } from '../composables/useI18n';

let wrapper: VueWrapper | null = null;
let openSpy: ReturnType<typeof vi.spyOn>;
let fetchSpy: ReturnType<typeof vi.spyOn>;

function mountSharedView() {
  wrapper = mount(SharedView, {
    global: {
      stubs: {
        ThemeMenu: true,
        RouterLink: {
          props: ['to'],
          template: '<a :href="typeof to === \'string\' ? to : to?.path"><slot /></a>',
        },
      },
    },
  });
  return wrapper;
}

describe('SharedView markdown preview (B-072)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRoute.params.token = 'share-md-1';
    useI18n().setLocale('ru');
    openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    openSpy.mockRestore();
    fetchSpy.mockRestore();
  });

  it('opens notes.md in a read-only sanitized viewer instead of downloading, and closes on Escape / close button', async () => {
    getPublicMock.mockResolvedValue({
      locked: null,
      token: 'share-md-1',
      targetType: 'folder',
      targetId: 'fld-1',
      title: 'Заметки',
      role: 'viewer',
      viewHint: 'files',
      expiresAt: null,
      authRequired: false,
      downloadUrl: '/api/s/share-md-1/download',
      items: [
        {
          id: 'md-1',
          kind: 'file',
          name: 'notes.md',
          mime: 'text/markdown',
          size: 512,
        },
        {
          id: 'md-2',
          kind: 'file',
          name: 'guide.markdown',
          mime: 'application/octet-stream',
          size: 256,
        },
      ],
    });

    const markdownBody = [
      '# Meeting Notes',
      '',
      '- First item',
      '- Second item',
      '',
      '<script>window.__xss = true;</script>',
    ].join('\n');

    fetchSpy.mockImplementation(async () =>
      new Response(markdownBody, {
        status: 200,
        headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
      }),
    );

    const w = mountSharedView();
    await flushPromises();

    const rows = w.findAll('[data-testid="shared-file-row"]');
    expect(rows).toHaveLength(2);

    // Download action on the row remains intact
    const rowDownload = rows[0]!.find('a.sv-row-action');
    expect(rowDownload.exists()).toBe(true);
    expect(rowDownload.attributes('href')).toContain('/s/share-md-1/download?fileId=md-1');

    // Click notes.md row
    await rows[0]!.find('button.sv-row-main').trigger('click');
    await flushPromises();

    expect(openSpy).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('/s/share-md-1/download?fileId=md-1');

    const viewer = w.find('[data-testid="shared-markdown-viewer"]');
    expect(viewer.exists()).toBe(true);
    const content = w.find('[data-testid="shared-markdown-content"]');
    expect(content.exists()).toBe(true);
    expect(content.find('h1').text()).toBe('Meeting Notes');
    const items = content.findAll('li').map((li) => li.text());
    expect(items).toEqual(['First item', 'Second item']);
    expect(content.find('script').exists()).toBe(false);

    // Close via Escape
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flushPromises();
    expect(w.find('[data-testid="shared-lightbox"]').exists()).toBe(false);

    // Click guide.markdown row and close via close button
    await rows[1]!.find('button.sv-row-main').trigger('click');
    await flushPromises();
    expect(openSpy).not.toHaveBeenCalled();
    expect(w.find('[data-testid="shared-markdown-viewer"]').exists()).toBe(true);
    await w.find('[data-testid="shared-lightbox-close"]').trigger('click');
    expect(w.find('[data-testid="shared-lightbox"]').exists()).toBe(false);
  });

  it('falls back to download when fetching markdown text fails', async () => {
    getPublicMock.mockResolvedValue({
      locked: null,
      token: 'share-md-1',
      targetType: 'folder',
      targetId: 'fld-1',
      title: 'Заметки',
      role: 'viewer',
      viewHint: 'files',
      expiresAt: null,
      authRequired: false,
      downloadUrl: '/api/s/share-md-1/download',
      items: [
        {
          id: 'md-err',
          kind: 'file',
          name: 'broken.md',
          mime: 'text/markdown',
          size: 128,
        },
      ],
    });

    fetchSpy.mockResolvedValue(new Response('Server error', { status: 500 }));

    const w = mountSharedView();
    await flushPromises();

    await w.find('[data-testid="shared-file-row"] button.sv-row-main').trigger('click');
    await flushPromises();

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(w.find('[data-testid="shared-lightbox"]').exists()).toBe(false);
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(String(openSpy.mock.calls[0]?.[0])).toContain('/s/share-md-1/download?fileId=md-err');
  });

  it('falls back to download without fetching when markdown file is larger than 2 MB', async () => {
    getPublicMock.mockResolvedValue({
      locked: null,
      token: 'share-md-1',
      targetType: 'folder',
      targetId: 'fld-1',
      title: 'Заметки',
      role: 'viewer',
      viewHint: 'files',
      expiresAt: null,
      authRequired: false,
      downloadUrl: '/api/s/share-md-1/download',
      items: [
        {
          id: 'md-big',
          kind: 'file',
          name: 'huge.md',
          mime: 'text/markdown',
          size: 2 * 1024 * 1024 + 1,
        },
      ],
    });

    const w = mountSharedView();
    await flushPromises();

    await w.find('[data-testid="shared-file-row"] button.sv-row-main').trigger('click');
    await flushPromises();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(w.find('[data-testid="shared-lightbox"]').exists()).toBe(false);
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(String(openSpy.mock.calls[0]?.[0])).toContain('/s/share-md-1/download?fileId=md-big');
  });
});
