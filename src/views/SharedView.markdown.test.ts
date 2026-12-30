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

/** The explorer has tests of its own: here it only hands its files over. */
async function explorerStub(testid: string) {
  const { h } = await import('vue');
  return {
    __esModule: true,
    default: {
      props: ['linkShare'],
      emits: ['link-preview'],
      setup: (props: any, { emit }: any) => () => h('div', { 'data-testid': testid, 'data-token': props.linkShare.token }, (props.linkShare.items ?? []).map((item: any) => (
        h('div', { 'data-testid': 'shared-file-row' }, h('button', { class: 'sv-row-main', onClick: () => emit('link-preview', item, props.linkShare.items) }))
      ))),
    },
  };
}
vi.mock('../components/sharing/SharedLinkGuest.vue', () => explorerStub('shared-guest'));
vi.mock('./DashboardView.vue', () => explorerStub('shared-dashboard'));

import SharedView from './SharedView.vue';
import { useI18n } from '../composables/useI18n';

let wrapper: VueWrapper | null = null;
let openSpy: ReturnType<typeof vi.spyOn>;
let fetchSpy: ReturnType<typeof vi.spyOn>;

function mountSharedView() {
  wrapper = mount(SharedView, {
    global: {
      stubs: {
        RouterLink: {
          props: ['to'],
          template: '<a :href="typeof to === \'string\' ? to : to?.path"><slot /></a>',
        },
      },
    },
  });
  return wrapper;
}

