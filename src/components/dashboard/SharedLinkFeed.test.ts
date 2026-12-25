// @vitest-environment jsdom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getPublicMock, createRequestMock, pushMock } = vi.hoisted(() => ({ getPublicMock: vi.fn(), createRequestMock: vi.fn(), pushMock: vi.fn() }));
vi.mock('vue-router', () => ({ useRouter: () => ({ push: pushMock }), useRoute: () => ({ query: {} }) }));
vi.mock('../../api/shares', async (original) => {
  const actual = await original<typeof import('../../api/shares')>();
  return { ...actual, sharesApi: { ...actual.sharesApi, getPublic: getPublicMock } };
});
vi.mock('../../api/client', async (original) => ({
  ...(await original<typeof import('../../api/client')>()),
  accessRequests: { create: createRequestMock },
}));
vi.mock('../../desktop/DesktopStorageMenuItem.vue', () => ({ default: { render: () => null } }));
vi.mock('./DashboardMediaViewer.vue', () => ({ default: { name: 'DashboardMediaViewer', props: ['items', 'start'], render: () => null } }));

import SharedLinkFeed from './SharedLinkFeed.vue';
import type { FeedFacetsBinding } from './feedFacets';
import { resetExplorerLayoutPrefs, setSpacesLayout, useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { useI18n } from '../../composables/useI18n';

const file = (id: string, over: Record<string, unknown> = {}) => ({ id, kind: 'file', name: `${id}.jpg`, mime: 'image/jpeg', updatedAt: '2026-12-20T10:00:00Z', size: 10, previewUrl: `/api/s/tok/file/${id}`, ...over });
const dir = (id: string) => ({ id, kind: 'folder', name: `Папка ${id}` });
const viewer = { isOwner: false, saved: false, inSharedWithMe: false, mountId: null, albumIds: [], role: null, requested: null };
const share = (over: Record<string, unknown> = {}) => ({
  locked: null, token: 'tok', targetType: 'folder', targetId: 'F', title: 'Поход', role: 'viewer', viewHint: 'files', expiresAt: null, authRequired: false,
  downloadUrl: '/api/s/tok/download', owner: { name: 'Вера' }, folders: [dir('d1')], items: [file('top')], viewerState: viewer, ...over,
});
const levels: Record<string, unknown> = {
  d1: { folders: [dir('d2')], items: [file('in1'), file('note', { name: 'note.md', mime: 'text/markdown', previewUrl: null })] },
  d2: { folders: [], items: [file('deep')] },
};

let wrapper: VueWrapper | null = null;
let slot: HTMLElement;
async function open(over: Record<string, unknown> = {}, props: Record<string, unknown> = {}) {
  wrapper = mount(SharedLinkFeed as never, {
    props: { share: share(over), query: '', guest: false, actionsTo: slot, ...props } as never,
    attachTo: document.body,
    global: { stubs: { RouterLink: { props: ['to'], template: '<a :href="typeof to === \'string\' ? to : to.path + \'?next=\' + to.query.next"><slot /></a>' } } },
  });
  await flushPromises();
  return wrapper;
}
const names = (w: VueWrapper) => w.findAll('[data-testid="shared-item"]').map((el) => el.attributes('data-tree-node'));
const tile = (w: VueWrapper, key: string) => w.get(`[data-tree-node="${key}"]`);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetExplorerLayoutPrefs(true);
  useI18n().setLocale('ru');
  slot = document.createElement('div');
  document.body.append(slot);
  getPublicMock.mockImplementation(async (_token: string, at: { subFolderId?: string }) => share({ folders: [], items: [], ...(levels[at.subFolderId!] as object) }));
  createRequestMock.mockResolvedValue({});
});
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.replaceChildren(); });

// «Папки» remember the open folder per history entry, and a test file shares one entry.
afterEach(() => { window.history.replaceState(null, ''); window.sessionStorage.clear(); });

