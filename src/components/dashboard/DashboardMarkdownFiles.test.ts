// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { textDocuments } from '../../api/client';
import { driveApi, type DriveItem } from '../../api/drive';
import { spacesApi } from '../../api/spaces';
import { yandexDisk } from '../../api/yandexDisk';
import { setShowFilesInTree } from '../../composables/useExplorerLayoutPrefs';
import { buildFolderExplorerTableRows } from '../../composables/useExplorerWorkspaceHelpers';
import { useI18n } from '../../composables/useI18n';
import type { MarkdownViewerItem } from '../../composables/useMarkdownFileSource';
import { resetYandexDiskStatus, useYandexDisk } from '../../composables/useYandexDisk';
import { fileInfo } from '../../dashboard/file-info';
import DriveItemRow from '../DriveItemRow.vue';
import DashboardFolderFiles from './DashboardFolderFiles.vue';
import DashboardResourceCard from './DashboardResourceCard.vue';
import DashboardSidebar from './DashboardSidebar.vue';
import DashboardSpace from './DashboardSpace.vue';
import DashboardYandexDisk from './DashboardYandexDisk.vue';
import ExplorerTableView from './ExplorerTableView.vue';

vi.mock('../../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/client')>();
  return {
    ...actual,
    textDocuments: {
      ...actual.textDocuments,
      getMarkdown: vi.fn().mockResolvedValue({ markdown: '---\nqspace_id: doc-sp-1\n---\n\nBody', revision: 1, title: 'Doc' }),
    },
  };
});

vi.mock('../../api/drive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/drive')>();
  return {
    ...actual,
    downloadDriveFile: vi.fn().mockResolvedValue('http://localhost:3001/api/drive/files/f-md?token=t'),
    driveApi: {
      ...actual.driveApi,
      getFolderItems: vi.fn(),
      getThumbLinks: vi.fn().mockResolvedValue({ links: {} }),
      getDownloadLink: vi.fn().mockResolvedValue({ url: '/api/drive/files/f-md?token=t', expiresAt: '' }),
    },
  };
});

vi.mock('../../api/spaces', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/spaces')>();
  return {
    ...actual,
    spacesApi: {
      ...actual.spacesApi,
      list: vi.fn().mockResolvedValue({ spaces: [] }),
      get: vi.fn(),
      feed: vi.fn(),
      feedTypes: vi.fn().mockResolvedValue({ types: [] }),
      yandexDownload: vi.fn().mockResolvedValue({ href: 'https://downloader.disk.yandex.ru/disk/notes.md' }),
    },
  };
});

vi.mock('../../api/yandexDisk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/yandexDisk')>();
  return {
    ...actual,
    downloadYandexLink: vi.fn(),
    yandexDisk: {
      ...actual.yandexDisk,
      status: vi.fn().mockResolvedValue({
        enabled: true,
        connected: true,
        reconnectRequired: false,
        login: 'me',
        displayName: 'Me',
      }),
      list: vi.fn(),
      downloadLink: vi.fn().mockResolvedValue({ href: 'https://downloader.disk.yandex.ru/disk/readme.md' }),
    },
  };
});

