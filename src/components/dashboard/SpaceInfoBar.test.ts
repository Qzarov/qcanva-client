// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import SpaceInfoBar from './SpaceInfoBar.vue';
import { LAYOUT } from '../../composables/layoutMedia';
import { useI18n } from '../../composables/useI18n';
import { resetSpaces } from '../../composables/useSpaces';

const api = vi.hoisted(() => ({
  list: vi.fn(),
  get: vi.fn(),
  setRole: vi.fn(),
  removeMember: vi.fn(),
}));
const shares = vi.hoisted(() => ({ getState: vi.fn() }));
const confirmMock = vi.hoisted(() => vi.fn());
const viewer = vi.hoisted(() => ({ id: 'u1' }));
const writeText = vi.fn();
vi.mock('../../composables/appDialog', () => ({ confirmDialog: confirmMock }));
vi.mock('../../api/shares', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/shares')>()),
  sharesApi: shares,
}));

vi.mock('../../api/spaces', () => ({ spacesApi: api }));
vi.mock('../../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/client')>()),
  isAuthenticated: () => true,
  getCurrentUser: () => ({ id: viewer.id }),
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
  itemCount: 3,
  totalCount: 12,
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
    viewer.id = 'u1';
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    resetSpaces();
    useI18n().setLocale('ru');
    api.list.mockResolvedValue({ spaces: [] });
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  const onPhone = async (run: () => Promise<void>) => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === LAYOUT.dashboardDrawer, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    try {
      await run();
    } finally {
      vi.unstubAllGlobals();
    }
  };

  it('does not offer sharing to a member: only the owner may', () => onPhone(async () => {
    api.get.mockResolvedValue(details('editor'));
    const target = document.body.appendChild(document.createElement('div'));
    wrapper = mount(SpaceInfoBar, { props: { spaceId: 's1', mode: 'files', actionsTo: target }, attachTo: document.body });
    await flushPromises();
    expect(target.querySelector('[data-space-info-share]')).toBeNull();
    expect(target.querySelector('[data-space-info-copy-link]')).not.toBeNull();
    target.remove();
  }));

  it('carries its buttons into the top bar; on a phone they are round: add, share, link', () => onPhone(async () => {
    api.get.mockResolvedValue(details('owner'));
    const target = document.body.appendChild(document.createElement('div'));
    wrapper = mount(SpaceInfoBar, { props: { spaceId: 's1', mode: 'files', actionsTo: target }, attachTo: document.body });
    await flushPromises();
    const buttons = [...target.querySelectorAll('button')];
    expect(buttons.map((b) => b.classList.contains('icon-btn'))).toEqual([true, true, true]);
    expect(buttons[0]!.hasAttribute('data-space-top-add')).toBe(true);
    expect(buttons[1]!.hasAttribute('data-space-info-share')).toBe(true);
    expect(buttons[2]!.hasAttribute('data-space-info-copy-link')).toBe(true);
    // Leaving is in «⋯» there.
    expect(target.querySelector('[data-space-info-leave]')).toBeNull();
    wrapper.unmount();
    wrapper = null;
    target.remove();
  }));

  it('keeps «leave» a button of its own on a computer', async () => {
    const w = await mountBar('editor');
    expect(w.find('[data-space-info-leave]').exists()).toBe(true);
  });

  it('on a phone shows faces, the owner named first, and the whole list under them', () => onPhone(async () => {
    const w = await mountBar('owner');
    const faces = w.findAll('[data-space-info-people] [data-space-person]');
    expect(faces).toHaveLength(2);
    expect(faces[0]!.attributes('data-space-owner')).toBeDefined();
    expect(faces[0]!.text()).toContain('Владелец');
    expect(w.find('[data-space-info-invite]').exists()).toBe(true);
    const toggle = w.get('[data-space-info-people-more]');
    expect(toggle.text()).toBe('Участников: 2');
    expect(toggle.attributes('aria-expanded')).toBe('false');
    expect(w.get('.sib-list-wrap').attributes('inert')).toBeDefined();
    await toggle.trigger('click');
    expect(w.get('.sib-list-wrap').attributes('inert')).toBeUndefined();
    expect(w.findAll('[data-space-person-line]')).toHaveLength(2);
    await w.get('[data-space-person-line="me"]').trigger('click');
    expect(document.querySelector('[data-space-person-menu]')).not.toBeNull();
  }));

  it('states the facts of the space; members include the owner', async () => {
    const w = await mountBar('owner');
    expect(w.get('[data-space-info-name]').text()).toBe('Алтай');
    expect(w.text()).toContain('Объектов: 12');
    expect(w.text()).toContain('Папок: 1');
    expect(w.get('.sib-facts').text()).not.toContain('Участников');
    const count = w.get('[data-space-info-people] [data-space-info-members-count]');
    expect(count.text()).toBe('Участников: 2');
    expect(count.element.tagName).toBe('SPAN');
    expect(w.find('.sib-role').exists()).toBe(false);
    expect(w.find('[data-space-info-share]').exists()).toBe(true);
    expect(w.find('[data-space-info-close]').exists()).toBe(false);
  });

  it('media mode counts media and shares; it has no add and no cross of its own', async () => {
    const w = await mountBar('owner', 'media');
    expect(w.text()).toContain('Медиа: 7');
    expect(w.find('[data-space-info-add]').exists()).toBe(false);
    expect(w.find('[data-space-info-close]').exists()).toBe(false);
    expect(w.find('[data-space-info-share]').exists()).toBe(true);
    expect(w.find('[data-space-info-copy-link]').exists()).toBe(true);
  });

  it('lists the people with their roles; «Пригласить» opens the people of the share window', async () => {
    const w = await mountBar('owner');
    const people = w.findAll('[data-space-person]').map((el) => el.text());
    expect(people).toHaveLength(2);
    expect(people[0]).toContain('Анна Петрова');
    expect(people[0]).toContain('Владелец');
    expect(people[1]).toContain('Борис');
    expect(people[1]).toContain('Редактор');
    await w.get('[data-space-info-invite]').trigger('click');
    expect(w.emitted('share')).toEqual([['s1', 'people']]);
  });

  const menu = () => document.querySelector<HTMLElement>('[data-space-person-menu]');
  const press = async (selector: string) => {
    menu()!.querySelector<HTMLElement>(selector)!.click();
    await flushPromises();
  };

  it('a person opens a small menu: the owner changes the access in place', async () => {
    const w = await mountBar('owner');
    await w.get('[data-space-person="me"]').trigger('click');
    expect(w.emitted('share')).toBeUndefined();
    expect(menu()!.querySelector('[data-person-role="editor"]')!.getAttribute('aria-checked')).toBe('true');
    api.setRole.mockResolvedValue({});
    await press('[data-person-role="viewer"]');
    expect(api.setRole).toHaveBeenCalledWith('s1', 'me', 'viewer');
    expect(w.get('[data-space-person="me"]').text()).toContain('Просмотр');
    api.setRole.mockRejectedValue(new Error('no'));
    await press('[data-person-role="editor"]');
    expect(w.get('[data-space-person="me"]').text()).toContain('Просмотр');
    expect(w.emitted('feedback')).toHaveLength(1);
  });

  it('removes a person only after a yes', async () => {
    const w = await mountBar('owner');
    api.removeMember.mockResolvedValue({});
    for (const answer of [false, true]) {
      confirmMock.mockResolvedValue(answer);
      await w.get('[data-space-person="me"]').trigger('click');
      await press('[data-person-remove]');
      expect(api.removeMember).toHaveBeenCalledTimes(answer ? 1 : 0);
    }
    expect(w.find('[data-space-person="me"]').exists()).toBe(false);
  });

  it('a member may leave, filter and copy an e-mail, but not manage others; nobody touches the owner', async () => {
    viewer.id = 'me';
    const w = await mountBar('editor');
    await w.get('[data-space-person="u1"]').trigger('click');
    expect(menu()!.querySelector('[data-person-role], [data-person-remove]')).toBeNull();
    await press('[data-person-copy-email]');
    expect(writeText).toHaveBeenCalledWith('a@x');
    await w.get('[data-space-person="u1"]').trigger('click');
    await press('[data-person-files]');
    expect(w.emitted('show-person')).toEqual([['u1']]);
    await w.get('[data-space-person="me"]').trigger('click');
    await press('[data-person-remove]');
    expect(w.emitted('leave')).toHaveLength(1);
    expect(api.removeMember).not.toHaveBeenCalled();
  });

  it('copies the public link while it is on, else the one for members', async () => {
    const w = await mountBar('owner');
    shares.getState.mockResolvedValue({ link: { token: 'tok', url: '/s/tok', authRequired: false } });
    await w.get('[data-space-info-copy-link]').trigger('click');
    await flushPromises();
    expect(writeText.mock.lastCall![0]).toMatch(/\/s\/tok$/);
    shares.getState.mockResolvedValue({ link: null });
    await w.get('[data-space-info-copy-link]').trigger('click');
    await flushPromises();
    expect(writeText.mock.lastCall![0]).toContain('s1');
    expect(w.emitted('feedback')!.map((entry) => entry[0])).toEqual(['success', 'success']);
  });

  it('shows the same people in the gallery; the list there cannot be narrowed to one of them', async () => {
    const w = await mountBar('owner', 'media');
    expect(w.findAll('[data-space-person]')).toHaveLength(2);
    await w.get('[data-space-person="me"]').trigger('click');
    expect(document.querySelector('[data-space-person-menu]')).not.toBeNull();
    expect(document.querySelector('[data-person-files]')).toBeNull();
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
