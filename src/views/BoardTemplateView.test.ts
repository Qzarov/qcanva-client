// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils';
import { computed, reactive, ref } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { interactiveTemplates, textDocuments } from '../api/client';
import { useI18n } from '../composables/useI18n';
import BoardTemplateView from './BoardTemplateView.vue';

const connect = vi.fn();
const disconnect = vi.fn();
const sendOperation = vi.fn();
const requestSnapshot = vi.fn();
const socketState = {
  data: ref<any>(null),
  role: ref<any>(null),
  participants: ref<any[]>([]),
  revision: ref(0),
  pendingCount: ref(0),
  syncStatus: ref<any>('idle'),
};
const routeState = vi.hoisted(() => ({
  params: null as { id: string } | null,
  query: {} as Record<string, unknown>,
}));

const routerPush = vi.hoisted(() => vi.fn());

vi.mock('vue-router', () => {
  return {
    // Stable WITHIN a test, fresh BETWEEN tests — the way the real `useRoute`
    // behaves. This used to build a new reactive `params` on every call, so it
    // only worked while something happened to call `useRoute()` exactly once:
    // a second caller replaced the object the component was already watching,
    // and a later `routeState.params.id = ...` mutated an object nobody was
    // subscribed to. Sharing one object forever is the opposite trap, because
    // these tests never unmount: components from earlier tests keep watching
    // it and answer a route change by consuming this test's queued mock
    // values. `beforeEach` therefore hands out a fresh object per test.
    useRoute: () => ({ params: routeState.params, query: routeState.query }),
    useRouter: () => ({ push: routerPush }),
  };
});

const sharesMocks = vi.hoisted(() => ({
  getState: vi.fn(),
  addGrant: vi.fn(),
  removeGrant: vi.fn(),
}));

vi.mock('../api/shares', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/shares')>();
  return {
    ...actual,
    sharesApi: {
      ...actual.sharesApi,
      getState: sharesMocks.getState,
      addGrant: sharesMocks.addGrant,
      removeGrant: sharesMocks.removeGrant,
    },
  };
});

const isAuthenticatedMock = vi.hoisted(() => vi.fn(() => true));

vi.mock('../api/client', () => ({
  isAuthenticated: isAuthenticatedMock,
  uploadImage: vi.fn(),
  contacts: { list: vi.fn().mockResolvedValue({ contacts: [] }) },
  textDocuments: { list: vi.fn().mockResolvedValue({ documents: [] }), get: vi.fn().mockRejectedValue(new Error('no access')) },
  interactiveTemplates: {
    get: vi.fn(),
    update: vi.fn(),
    permissions: vi.fn(),
    share: vi.fn(),
    revoke: vi.fn(),
  },
}));

vi.mock('../composables/useBoardSocket', () => ({
  useBoardSocket: () => ({
    ...socketState,
    pendingCount: computed(() => socketState.pendingCount.value),
    connect,
    disconnect,
    sendOperation,
    requestSnapshot,
  }),
}));

vi.mock('../components/AccountMenu.vue', () => ({
  default: { name: 'AccountMenu', template: '<div />' },
}));

