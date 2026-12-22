// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import SpaceInfoBar from './SpaceInfoBar.vue';
import { useI18n } from '../../composables/useI18n';
import { resetSpaces } from '../../composables/useSpaces';

const api = vi.hoisted(() => ({
  list: vi.fn(),
  get: vi.fn(),
}));

vi.mock('../../api/spaces', () => ({ spacesApi: api }));
vi.mock('../../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/client')>()),
  isAuthenticated: () => true,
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

describe('SpaceInfoBar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSpaces();
    useI18n().setLocale('ru');
    api.list.mockResolvedValue({ spaces: [] });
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
    expect(w.find('.sib-role').exists()).toBe(false);
    await w.get('[data-space-info-members]').trigger('click');
    await w.get('[data-space-info-share]').trigger('click');
    expect(w.emitted('share')).toEqual([['s1', 'people'], ['s1']]);
    expect(w.find('[data-space-info-close]').exists()).toBe(false);
  });

  it('media mode counts media, has a way out and no add', async () => {
    const w = await mountBar('owner', 'media');
    expect(w.text()).toContain('Медиа: 7');
    expect(w.find('[data-space-info-add]').exists()).toBe(false);
    await w.get('[data-space-info-close]').trigger('click');
    expect(w.emitted('close')).toHaveLength(1);
  });

  it('lists the people with their roles; a person and «Пригласить» open the people of the share window', async () => {
    const w = await mountBar('owner');
    const people = w.findAll('[data-space-person]').map((el) => el.text());
    expect(people).toHaveLength(2);
    expect(people[0]).toContain('Анна Петрова');
    expect(people[0]).toContain('Владелец');
    expect(people[1]).toContain('Борис');
    expect(people[1]).toContain('Редактор');
    await w.get('[data-space-person="me"]').trigger('click');
    await w.get('[data-space-info-invite]').trigger('click');
    expect(w.emitted('share')).toEqual([['s1', 'people'], ['s1', 'people']]);
  });

  it('keeps the people out of the gallery bar, which shows the count only', async () => {
    const w = await mountBar('owner', 'media');
    expect(w.find('[data-space-info-people]').exists()).toBe(false);
    expect(w.get('[data-space-info-members]').text()).toContain('Участников: 2');
  });

  it('owner adds; a viewer sees the role, cannot add or invite', async () => {
    const owner = await mountBar('owner');
    await owner.get('[data-space-info-add]').trigger('click');
    expect(owner.emitted('add')).toHaveLength(1);
    owner.unmount();

    const viewer = await mountBar('viewer');
    expect(viewer.text()).toContain('Просмотр');
    expect(viewer.find('[data-space-info-add]').exists()).toBe(false);
    expect(viewer.find('[data-space-info-invite]').exists()).toBe(false);
    expect(viewer.findAll('[data-space-person]')).toHaveLength(2);
  });

  it('has no «⋯»; a right click asks for the actions of the Space, in the gallery it does not', async () => {
    const w = await mountBar('owner');
    expect(w.find('[data-space-info-menu]').exists()).toBe(false);
    await w.trigger('contextmenu');
    expect(w.emitted('menu')![0]![1]).toEqual({ id: 's1', name: 'Алтай' });
    w.unmount();
    const media = await mountBar('owner', 'media');
    await media.trigger('contextmenu');
    expect(media.emitted('menu')).toBeUndefined();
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