describe('SharedLinkFeed', () => {
  it('shows tiles by default, every file of the nested folders at once in «Лента»', async () => {
    const w = await open();
    expect(w.find('[data-feed-tree-tiles]').exists()).toBe(true);
    expect(names(w).sort()).toEqual(['link:deep', 'link:in1', 'link:note', 'link:top']);
    expect(w.get('[data-link-info]').text()).toContain('От Вера');
    expect(w.get('[data-link-info]').text()).toContain('4 объекта');
  });

  it('goes folder by folder in «Папки», and turns into a table with the other switch', async () => {
    setSpacesLayout('tree');
    const w = await open();
    expect(names(w).sort()).toEqual(['link-folder:d1', 'link:top']);
    await tile(w, 'link-folder:d1').trigger('dblclick');
    await flushPromises();
    expect(names(w).sort()).toEqual(['link-folder:d2', 'link:in1', 'link:note']);
    useExplorerLayoutPrefs().setViewMode('table');
    await flushPromises();
    expect(w.find('[data-feed-tree-tiles]').exists()).toBe(false);
    expect(w.find('[data-tree-node="link-folder:d1"]').exists()).toBe(true);
  });

  it('asks each folder of the link once', async () => {
    setSpacesLayout('tree');
    const w = await open();
    await tile(w, 'link-folder:d1').trigger('dblclick');
    await flushPromises();
    expect(getPublicMock.mock.calls.map(([, at]) => at)).toEqual([{ subFolderId: 'd1' }, { subFolderId: 'd2' }]);
  });

  it('does not walk a Yandex Disk folder until its files are asked for at once', async () => {
    setSpacesLayout('tree');
    const w = await open({ targetType: 'yandex_ref', folders: [{ kind: 'yandex-folder', name: 'A', subPath: 'A' }], items: [] });
    expect(getPublicMock).not.toHaveBeenCalled();
    expect(slot.querySelector('[data-link-ask]')).toBeNull();
    setSpacesLayout('feed');
    await flushPromises();
    expect(getPublicMock).toHaveBeenCalledWith('tok', { subPath: 'A' });
    expect(w.exists()).toBe(true);
  });

  it('finds a file by name in any folder and narrows by type', async () => {
    setSpacesLayout('tree');
    const w = await open();
    await w.setProps({ query: 'deep' } as never);
    expect(names(w)).toEqual(['link:deep']);
    await w.setProps({ query: '' } as never);
    const binding = w.emitted('facets')!.slice(-1)[0]![0] as FeedFacetsBinding;
    expect(binding.groups[0]!.options.map((one) => one.count)).toEqual([4]);
  });

  it('opens photos in the viewer in the order on screen, other files on the page, documents by the link', async () => {
    const w = await open({ items: [file('top'), { id: 'doc', kind: 'text-document', name: 'План' }] });
    await tile(w, 'link:in1').trigger('dblclick');
    const props = w.getComponent({ name: 'DashboardMediaViewer' }).props() as { items: { name: string }[]; start: number };
    expect(props.items.map((one) => one.name)).toEqual(['deep.jpg', 'in1.jpg', 'top.jpg']);
    expect(props.start).toBe(1);
    await tile(w, 'link:note').trigger('dblclick');
    expect((w.emitted('preview')![0] as [{ id: string }, unknown[]])[0].id).toBe('note');
    expect((w.emitted('preview')![0] as [unknown, unknown[]])[1]).toHaveLength(1);
    await tile(w, 'link:doc').trigger('dblclick');
    expect(pushMock).toHaveBeenCalledWith({ path: '/docs/doc', query: { st: 'tok' } });
  });

  it('asks the owner for editing once', async () => {
    const w = await open();
    const ask = () => slot.querySelector<HTMLButtonElement>('[data-link-ask]')!;
    expect(ask().textContent).toContain('Попросить доступ');
    ask().click();
    await flushPromises();
    expect(document.querySelector('[data-access-request-role]')).toBeNull();
    document.querySelector<HTMLButtonElement>('[data-access-request-submit]')!.click();
    await flushPromises();
    expect(createRequestMock).toHaveBeenCalledWith({ resourceType: 'folder', resourceId: 'F', requestedRole: 'edit' });
    expect(ask().textContent).toContain('Запрос отправлен');
    expect(ask().disabled).toBe(true);
    expect(w.exists()).toBe(true);
  });

  it.each([
    ['a request already waits', { requested: 'edit' }, 'Запрос отправлен'],
    ['they may edit', { role: 'editor' }, null],
    ['it is their own', { isOwner: true, role: 'owner' }, null],
  ])('knows when %s', async (_name, state, label) => {
    await open({ viewerState: { ...viewer, ...state } });
    expect(slot.querySelector('[data-link-ask]')?.textContent?.trim() ?? null).toBe(label);
  });

  it.each(['owner', 'editor', 'contributor'])('takes %s from the link to the folder itself, where files can be added', async (role) => {
    await open({ viewerState: { ...viewer, isOwner: role === 'owner', role } });
    expect(slot.querySelector('[data-link-own]')).not.toBeNull();
  });

  it('offers a guest to sign in and come back, and nothing that needs an account', async () => {
    await open({ viewerState: undefined }, { guest: true });
    expect(slot.querySelector('[data-link-sign-in]')!.getAttribute('href')).toBe('/login?next=/s/tok');
    expect(slot.querySelector('[data-link-ask]')).toBeNull();
    expect(slot.querySelector('[data-testid="shared-download-btn"]')!.getAttribute('href')).toContain('/s/tok/download');
  });

  it('says when a folder did not answer, and asks for it again', async () => {
    getPublicMock.mockRejectedValueOnce(new Error('offline'));
    const w = await open();
    expect(names(w)).toEqual(['link:top']);
    await w.get('[data-link-retry]').trigger('click');
    await flushPromises();
    expect(names(w).sort()).toEqual(['link:deep', 'link:in1', 'link:note', 'link:top']);
    expect(w.find('[data-link-retry]').exists()).toBe(false);
  });

  it('stops reading folders once the page is left', async () => {
    let answer!: (value: unknown) => void;
    getPublicMock.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    const w = await open();
    w.unmount();
    wrapper = null;
    answer(share({ folders: [dir('d2')], items: [] }));
    await flushPromises();
    expect(getPublicMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the selection of the dashboard around it', async () => {
    const w = await open({}, { selectedKeys: ['link:top'] });
    expect(tile(w, 'link:top').attributes('data-selected')).toBe('true');
    await tile(w, 'link:in1').trigger('click');
    expect(w.emitted('update:selectedKeys')!.slice(-1)[0]).toEqual([['link:in1']]);
  });

  it('says so when there are too many folders to show every file', async () => {
    const many = Array.from({ length: 70 }, (_, i) => dir(`m${i}`));
    const w = await open({ folders: many });
    expect(getPublicMock.mock.calls.length).toBe(60);
    expect(w.text()).toContain('показаны не все файлы');
  });
});