describe('BoardTemplateView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    socketState.data.value = null;
    socketState.role.value = null;
    socketState.participants.value = [];
    socketState.revision.value = 0;
    socketState.pendingCount.value = 0;
    socketState.syncStatus.value = 'idle';
    routeState.query = {};
    routeState.params = reactive({ id: 'template-1' });
    vi.mocked(interactiveTemplates.permissions).mockResolvedValue([]);
  });

  it('returns to the originating canvas from the Back button', async () => {
    routeState.query = { fromCanvas: 'canvas-77' };
    vi.mocked(interactiveTemplates.get).mockResolvedValue({
      id: 'template-1', title: 'Команда', templateType: 'trello-board', data: {}, createdAt: '', updatedAt: '',
    });
    requestSnapshot.mockResolvedValue(null);

    const wrapper = mount(BoardTemplateView, {
      global: {
        stubs: {
          RouterLink: {
            name: 'RouterLink',
            props: ['to'],
            template: '<a><slot /></a>',
          },
        },
      },
    });
    await flushPromises();

    const back = wrapper.getComponent({ name: 'RouterLink' });
    expect(back.props('to')).toBe('/canvas/canvas-77');
    // The label follows the chosen locale. It used to be a hardcoded Russian
    // string for every user, which is what these assertions were pinning.
    const { t, setLocale } = useI18n();
    expect(back.text()).toBe(`← ${t('backToCanvas')}`);
    setLocale('ru');
    await flushPromises();
    expect(back.text()).toBe('← Назад к канвасу');
    setLocale('en');
    await flushPromises();
    expect(back.text()).toBe('← Back to canvas');
  });

  it('returns to the dashboard Recent view from the Back button, regardless of the template\'s own folder', async () => {
    vi.mocked(interactiveTemplates.get).mockResolvedValue({
      id: 'template-1', title: 'Команда', templateType: 'trello-board', folderId: 'folder-4', data: {}, createdAt: '', updatedAt: '',
    });
    requestSnapshot.mockResolvedValue(null);

    const wrapper = mount(BoardTemplateView, {
      global: {
        stubs: {
          RouterLink: {
            name: 'RouterLink',
            props: ['to'],
            template: '<a><slot /></a>',
          },
        },
      },
    });
    await flushPromises();

    const back = wrapper.getComponent({ name: 'RouterLink' });
    expect(back.props('to')).toEqual({ name: 'dashboard' });
    // Locale-following is proved in the test above; asserting through `t`
    // here keeps this case from re-pinning one language.
    expect(back.text()).toBe(`← ${useI18n().t('back')}`);
  });

  it('loads and connects the collaborative editor for a board template', async () => {
    vi.mocked(interactiveTemplates.get).mockResolvedValue({
      id: 'template-1', title: 'Команда', templateType: 'trello-board', data: {}, createdAt: '', updatedAt: '',
    });
    requestSnapshot.mockImplementation(async () => {
      socketState.data.value = { version: 1, columns: [], cards: [], labels: [] };
      socketState.role.value = 'edit';
      socketState.participants.value = [
        { userId: 'owner', name: 'Owner' },
        { userId: 'unassigned-editor', name: 'Unassigned Editor' },
      ];
      socketState.syncStatus.value = 'synced';
      return socketState.data.value;
    });

    const wrapper = mount(BoardTemplateView, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await flushPromises();

    expect(requestSnapshot).toHaveBeenCalledOnce();
    expect(connect).toHaveBeenCalledOnce();
    expect(interactiveTemplates.permissions).not.toHaveBeenCalled();
    expect(wrapper.find('[data-testid="board-editor"]').exists()).toBe(true);
    expect(wrapper.getComponent({ name: 'BoardEditor' }).props('participants')).toEqual([
      { userId: 'owner', name: 'Owner' },
      { userId: 'unassigned-editor', name: 'Unassigned Editor' },
    ]);

    wrapper.getComponent({ name: 'BoardEditor' }).vm.$emit('operation', { type: 'column-add', column: { id: 'new', title: 'Новая', position: 0 } });
    expect(sendOperation).toHaveBeenCalledWith({ type: 'column-add', column: { id: 'new', title: 'Новая', position: 0 } });
  });

  it('keeps the existing D&D template editor supported', async () => {
    vi.mocked(interactiveTemplates.get).mockResolvedValue({
      id: 'template-1', title: 'Лира', templateType: 'dnd-character', data: {}, createdAt: '', updatedAt: '',
    });

    const wrapper = mount(BoardTemplateView, {
      global: {
        stubs: {
          InteractiveTemplateView: { template: '<div data-testid="dnd-template-editor" />' },
          RouterLink: { template: '<a><slot /></a>' },
        },
      },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="dnd-template-editor"]').exists()).toBe(true);
    expect(requestSnapshot).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it('delegates wishlist templates without starting board socket or snapshot', async () => {
    vi.mocked(interactiveTemplates.get).mockResolvedValue({
      id: 'template-1', title: 'ДР', templateType: 'wishlist', data: {}, createdAt: '', updatedAt: '',
    });

    const wrapper = mount(BoardTemplateView, {
      global: {
        stubs: {
          WishlistTemplateView: { template: '<div data-testid="wishlist-template-editor" />' },
          RouterLink: { template: '<a><slot /></a>' },
        },
      },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="wishlist-template-editor"]').exists()).toBe(true);
    expect(requestSnapshot).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it('loads participants and exposes access management only for the owner', async () => {
    vi.mocked(interactiveTemplates.get).mockResolvedValue({
      id: 'template-1', title: 'Команда', templateType: 'trello-board', data: {}, createdAt: '', updatedAt: '',
    });
    vi.mocked(interactiveTemplates.permissions).mockResolvedValue([
      { userId: 'user-2', email: 'reader@example.com', name: 'Reader', role: 'read' },
    ]);
    requestSnapshot.mockImplementation(async () => {
      socketState.data.value = { version: 1, columns: [], cards: [], labels: [] };
      socketState.role.value = 'owner';
      socketState.syncStatus.value = 'synced';
      return socketState.data.value;
    });

    sharesMocks.getState.mockResolvedValue({
      targetType: 'interactive-template',
      targetId: 'template-1',
      title: 'Команда',
      link: null,
      grants: [
        { id: 'g-1', userId: 'user-2', email: 'reader@example.com', name: 'Reader', role: 'viewer' },
      ],
      capabilities: {
        canEditLink: false,
        canListInPublic: false,
        canCustomSlug: false,
        canNativeYandex: false,
        canSaveAsAlbum: false,
        grantRoles: ['viewer', 'editor'],
      },
    });
    sharesMocks.addGrant.mockResolvedValue({
      id: 'g-2',
      userId: 'user-3',
      email: 'editor@example.com',
      name: null,
      role: 'editor',
    });
    sharesMocks.removeGrant.mockResolvedValue({ ok: true });

    const wrapper = mount(BoardTemplateView, {
      global: { stubs: { Teleport: true, RouterLink: { template: '<a><slot /></a>' } } },
    });
    await flushPromises();

    expect(interactiveTemplates.permissions).toHaveBeenCalledWith('template-1');
    expect(wrapper.getComponent({ name: 'BoardEditor' }).props('participants')).toEqual([
      { userId: 'user-2', name: 'Reader' },
    ]);
    await wrapper.getComponent({ name: 'BoardEditor' }).vm.$emit('manage-access');
    await flushPromises();
    expect(wrapper.find('[data-testid="unified-share-panel"]').exists()).toBe(true);

    await wrapper.get('#usp-grant-email').setValue('editor@example.com');
    await wrapper.get('[data-testid="usp-grant-role"]').setValue('editor');
    await wrapper.get('.usp-grant-form').trigger('submit');
    await flushPromises();
    expect(sharesMocks.addGrant).toHaveBeenCalledWith(expect.objectContaining({
      targetType: 'interactive-template',
      targetId: 'template-1',
      email: 'editor@example.com',
      role: 'editor',
    }));

    await wrapper.get('[data-grant-user="user-2"] [data-testid="usp-grant-remove"]').trigger('click');
    await flushPromises();
    expect(sharesMocks.removeGrant).toHaveBeenCalledWith({
      targetType: 'interactive-template',
      targetId: 'template-1',
      userId: 'user-2',
    });
  });

  it('shows a non-disclosing access error when the board is forbidden', async () => {
    vi.mocked(interactiveTemplates.get).mockResolvedValue({
      id: 'template-1', title: 'Команда', templateType: 'trello-board', data: {}, createdAt: '', updatedAt: '',
    });
    requestSnapshot.mockImplementation(async () => {
      socketState.syncStatus.value = 'forbidden';
      return null;
    });

    const wrapper = mount(BoardTemplateView, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    expect(wrapper.find('.resource-loader').exists()).toBe(true);
    await flushPromises();
    expect(wrapper.find('.resource-loader').exists()).toBe(false);

    expect(wrapper.text()).toContain('Нет доступа к доске');
    expect(wrapper.find('[data-testid="board-editor"]').exists()).toBe(false);
    expect(connect).not.toHaveBeenCalled();
  });

  it('clears stale socket data and role before a failed board load', async () => {
    socketState.data.value = { version: 1, columns: [{ id: 'stale' }], cards: [], labels: [] };
    socketState.role.value = 'owner';
    vi.mocked(interactiveTemplates.get).mockRejectedValue(new Error('Доска не найдена'));

    const wrapper = mount(BoardTemplateView, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await flushPromises();

    expect(socketState.data.value).toBeNull();
    expect(socketState.role.value).toBeNull();
    expect(wrapper.text()).toContain('Доска не найдена');
    expect(wrapper.find('[data-testid="board-editor"]').exists()).toBe(false);
  });

  it('does not apply an old delayed snapshot after a newer route load fails', async () => {
    const oldSnapshot = new Promise<any>((resolve) => {
      requestSnapshot.mockImplementationOnce(async (guard: any) => {
        const result = await new Promise<any>((release) => { resolve(() => release({ version: 1, columns: [{ id: 'old' }], cards: [], labels: [] })); });
        if (guard?.isCurrent && !guard.isCurrent()) return null;
        socketState.data.value = result;
        socketState.role.value = 'edit';
        return result;
      });
    });
    vi.mocked(interactiveTemplates.get)
      .mockResolvedValueOnce({ id: 'template-1', title: 'Old', templateType: 'trello-board', data: {}, createdAt: '', updatedAt: '' })
      .mockRejectedValueOnce(new Error('Новая доска не найдена'));

    const wrapper = mount(BoardTemplateView, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await flushPromises();
    const releaseOld = await oldSnapshot;

    routeState.params!.id = 'template-2';
    await flushPromises();
    expect(interactiveTemplates.get).toHaveBeenNthCalledWith(2, 'template-2');
    expect(requestSnapshot).toHaveBeenCalledWith(expect.objectContaining({ boardId: 'template-1', isCurrent: expect.any(Function) }));
    releaseOld();
    await flushPromises();

    expect(socketState.data.value).toBeNull();
    expect(socketState.role.value).toBeNull();
    expect(wrapper.text()).toContain('Новая доска не найдена');
  });

  it('shows document cards under the documents\' current names and opens a document from its card', async () => {
    vi.mocked(interactiveTemplates.get).mockResolvedValue({
      id: 'template-1', title: 'Команда', templateType: 'trello-board', data: {}, createdAt: '', updatedAt: '',
    });
    const card = (id: string, title: string, documentId: string) => ({
      id, columnId: 'todo', position: 0, title, description: '', dueAt: null, labelIds: [], assigneeName: null, assigneeUserId: null, checklist: [], documentId,
    });
    requestSnapshot.mockImplementation(async () => {
      socketState.data.value = {
        version: 1, columns: [{ id: 'todo', title: 'К выполнению', position: 0 }], labels: [],
        cards: [card('c-own', 'ТЗ (старое)', 'doc-own'), card('c-shared', 'Чужой (старое)', 'doc-shared'), card('c-gone', 'Удалённый', 'doc-gone')],
      };
      socketState.role.value = 'edit';
      socketState.syncStatus.value = 'synced';
      return socketState.data.value;
    });
    // One is in the user's own list, one is readable only by id, one is gone.
    vi.mocked(textDocuments.list).mockResolvedValue({ documents: [{ id: 'doc-own', title: 'ТЗ на вход' }] });
    vi.mocked(textDocuments.get).mockImplementation(async (id: string) => {
      if (id === 'doc-shared') return { document: { id, title: 'Документ коллеги' }, role: 'read' };
      throw new Error('not found');
    });

    const wrapper = mount(BoardTemplateView, { global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } });
    await flushPromises();

    const title = (cardId: string) => wrapper.get(`[data-card-id="${cardId}"] h3 span`).text();
    expect([title('c-own'), title('c-shared'), title('c-gone')]).toEqual(['ТЗ на вход', 'Документ коллеги', 'Удалённый']);
    // Only what the list did not answer is asked for one by one. (Boards mounted by the tests above
    // are still alive in this file and ask too, so the calls are compared as a set.)
    expect([...new Set(vi.mocked(textDocuments.get).mock.calls.map(([id]) => id))].sort()).toEqual(['doc-gone', 'doc-shared']);

    await wrapper.get('[data-card-id="c-own"] [data-testid="card-open-document"]').trigger('click');
    expect(routerPush).toHaveBeenCalledWith({ name: 'text-document', params: { id: 'doc-own' } });
    wrapper.unmount();
  });

  it('skips authenticated textDocuments.list() when an unauthenticated guest opens a shared board with linked docs', async () => {
    isAuthenticatedMock.mockReturnValue(false);
    vi.mocked(textDocuments.list).mockClear();
    vi.mocked(textDocuments.get).mockReset();
    vi.mocked(interactiveTemplates.get).mockResolvedValue({
      id: 'template-guest', title: 'Публичная доска', templateType: 'trello-board', data: {}, createdAt: '', updatedAt: '',
    });
    vi.mocked(textDocuments.get).mockResolvedValue({ document: { id: 'doc-9', title: 'Гостевой документ' }, role: 'read' });
    requestSnapshot.mockImplementation(async () => {
      socketState.data.value = {
        version: 1,
        columns: [{ id: 'col-1', title: 'В работе' }],
        cards: [{ id: 'card-1', columnId: 'col-1', title: 'Старое', documentId: 'doc-9', description: '', position: 0, labelIds: [], checklist: [], comments: [] }],
        labels: [],
      };
      socketState.role.value = 'read';
      socketState.syncStatus.value = 'synced';
      return socketState.data.value;
    });

    const wrapper = mount(BoardTemplateView, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await flushPromises();

    expect(textDocuments.list).not.toHaveBeenCalled();
    expect(textDocuments.get).toHaveBeenCalledWith('doc-9');
    expect(wrapper.getComponent({ name: 'BoardEditor' }).props('documentTitles')).toEqual({ 'doc-9': 'Гостевой документ' });
    wrapper.unmount();
    isAuthenticatedMock.mockReturnValue(true);
  });
});