/** The page loads the feed's code on demand. */
async function settle() {
  await vi.dynamicImportSettled();
  await flushPromises();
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
    await settle();

    const rows = w.findAll('[data-testid="shared-file-row"]');
    expect(rows).toHaveLength(2);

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
    await settle();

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
    await settle();

    await w.find('[data-testid="shared-file-row"] button.sv-row-main').trigger('click');
    await flushPromises();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(w.find('[data-testid="shared-lightbox"]').exists()).toBe(false);
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(String(openSpy.mock.calls[0]?.[0])).toContain('/s/share-md-1/download?fileId=md-big');
  });

  it('aborts pending fetch when switching files or closing, prevents stale overwrite and avoids window.open on close', async () => {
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
        { id: 'md-a', kind: 'file', name: 'first.md', mime: 'text/markdown', size: 120 },
        { id: 'md-b', kind: 'file', name: 'second.md', mime: 'text/markdown', size: 120 },
      ],
    });

    const signals: Array<AbortSignal | undefined> = [];
    let resolveFirst!: (res: Response) => void;
    let resolveSecond!: (res: Response) => void;

    fetchSpy
      .mockImplementationOnce((_url: RequestInfo | URL, init?: RequestInit) => {
        signals.push(init?.signal ?? undefined);
        return new Promise<Response>((resolve) => {
          resolveFirst = resolve;
        });
      })
      .mockImplementationOnce((_url: RequestInfo | URL, init?: RequestInit) => {
        signals.push(init?.signal ?? undefined);
        return new Promise<Response>((resolve) => {
          resolveSecond = resolve;
        });
      });

    const w = mountSharedView();
    await flushPromises();
    await settle();

    const rows = w.findAll('[data-testid="shared-file-row"]');
    await rows[0]!.find('button.sv-row-main').trigger('click');
    await flushPromises();
    expect(signals[0]?.aborted).toBe(false);

    // Switch to next file via lightbox next arrow while first fetch is still pending
    await w.find('.sv-lightbox-next').trigger('click');
    await flushPromises();
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);

    // Resolve second first, then resolve stale first -> stale response must NOT overwrite
    resolveSecond(new Response('# Second Doc', { status: 200, headers: { 'Content-Type': 'text/markdown' } }));
    await flushPromises();
    expect(w.find('[data-testid="shared-markdown-content"] h1').text()).toBe('Second Doc');

    resolveFirst(new Response('# Stale First Doc', { status: 200, headers: { 'Content-Type': 'text/markdown' } }));
    await flushPromises();
    expect(w.find('[data-testid="shared-markdown-content"] h1').text()).toBe('Second Doc');

    // Now test closing while a fetch is pending: must abort and NOT call window.open
    let rejectThird!: (err: unknown) => void;
    let thirdSignal: AbortSignal | undefined;
    fetchSpy.mockImplementationOnce((_url: RequestInfo | URL, init?: RequestInit) => {
      thirdSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        rejectThird = reject;
      });
    });

    await w.find('[data-testid="shared-lightbox-close"]').trigger('click');
    await flushPromises();
    await rows[0]!.find('button.sv-row-main').trigger('click');
    await flushPromises();
    expect(thirdSignal?.aborted).toBe(false);

    await w.find('[data-testid="shared-lightbox-close"]').trigger('click');
    await flushPromises();
    expect(thirdSignal?.aborted).toBe(true);
    rejectThird(new DOMException('Aborted', 'AbortError'));
    await flushPromises();
    expect(openSpy).not.toHaveBeenCalled();
  });

  it('falls back to download when size is undefined and streamed body or Content-Length exceeds 2 MB', async () => {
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
        { id: 'md-cl', kind: 'file', name: 'cl-big.md', mime: 'text/markdown' },
        { id: 'md-stream', kind: 'file', name: 'stream-big.md', mime: 'text/markdown' },
      ],
    });

    // 1) Content-Length > 2 MB should reject before reading body
    const clResponse = new Response('# hi', {
      status: 200,
      headers: {
        'Content-Type': 'text/markdown',
        'Content-Length': String(2 * 1024 * 1024 + 10),
      },
    });
    const textSpy = vi.spyOn(clResponse, 'text');
    const getReaderSpy = clResponse.body ? vi.spyOn(clResponse.body, 'getReader') : null;
    fetchSpy.mockResolvedValueOnce(clResponse);

    // 2) No Content-Length, streamed body > 2 MB -> aborts stream and falls back
    let streamSignal: AbortSignal | undefined;
    fetchSpy.mockImplementationOnce(async (_url: RequestInfo | URL, init?: RequestInit) => {
      streamSignal = init?.signal ?? undefined;
      const chunk = new Uint8Array(1024 * 1024).fill(65); // 1 MB of 'A'
      let sent = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sent >= 3) {
            controller.close();
            return;
          }
          sent += 1;
          controller.enqueue(chunk);
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/markdown' },
      });
    });

    const w = mountSharedView();
    await flushPromises();
    await settle();
    const rows = w.findAll('[data-testid="shared-file-row"]');

    // Click Content-Length > 2 MB item
    await rows[0]!.find('button.sv-row-main').trigger('click');
    await flushPromises();
    expect(w.find('[data-testid="shared-lightbox"]').exists()).toBe(false);
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(String(openSpy.mock.calls[0]?.[0])).toContain('fileId=md-cl');
    expect(textSpy).not.toHaveBeenCalled();
    expect(getReaderSpy).not.toHaveBeenCalled();

    // Click streamed > 2 MB item
    await rows[1]!.find('button.sv-row-main').trigger('click');
    await flushPromises();
    expect(streamSignal?.aborted).toBe(true);
    expect(w.find('[data-testid="shared-lightbox"]').exists()).toBe(false);
    expect(openSpy).toHaveBeenCalledTimes(2);
    expect(String(openSpy.mock.calls[1]?.[0])).toContain('fileId=md-stream');
  });

  it('sends credentials and Bearer token only for hub URLs, and omits them with no-referrer for third-party URLs', async () => {
    localStorage.setItem('token', 'jwt-secret-123');
    try {
      getPublicMock.mockResolvedValue({
        locked: null,
        token: 'share-md-1',
        targetType: 'folder',
        targetId: 'fld-1',
        title: 'Заметки',
        role: 'viewer',
        viewHint: 'files',
        expiresAt: null,
        authRequired: true,
        downloadUrl: '/api/s/share-md-1/download',
        items: [
          {
            id: 'md-hub',
            kind: 'file',
            name: 'hub.md',
            mime: 'text/markdown',
            size: 64,
            downloadUrl: '/api/s/share-md-1/download?fileId=md-hub',
          },
          {
            id: 'md-ext',
            kind: 'file',
            name: 'yandex.md',
            mime: 'text/markdown',
            size: 64,
            downloadUrl: 'https://downloader.disk.yandex.ru/disk/public-file.md',
          },
        ],
      });

      fetchSpy.mockImplementation(async () =>
        new Response('# OK', { status: 200, headers: { 'Content-Type': 'text/markdown' } }),
      );

      const w = mountSharedView();
      await flushPromises();
      await settle();
      const rows = w.findAll('[data-testid="shared-file-row"]');

      // Hub URL
      await rows[0]!.find('button.sv-row-main').trigger('click');
      await flushPromises();
      const hubInit = fetchSpy.mock.calls[0]?.[1] as RequestInit | undefined;
      expect(hubInit?.credentials).toBe('include');
      expect((hubInit?.headers as Record<string, string> | undefined)?.Authorization).toBe('Bearer jwt-secret-123');

      await w.find('[data-testid="shared-lightbox-close"]').trigger('click');
      await flushPromises();

      // Third-party URL
      await rows[1]!.find('button.sv-row-main').trigger('click');
      await flushPromises();
      const extInit = fetchSpy.mock.calls[1]?.[1] as RequestInit | undefined;
      expect(extInit?.credentials).toBe('omit');
      expect(extInit?.referrerPolicy).toBe('no-referrer');
      expect((extInit?.headers as Record<string, string> | undefined)?.Authorization).toBeUndefined();
    } finally {
      localStorage.removeItem('token');
    }
  });

  it('rejects non-text Content-Type responses and falls back to download', async () => {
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
        { id: 'md-html', kind: 'file', name: 'tricky.md', size: 128 },
        { id: 'md-zip', kind: 'file', name: 'archive.md', size: 128 },
      ],
    });

    fetchSpy
      .mockResolvedValueOnce(new Response('<html><body>not md</body></html>', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }))
      .mockResolvedValueOnce(new Response('PK...', { status: 200, headers: { 'Content-Type': 'application/zip' } }));

    const w = mountSharedView();
    await flushPromises();
    await settle();
    const rows = w.findAll('[data-testid="shared-file-row"]');

    await rows[0]!.find('button.sv-row-main').trigger('click');
    await flushPromises();
    expect(w.find('[data-testid="shared-lightbox"]').exists()).toBe(false);
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(String(openSpy.mock.calls[0]?.[0])).toContain('fileId=md-html');

    await rows[1]!.find('button.sv-row-main').trigger('click');
    await flushPromises();
    expect(w.find('[data-testid="shared-lightbox"]').exists()).toBe(false);
    expect(openSpy).toHaveBeenCalledTimes(2);
    expect(String(openSpy.mock.calls[1]?.[0])).toContain('fileId=md-zip');
  });

  it('renders inline read-only markdown preview for a single-file .md share while keeping download', async () => {
    getPublicMock.mockResolvedValue({
      locked: null,
      token: 'share-md-1',
      targetType: 'file',
      targetId: 'md-single',
      title: 'readme.md',
      role: 'viewer',
      viewHint: 'files',
      expiresAt: null,
      authRequired: false,
      downloadUrl: '/api/s/share-md-1/download',
      file: {
        id: 'md-single',
        kind: 'file',
        name: 'readme.md',
        mime: 'text/markdown',
        size: 128,
      },
    });

    fetchSpy.mockResolvedValueOnce(
      new Response('# Single File Heading\n\n- Alpha\n- Beta', {
        status: 200,
        headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
      }),
    );

    const w = mountSharedView();
    await flushPromises();
    await settle();

    expect(w.find('[data-testid="shared-single-file"]').exists()).toBe(true);
    const singleMd = w.find('[data-testid="shared-single-markdown"]');
    expect(singleMd.exists()).toBe(true);
    expect(singleMd.find('h1').text()).toBe('Single File Heading');
    expect(singleMd.findAll('li').map((li) => li.text())).toEqual(['Alpha', 'Beta']);
    expect(w.find('.sv-single-meta a[download]').exists()).toBe(true);
    expect(openSpy).not.toHaveBeenCalled();
  });

  it('resolves relative Markdown and Obsidian images via /s/:token/relative-asset inside Q Disk and Yandex shared folders (T-048 7A)', async () => {
    getPublicMock.mockResolvedValue({
      locked: null,
      token: 'share-md-1',
      targetType: 'folder',
      targetId: 'fld-1',
      title: 'Notes',
      role: 'viewer',
      viewHint: 'files',
      expiresAt: null,
      authRequired: false,
      downloadUrl: '/api/s/share-md-1/download',
      items: [
        {
          id: 'md-qdisk',
          origin: 'qspace',
          kind: 'file',
          name: 'qdisk.md',
          mime: 'text/markdown',
          size: 256,
        },
        {
          id: 'yd-opaque',
          origin: 'yandex',
          kind: 'file',
          name: 'yandex.md',
          subPath: 'sub/yandex.md',
          mime: 'text/markdown',
          size: 256,
        },
      ],
    });

    const mdBody = [
      '# Shared Note',
      '',
      '![Фото](attachments/фото.jpg)',
      '',
      '![[diagram.png|640]]',
      '',
      '![](../secret.png)',
      '',
      '![](attachments/xss.svg)',
    ].join('\n');

    fetchSpy.mockImplementation(async () =>
      new Response(mdBody, {
        status: 200,
        headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
      }),
    );

    const w = mountSharedView();
    await flushPromises();
    await settle();
    const rows = w.findAll('[data-testid="shared-file-row"]');

    // Q Disk .md -> fromFileId
    await rows[0]!.find('button.sv-row-main').trigger('click');
    await flushPromises();
    const qImgs = w.find('[data-testid="shared-markdown-content"]').findAll('img');
    expect(qImgs).toHaveLength(4);
    expect(qImgs[0]!.attributes('src')).toBe(
      'http://localhost:3001/api/s/share-md-1/relative-asset?path=attachments%2F%D1%84%D0%BE%D1%82%D0%BE.jpg&fromFileId=md-qdisk',
    );
    expect(qImgs[1]!.attributes('src')).toBe(
      'http://localhost:3001/api/s/share-md-1/relative-asset?path=diagram.png&fromFileId=md-qdisk',
    );
    expect(qImgs[1]!.attributes('width')).toBe('640');
    expect(qImgs[2]!.attributes('src')).toBeUndefined();
    expect(qImgs[3]!.attributes('src')).toBeUndefined();

    // Close and open Yandex .md -> fromPath
    await w.find('[data-testid="shared-lightbox-close"]').trigger('click');
    await flushPromises();
    await rows[1]!.find('button.sv-row-main').trigger('click');
    await flushPromises();
    const yImgs = w.find('[data-testid="shared-markdown-content"]').findAll('img');
    expect(yImgs[0]!.attributes('src')).toBe(
      'http://localhost:3001/api/s/share-md-1/relative-asset?path=attachments%2F%D1%84%D0%BE%D1%82%D0%BE.jpg&fromPath=sub%2Fyandex.md',
    );
    expect(yImgs[1]!.attributes('src')).toBe(
      'http://localhost:3001/api/s/share-md-1/relative-asset?path=diagram.png&fromPath=sub%2Fyandex.md',
    );
  });

  it('prefers sourceId + itemId (and preserves sourceId with fromPath) for Space Yandex .md items even when path/subPath is also present', async () => {
    getPublicMock.mockResolvedValue({
      locked: null,
      token: 'share-space-1',
      targetType: 'space',
      targetId: 'sp-1',
      title: 'Shared Space',
      role: 'viewer',
      viewHint: 'files',
      expiresAt: null,
      authRequired: false,
      downloadUrl: '/api/s/share-space-1/download',
      items: [
        {
          id: 'src-uuid-1:item-opaque-1',
          origin: 'yandex',
          kind: 'file',
          name: 'note-with-both.md',
          path: 'sub/note-with-both.md',
          subPath: 'sub/note-with-both.md',
          downloadUrl: '/api/s/share-space-1/yandex/download?sourceId=src-uuid-1&itemId=item-opaque-1',
          mime: 'text/markdown',
          size: 128,
        },
        {
          id: 'src-uuid-2:only-path',
          origin: 'yandex',
          kind: 'file',
          name: 'note-with-source-path.md',
          subPath: 'docs/note-with-source-path.md',
          downloadUrl: '/api/s/share-space-1/yandex/download?sourceId=src-uuid-2',
          mime: 'text/markdown',
          size: 128,
        },
      ],
    });
    mockRoute.params.token = 'share-space-1';

    fetchSpy.mockImplementation(async () =>
      new Response('![](attachments/pic.png)\n\n![[shot.webp]]', {
        status: 200,
        headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
      }),
    );

    const w = mountSharedView();
    await flushPromises();
    await settle();
    const rows = w.findAll('[data-testid="shared-file-row"]');

    // Item with sourceId + itemId AND subPath/path -> must pass sourceId & itemId (not bare fromPath)
    await rows[0]!.find('button.sv-row-main').trigger('click');
    await flushPromises();
    const imgs1 = w.find('[data-testid="shared-markdown-content"]').findAll('img');
    expect(imgs1[0]!.attributes('src')).toBe(
      'http://localhost:3001/api/s/share-space-1/relative-asset?path=attachments%2Fpic.png&sourceId=src-uuid-1&itemId=item-opaque-1',
    );
    expect(imgs1[1]!.attributes('src')).toBe(
      'http://localhost:3001/api/s/share-space-1/relative-asset?path=shot.webp&sourceId=src-uuid-1&itemId=item-opaque-1',
    );

    // Item with sourceId + subPath (no itemId) -> must pass sourceId + fromPath
    await w.find('[data-testid="shared-lightbox-close"]').trigger('click');
    await flushPromises();
    await rows[1]!.find('button.sv-row-main').trigger('click');
    await flushPromises();
    const imgs2 = w.find('[data-testid="shared-markdown-content"]').findAll('img');
    expect(imgs2[0]!.attributes('src')).toBe(
      'http://localhost:3001/api/s/share-space-1/relative-asset?path=attachments%2Fpic.png&fromPath=docs%2Fnote-with-source-path.md&sourceId=src-uuid-2',
    );
  });

  it('strips relative image src on single-file .md shares (no folder access)', async () => {
    getPublicMock.mockResolvedValue({
      locked: null,
      token: 'share-md-1',
      targetType: 'file',
      targetId: 'md-single',
      title: 'single.md',
      role: 'viewer',
      viewHint: 'files',
      expiresAt: null,
      authRequired: false,
      downloadUrl: '/api/s/share-md-1/download',
      file: {
        id: 'md-single',
        kind: 'file',
        name: 'single.md',
        mime: 'text/markdown',
        size: 128,
      },
    });

    fetchSpy.mockResolvedValueOnce(
      new Response('![](attachments/pic.png)\n\n![[other.jpg]]\n\n![](https://cdn.example/ext.png)', {
        status: 200,
        headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
      }),
    );

    const w = mountSharedView();
    await flushPromises();
    await settle();

    const imgs = w.find('[data-testid="shared-single-markdown"]').findAll('img');
    expect(imgs).toHaveLength(3);
    expect(imgs[0]!.attributes('src')).toBeUndefined();
    expect(imgs[1]!.attributes('src')).toBeUndefined();
    expect(imgs[2]!.attributes('src')).toBe('https://cdn.example/ext.png');
  });

  it('does not restore an old shared folder after switching links', async () => {
    let finish!: (value: unknown) => void;
    getPublicMock.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce({ locked: null, token: 'new', targetType: 'folder', targetId: 'new-folder', items: [] });
    const w = mountSharedView();
    mockRoute.params.token = 'new';
    await settle();
    finish({ locked: null, token: 'old', targetType: 'folder', targetId: 'old-folder', items: [{ name: 'old.md' }] });
    await settle();
    expect(w.get('[data-token]').attributes('data-token')).toBe('new');
    expect(w.find('[data-testid="shared-file-row"]').exists()).toBe(false);
  });
});
