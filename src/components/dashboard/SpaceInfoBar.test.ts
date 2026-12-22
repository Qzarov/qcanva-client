// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import SpaceInfoBar from './SpaceInfoBar.vue';
import { useI18n } from '../../composables/useI18n';
import { resetSpaces } from '../../composables/useSpaces';

const api = vi.hoisted(() => ({
  list: vi.fn(),
  get: vi.fn(),
  rename: vi.fn(),
  remove: vi.fn(),
  removeMember: vi.fn(),
}));
const dialogs = vi.hoisted(() => ({ confirmDialog: vi.fn(), promptDialog: vi.fn() }));

vi.mock('../../api/spaces', () => ({ spacesApi: api }));
vi.mock('../../composables/appDialog', () => dialogs);
vi.mock('../../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/client')>()),
  isAuthenticated: () => true,
  getCurrentUser: () => ({ id: 'me' }),
}));

const details = (role: 'owner' | 'editor' | 'viewer') => ({
  id: 's1',
  name: 'Алтай',
  role,
  owner: { id: 'u1', name: 'Анна Петрова', email: 'a@x' },
  members: [{ id: 'me', name: 'Борис', email: 'b@x', role: 'editor' }],
  sources: [
    { id: 'a', yandexPath: null },
    { id: 'b', yandexPath: '/.qspace-direct' },
  ],
  itemCount: 12,
  mediaCount: 7,
  createdAt: '2026-01-01',
  updatedAt: '2026-03-05T10:00:00Z',
});

let wrapper: VueWrapper | null = null;

async function mountBar(role: 'owner' | 'editor' | 'viewer', mode: 'files' | 'media' = 'files') {
  api.get.mockResolvedValue(details(role));
  wrapper = mount(SpaceInfoBar, { props: { spaceId: 's1', mode }, attachTo: document.body });
  await flushPromises();
  return wrapper;
}

async function openMenu(w: VueWrapper) {
  await w.get('[data-space-info-menu]').trigger('click');
}

describe('SpaceInfoBar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSpaces();
    useI18n().setLocale('ru');
    api.list.mockResolvedValue({ spaces: [] });
    api.remove.mockResolvedValue(undefined);
    api.removeMember.mockResolvedValue(undefined);
    dialogs.confirmDialog.mockResolvedValue(true);
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
  });

  it('states the facts of the space; members include the owner', async () => {
    const w = await mountBar('owner');
    expect(w.get('[data-space-info-name]').text()).toBe('Алтай');
    expect(w.text()).toContain('Объектов: 12');
    expect(w.text()).toContain('Папок: 1');
    expect(w.get('[data-space-info-members]').text()).toContain('Участников: 2');
    expect(w.text()).not.toContain('Редактор');
    await w.get('[data-space-info-members]').trigger('click');
    await w.get('[data-space-info-share]').trigger('click');
    expect(w.emitted('share')).toEqual([['s1'], ['s1']]);
    expect(w.find('[data-space-info-close]').exists()).toBe(false);
  });

  it('media mode counts media, has a way out and no add', async () => {
    const w = await mountBar('owner', 'media');
    expect(w.text()).toContain('Медиа: 7');
    expect(w.find('[data-space-info-add]').exists()).toBe(false);
    await w.get('[data-space-info-close]').trigger('click');
    expect(w.emitted('close')).toHaveLength(1);
  });

  it('owner adds, renames and deletes', async () => {
    const w = await mountBar('owner');
    await w.get('[data-space-info-add]').trigger('click');
    expect(w.emitted('add')).toHaveLength(1);

    dialogs.promptDialog.mockResolvedValue('Саяны');
    api.rename.mockResolvedValue({ ...details('owner'), name: 'Саяны' });
    await openMenu(w);
    await w.get('[data-space-info-rename]').trigger('click');
    await flushPromises();
    expect(api.rename).toHaveBeenCalledWith('s1', 'Саяны');
    expect(w.emitted('renamed')).toHaveLength(1);
    expect(w.get('[data-space-info-name]').text()).toBe('Саяны');

    await openMenu(w);
    expect(w.get('[data-space-info-remove]').text()).toBe('Удалить Space');
    await w.get('[data-space-info-remove]').trigger('click');
    await flushPromises();
    expect(dialogs.confirmDialog.mock.calls[0]![0].message).toContain('останутся');
    expect(api.remove).toHaveBeenCalledWith('s1');
    expect(api.removeMember).not.toHaveBeenCalled();
    expect(w.emitted('removed')).toHaveLength(1);
  });

  it('a viewer sees the role, cannot add or rename, and leaves', async () => {
    const w = await mountBar('viewer');
    expect(w.text()).toContain('Просмотр');
    expect(w.find('[data-space-info-add]').exists()).toBe(false);
    await openMenu(w);
    expect(w.find('[data-space-info-rename]').exists()).toBe(false);
    expect(w.get('[data-space-info-remove]').text()).toBe('Покинуть Space');
    await w.get('[data-space-info-remove]').trigger('click');
    await flushPromises();
    expect(api.removeMember).toHaveBeenCalledWith('s1', 'me');
    expect(api.remove).not.toHaveBeenCalled();
    expect(w.emitted('removed')).toHaveLength(1);
  });

  it('does nothing when the removal is not confirmed; Escape closes the menu', async () => {
    dialogs.confirmDialog.mockResolvedValue(false);
    const w = await mountBar('editor');
    expect(w.find('[data-space-info-add]').exists()).toBe(true);
    await openMenu(w);
    await w.get('[data-space-info-remove]').trigger('keydown', { key: 'Escape' });
    expect(w.find('[data-space-info-remove]').exists()).toBe(false);
    await openMenu(w);
    await w.get('[data-space-info-remove]').trigger('click');
    await flushPromises();
    expect(api.removeMember).not.toHaveBeenCalled();
    expect(w.emitted('removed')).toBeUndefined();
  });

  it('shows the name from the shared list at once and ignores a stale answer', async () => {
    api.list.mockResolvedValue({
      spaces: [{ id: 's2', name: 'Быстрое имя', role: 'owner', memberCount: 0, sourceCount: 0, updatedAt: '' }],
    });
    let resolveFirst!: (value: unknown) => void;
    api.get.mockReturnValueOnce(new Promise((resolve) => { resolveFirst = resolve; }));
    api.get.mockReturnValue(new Promise(() => {}));
    wrapper = mount(SpaceInfoBar, { props: { spaceId: 's1', mode: 'files' } });
    await wrapper.setProps({ spaceId: 's2' });
    await flushPromises();
    resolveFirst(details('owner'));
    await flushPromises();
    expect(wrapper.get('[data-space-info-name]').text()).toBe('Быстрое имя');
  });
});