describe('.md files across DashboardFolderFiles, DashboardSpace, and DashboardYandexDisk', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useI18n().setLocale('ru');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('DashboardFolderFiles displays .md with document icon, emits open-markdown on click, and downloads from actions menu', async () => {
    const mdFile: DriveItem = {
      kind: 'file',
      id: 'f-md-1',
      name: 'Заметки.md',
      mime: 'text/markdown',
      sizeBytes: 512,
      sortDate: '2026-11-20T10:00:00Z',
      updatedAt: '2026-11-20T10:00:00Z',
      ownerId: 'u-1',
      folderId: 'folder-1',
    };
    const zipFile: DriveItem = {
      kind: 'file',
      id: 'f-zip-1',
      name: 'archive.zip',
      mime: 'application/zip',
      sizeBytes: 2048,
      sortDate: '2026-11-19T10:00:00Z',
      updatedAt: '2026-11-19T10:00:00Z',
      ownerId: 'u-1',
      folderId: 'folder-1',
    };

    vi.mocked(driveApi.getFolderItems).mockImplementation(async (_folderId, params) => {
      if (params?.slice === 'files') return { items: [mdFile, zipFile], nextCursor: null };
      return { items: [], nextCursor: null };
    });

    const wrapper = mount(DashboardFolderFiles, {
      props: { folderId: 'folder-1' },
      global: { stubs: { RouterLink: true } },
    });
    await flushPromises();

    const mdCard = wrapper.get('[data-folder-file="f-md-1"]');
    expect(mdCard.attributes('data-file-kind')).toBe('markdown');
    expect(mdCard.find('[data-file-type="md"]').exists()).toBe(true);
    expect(mdCard.get('.q-tile-text').text()).toBe('Заметки');

    await mdCard.trigger('click');
    expect(wrapper.emitted('open-markdown')).toBeUndefined();
    await mdCard.trigger('dblclick');
    expect(wrapper.emitted('open-markdown')?.[0]).toEqual([mdFile]);
    const { downloadDriveFile } = await import('../../api/drive');
    expect(downloadDriveFile).not.toHaveBeenCalled();

    await mdCard.get('[data-folder-file-menu="f-md-1"]').trigger('click');
    await mdCard.get('[data-action="download"]').trigger('click');
    await flushPromises();
    expect(downloadDriveFile).toHaveBeenCalledWith('f-md-1', 'Заметки.md');

    const zipCard = wrapper.get('[data-folder-file="f-zip-1"]');
    expect(zipCard.get('.q-tile-text').text()).toBe('archive');
    expect(zipCard.get('.q-tile-text').attributes('title')).toBe('archive.zip');

    await wrapper.setProps({ markdownOnly: true });
    expect(wrapper.findAll('[data-folder-file]')).toHaveLength(1);
    expect(wrapper.find('[data-folder-file="f-md-1"]').exists()).toBe(true);
  });

  it.each([undefined, '1'])('keeps JSON Canvas downloads and gates preview (%s)', async flag => {
    vi.stubEnv('VITE_JSON_CANVAS_PREVIEW_ENABLED', flag);
    const file: DriveItem = {
      kind: 'file', id: 'local-canvas', name: 'Route.CANVAS', mime: 'application/json',
      sizeBytes: 200, ownerId: 'user', folderId: 'folder-1',
      updatedAt: '2026-12-30T12:00:00Z', sortDate: '2026-12-30T12:00:00Z',
    };
    vi.mocked(driveApi.getFolderItems).mockResolvedValue({ items: [file], nextCursor: null });
    const wrapper = mount(DashboardFolderFiles, { props: { folderId: 'folder-1' }, global: { stubs: { RouterLink: true } } });
    await flushPromises();
    const card = wrapper.get('[data-folder-file="local-canvas"]');
    await card.trigger('dblclick');
    const { downloadDriveFile } = await import('../../api/drive');
    if (flag === '1') {
      expect(downloadDriveFile).not.toHaveBeenCalled();
      expect(wrapper.emitted('open-canvas-file')?.[0]).toEqual([file]);
      await card.get('[data-folder-file-menu="local-canvas"]').trigger('click');
      await card.get('[data-action="download"]').trigger('click');
    } else {
      expect(wrapper.emitted('open-canvas-file')).toBeUndefined();
      expect(card.find('[data-action="open"]').exists()).toBe(false);
    }
    expect(downloadDriveFile).toHaveBeenCalledWith(file.id, file.name);
    wrapper.unmount();
  });

  it('DashboardFolderFiles treats .qdoc as a normal file without import-qdoc action', async () => {
    const qdocFile: DriveItem = {
      kind: 'file',
      id: 'f-qdoc-1',
      name: 'Legacy Note.QDOC',
      mime: 'application/octet-stream',
      sizeBytes: 1024,
      sortDate: '2026-11-20T10:00:00Z',
      updatedAt: '2026-11-20T10:00:00Z',
      ownerId: 'u-1',
      folderId: 'folder-1',
    };
    vi.mocked(driveApi.getFolderItems).mockImplementation(async (_folderId, params) => {
      if (params?.slice === 'files') return { items: [qdocFile], nextCursor: null };
      return { items: [], nextCursor: null };
    });

    const wrapper = mount(DashboardFolderFiles, {
      props: { folderId: 'folder-1' },
      global: { stubs: { RouterLink: true } },
    });
    await flushPromises();

    const qdocCard = wrapper.get('[data-folder-file="f-qdoc-1"]');
    expect(qdocCard.get('.q-tile-text').text()).toBe('Legacy Note');
    await qdocCard.get('[data-folder-file-menu="f-qdoc-1"]').trigger('click');
    expect(qdocCard.find('[data-action="import-qdoc"]').exists()).toBe(false);
    const { downloadDriveFile } = await import('../../api/drive');
    await qdocCard.trigger('dblclick');
    expect(downloadDriveFile).toHaveBeenCalledWith('f-qdoc-1', 'Legacy Note.QDOC');
  });

  it('unifies .md type labels, text-document MD badges, and text-document Space downloads', async () => {
    const { t } = useI18n();
    const info = fileInfo({ name: 'Spec.md', size: 100, mime: 'text/markdown', modified: '2026-11-20T10:00:00Z' }, t, 'ru');
    expect(info.rows.find(([k]) => k === 'Тип')?.[1]).toBe('Документ');

    const tableRows = buildFolderExplorerTableRows(
      [],
      [{ type: 'text-document', id: 'doc-t-1', title: 'v1.2' }],
      [{ kind: 'file', id: 'f-t-1', name: 'Draft.md', mime: 'text/markdown', sizeBytes: 10, updatedAt: '2026-11-20T10:00:00Z', sortDate: '2026-11-20T10:00:00Z', ownerId: 'u-1', folderId: 'f-1' }],
      { sourceLabel: 'Q Space', t, selectionKey: (i) => `${i.type}:${i.id}` },
    );
    expect(tableRows[0]?.typeLabel).toBe('Документ');
    expect(tableRows[1]?.typeLabel).toBe('Документ');

    const table = mount(ExplorerTableView, {
      props: {
        rows: [
          { key: 'text-document:doc-t-1', id: 'doc-t-1', kind: 'text-document', name: 'v1.2', raw: {} },
          { key: 'drive-file:f-t-1', id: 'f-t-1', kind: 'file', name: 'Draft.md', raw: {} },
          { key: 'drive-file:f-t-2', id: 'f-t-2', kind: 'file', name: 'Report.pdf', raw: {} },
        ],
      },
    });
    const nameTexts = table.findAll('.exp-name-text').map((el) => el.text());
    expect(nameTexts).toEqual(['Draft', 'Report.pdf', 'v1.2']);
    expect(table.findAll('.exp-row')[0]?.text()).toContain('Документ');

    const resCard = mount(DashboardResourceCard, {
      props: {
        resource: { id: 'doc-card-1', title: 'Notes', updatedAt: '2026-11-20T10:00:00Z' },
        kind: 'text-document',
        titleFallback: 'Untitled',
        iconLabel: 'Документ',
        selectLabel: 'Выбрать',
        dateLabel: '20 нояб.',
        mobileDateLabel: '20 нояб.',
        menuId: 'doc-card-1',
      },
      global: { stubs: { ResourceThumb: true } },
    });
    // The tile has no extension badge: the type's icon says it.
    expect(resCard.find('.q-tile-kind [data-resource-kind="text-document"]').exists()).toBe(true);

    // Space download of a text-document calls textDocuments.getMarkdown and downloads .md blob
    vi.mocked(spacesApi.get).mockResolvedValue({
      id: 'space-dl-1',
      name: 'Docs',
      role: 'owner',
      owner: { id: 'u-1', name: 'Me', email: 'me@example.com' },
      members: [],
      sources: [],
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-20T00:00:00Z',
    });
    vi.mocked(spacesApi.feed).mockResolvedValue({
      items: [
        {
          key: 'q:text-document:doc-sp-1',
          sourceId: 'src-q',
          origin: 'qspace',
          kind: 'text-document',
          id: 'doc-sp-1',
          path: null,
          name: 'Doc',
          mime: null,
          mediaType: null,
          size: null,
          updatedAt: '2026-11-20T10:00:00Z',
          addedBy: { id: 'u-1', name: 'Me' },
          previewUrl: null,
        },
      ],
      offset: 0,
      limit: 60,
      nextOffset: null,
    });
    const downloadedBlobs: Blob[] = [];
    const downloadedNames: string[] = [];
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      downloadedBlobs.push(blob as Blob);
      return 'blob:http://localhost/space-doc-md';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloadedNames.push(this.download);
    });
    const spaceWrapper = mount(DashboardSpace, {
      props: { spaceId: 'space-dl-1', viewMode: 'grid', meId: 'u-1', folderOptions: [] },
    });
    await flushPromises();
    const docTile = spaceWrapper.get('[data-space-item="q:text-document:doc-sp-1"]');
    // The tile says what it is with the kind's icon, not with an «MD» badge.
    expect(docTile.find('.folder-file-ext').exists()).toBe(false);
    expect(docTile.find('.q-tile-kind [data-resource-kind="text-document"]').exists()).toBe(true);
    await docTile.get('[data-space-file-menu="q:text-document:doc-sp-1"]').trigger('click');
    await spaceWrapper.get('[data-explorer-context-menu] [data-ctx-action="download"]').trigger('click');
    await flushPromises();
    expect(textDocuments.getMarkdown).toHaveBeenCalledWith('doc-sp-1');
    expect(downloadedNames).toEqual(['Doc.md']);
    expect(downloadedBlobs).toHaveLength(1);
    const downloadedText = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(downloadedBlobs[0]!);
    });
    expect(downloadedText).toBe('---\nqspace_id: doc-sp-1\n---\n\nBody');
    clickSpy.mockRestore();
    createUrlSpy.mockRestore();
  });

  it('DashboardSpace displays .md files without extension, emits open-drive-markdown for own Q Space files, keeps open-markdown for others, and downloads from actions menu', async () => {
    vi.mocked(spacesApi.get).mockResolvedValue({
      id: 'space-1',
      name: 'Команда',
      role: 'owner',
      owner: { id: 'u-1', name: 'Me', email: 'me@example.com' },
      members: [],
      sources: [],
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-20T00:00:00Z',
    });
    vi.mocked(spacesApi.feed).mockResolvedValue({
      items: [
        {
          key: 'q:file:f-md-space',
          sourceId: 'src-q',
          origin: 'qspace',
          kind: 'file',
          id: 'f-md-space',
          path: null,
          name: 'План.md',
          mime: 'text/markdown',
          mediaType: null,
          size: 400,
          updatedAt: '2026-11-20T10:00:00Z',
          addedBy: { id: 'u-1', name: 'Me' },
          previewUrl: null,
        },
        {
          key: 'q:file:f-md-other',
          sourceId: 'src-q',
          origin: 'qspace',
          kind: 'file',
          id: 'f-md-other',
          path: null,
          name: 'Чужой.md',
          mime: 'text/markdown',
          mediaType: null,
          size: 200,
          updatedAt: '2026-11-20T09:00:00Z',
          owner: { id: 'u-2', name: 'Other' },
          addedBy: { id: 'u-2', name: 'Other' },
          previewUrl: null,
        },
        {
          key: 'y:file:y-md-space',
          sourceId: 'src-y',
          origin: 'yandex',
          kind: 'file',
          id: null,
          path: '/yandex-note.md',
          name: 'yandex-note.md',
          mime: 'text/markdown',
          mediaType: null,
          size: 180,
          updatedAt: '2026-11-20T08:00:00Z',
          owner: { id: 'u-1', name: 'Me' },
          addedBy: { id: 'u-1', name: 'Me' },
          previewUrl: null,
        },
      ],
      offset: 0,
      limit: 60,
      nextOffset: null,
    });

    const wrapper = mount(DashboardSpace, {
      props: {
        spaceId: 'space-1',
        viewMode: 'grid',
        meId: 'u-1',
        folderOptions: [],
      },
    });
    await flushPromises();

    const mdCard = wrapper.get('[data-space-item="q:file:f-md-space"]');
    expect(mdCard.attributes('data-file-kind')).toBe('markdown');
    expect(mdCard.find('[data-file-type="md"]').exists()).toBe(true);
    expect(mdCard.get('.folder-file-name').text()).toBe('План');

    await mdCard.trigger('click');
    expect(wrapper.emitted('open-drive-markdown')).toBeUndefined();
    expect(wrapper.emitted('open-markdown')).toBeUndefined();
    await mdCard.trigger('dblclick');
    const emittedOwn = wrapper.emitted('open-drive-markdown');
    expect(emittedOwn).toHaveLength(1);
    expect(emittedOwn?.[0]?.[0]).toEqual({
      id: 'f-md-space',
      name: 'План.md',
      updatedAt: '2026-11-20T10:00:00Z',
      folderId: null,
      ownerId: 'u-1',
      hash: null,
    });
    expect(wrapper.emitted('open-markdown')).toBeUndefined();

    await wrapper.get('[data-space-item="q:file:f-md-other"]').trigger('dblclick');
    await wrapper.get('[data-space-item="y:file:y-md-space"]').trigger('dblclick');
    const emittedFile = wrapper.emitted('open-markdown');
    expect(emittedFile).toHaveLength(2);
    expect((emittedFile?.[0]?.[0] as MarkdownViewerItem).name).toBe('Чужой.md');
    expect((emittedFile?.[1]?.[0] as MarkdownViewerItem).name).toBe('yandex-note.md');

    const { downloadDriveFile } = await import('../../api/drive');
    expect(downloadDriveFile).not.toHaveBeenCalled();

    await mdCard.get('[data-space-file-menu="q:file:f-md-space"]').trigger('click');
    await wrapper.get('[data-explorer-context-menu] [data-ctx-action="download"]').trigger('click');
    await flushPromises();
    expect(downloadDriveFile).toHaveBeenCalledWith('f-md-space', 'План.md');

    // Space table view renders Документ for .md files and hides extensions on files
    await wrapper.setProps({ viewMode: 'table' });
    const spaceRows = wrapper.findAll('.exp-row');
    expect(spaceRows.some((r) => r.text().includes('План') && r.text().includes('Документ'))).toBe(true);
  });

  it('DashboardYandexDisk displays .md files with document icon and emits open-markdown on click', async () => {
    localStorage.setItem('token', 'test-token');
    resetYandexDiskStatus();
    const mdItem = {
      path: '/readme.md',
      name: 'readme.md',
      type: 'file' as const,
      size: 256,
      mime: 'text/markdown',
      mediaType: 'document',
      md5: null,
      createdAt: '2026-11-20T10:00:00Z',
      modifiedAt: '2026-11-20T10:00:00Z',
      publicUrl: null,
      previewUrl: null,
    };
    vi.mocked(yandexDisk.list).mockResolvedValue({
      item: { ...mdItem, path: '/', name: 'Disk', type: 'dir' },
      items: [mdItem],
      total: 1,
      offset: 0,
      limit: 200,
    });
    await useYandexDisk().load(true);

    const wrapper = mount(DashboardYandexDisk, {
      props: { path: '/', viewMode: 'grid' },
    });
    await flushPromises();

    const mdCard = wrapper.get('[data-yandex-file="/readme.md"]');
    expect(mdCard.attributes('data-file-kind')).toBe('markdown');
    expect(mdCard.find('[data-file-type="md"]').exists()).toBe(true);
    expect(mdCard.get('.q-tile-text').text()).toBe('readme');

    await mdCard.trigger('click');
    expect(wrapper.emitted('open-markdown')).toBeUndefined();
    await mdCard.trigger('dblclick');
    expect(wrapper.emitted('open-markdown')?.[0]).toEqual([mdItem]);
    const { downloadYandexLink } = await import('../../api/yandexDisk');
    expect(downloadYandexLink).not.toHaveBeenCalled();

    await mdCard.get('[data-yandex-file-menu="/readme.md"]').trigger('click');
    await wrapper.get('[data-explorer-context-menu] [data-ctx-action="download"]').trigger('click');
    await flushPromises();
    expect(downloadYandexLink).toHaveBeenCalledWith('https://downloader.disk.yandex.ru/disk/readme.md', 'readme.md');

    await wrapper.setProps({ viewMode: 'table' });
    expect(wrapper.get('.exp-row').text()).toContain('Документ');
    localStorage.removeItem('token');
    resetYandexDiskStatus();
  });

  it('DashboardSidebar and DriveItemRow render .md files with the document icon', () => {
    setShowFilesInTree(true);
    const sidebar = mount(DashboardSidebar, {
      props: {
        activeSection: { kind: 'folder', folderId: 'f-1' },
        widthState: 'expanded',
        mobileOpen: false,
        folders: [
          {
            kind: 'folder',
            id: 'f-1',
            name: 'Docs',
            parentId: null,
            depth: 0,
            role: 'owner',
            technical: false,
            expanded: true,
            hasChildren: true,
            draggable: false,
            dropActive: false,
            reorderTarget: false,
          },
          {
            kind: 'file',
            key: 'f-1/drive-file:md-1',
            id: 'md-1',
            type: 'drive-file',
            title: 'Guide.md',
            folderId: 'f-1',
            depth: 1,
            fileKind: 'markdown',
          },
        ],
      },
      global: { stubs: { AccountMenu: true, LanguageToggle: true, RouterLink: true } },
    });
    const sidebarFile = sidebar.get('[data-sidebar-file="f-1/drive-file:md-1"]');
    expect(sidebarFile.find('[data-resource-kind="text-document"]').exists()).toBe(true);
    expect(sidebarFile.get('.tree-name').text()).toBe('Guide');
    setShowFilesInTree(false);

    const row = mount(DriveItemRow, {
      props: {
        item: {
          kind: 'file',
          id: 'md-row-1',
          name: 'Changelog.md',
          mime: 'text/markdown',
          sizeBytes: null as any,
          sortDate: '2026-11-20T10:00:00Z',
          updatedAt: '2026-11-20T10:00:00Z',
          ownerId: 'u-1',
          folderId: 'f-1',
        },
        menuActive: false,
        phoneActive: false,
        phonePathAvailable: false,
      },
    });
    expect(row.get('[data-drive-item="md-row-1"]').attributes('data-file-kind')).toBe('markdown');
    expect(row.find('[data-resource-kind="text-document"]').exists()).toBe(true);
    expect(row.get('.drive-row-name').text()).toBe('Changelog');
    expect(row.get('.drive-kind-pill').text()).toBe('Документ');
  });
});
