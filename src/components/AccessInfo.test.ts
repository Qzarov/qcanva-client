// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { request } from '../api/client';
import { sharesApi } from '../api/shares';
import { spacesApi } from '../api/spaces';
import { useI18n } from '../composables/useI18n';
import type { OwnerAccess } from '../sharing/accessContext';
import AccessEntry from './AccessEntry.vue';
import UnifiedSharePanel from './UnifiedSharePanel.vue';

vi.mock('../api/client', async original => ({
  ...await original<typeof import('../api/client')>(), request: vi.fn(),
}));
vi.mock('../composables/useContacts', () => ({
  useContacts: () => ({ contacts: { value: [] }, suggestions: { value: [] }, ensureLoaded: vi.fn() }),
}));

const owner = { id: 'me', name: 'Мария' };
const viewer = { role: 'viewer', applies: true, canManage: true } as const;
function graph(): OwnerAccess {
  return {
    owner, audience: 'owner', sources: [
      { id: 'direct', kind: 'direct', title: 'Прямой', targetType: 'file', targetId: 'file', canManage: true },
      { id: 'dir', kind: 'folder', title: 'Фото', targetType: 'folder', targetId: 'folder', canManage: true },
      { id: 's', kind: 'space_source', title: 'Лето', targetType: 'space', targetId: 'space',
        canManage: true, spaceSourceId: 'connection', folderTitle: 'Путешествия' },
    ],
    people: [{
      id: 'user', name: 'Анна', maxEffectiveRole: 'editor',
      paths: [{ ...viewer, sourceId: 's', containerRole: 'viewer' }, { ...viewer, role: 'editor', sourceId: 'dir' }],
    }],
    pending: [{ id: 'user', invitationId: 'invite-1', name: 'Анна', sourceId: 'direct', role: 'viewer', canManage: true }],
    links: [],
  };
}

let wrapper: VueWrapper;
const load = vi.mocked(request);
async function open(graph: unknown) {
  load.mockResolvedValue(graph);
  wrapper = mount(UnifiedSharePanel, {
    props: { open: true, targetType: 'file', targetId: 'file', title: 'Кадр', showAccess: true },
    global: { stubs: { Teleport: true } }, attachTo: document.body,
  });
  await flushPromises();
}
const click = (selector: string) => wrapper.get(selector).trigger('click');

describe('access overview', () => {
  beforeEach(() => {
    useI18n().setLocale('ru');
    load.mockReset();
  });
  afterEach(() => {
    wrapper?.unmount();
    vi.restoreAllMocks();
  });

  it('loads only the recipient projection without requesting owner state', async () => {
    const getState = vi.spyOn(sharesApi, 'getState');
    await open({
      owner, audience: 'recipient', self: { maxEffectiveRole: 'viewer', paths: [{ ...viewer, sourceId: 's' }] },
      sharedSpaces: [{ spaceId: 's', participants: [{ id: 'member', name: 'Борис' }] }],
      sources: [{ id: 's', title: 'Семья', kind: 'space', href: '/spaces/s', canManage: false }],
    });
    expect(load).toHaveBeenCalledWith('/shares/context?targetType=file&targetId=file', expect.objectContaining({ cache: 'no-store' }));
    expect(getState).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('Мария');
    expect(wrapper.text()).toContain('Борис');
    expect(wrapper.text()).toContain('Семья');
    expect(wrapper.find('[data-info-share], [data-revoke], [data-link-mode], [data-person]').exists()).toBe(false);
  });

  it('retains an invitation and active paths for one user and changes just the selected membership', async () => {
    const update = vi.spyOn(sharesApi, 'updateGrant').mockResolvedValue({} as Awaited<ReturnType<typeof sharesApi.updateGrant>>);
    await open(graph());
    expect(wrapper.findAll('[data-person]')).toHaveLength(1);
    expect(wrapper.findAll('[data-pending]')).toHaveLength(1);
    await click('[data-person="user"]');
    expect(wrapper.findAll('[data-path]')).toHaveLength(2);
    await click('[data-path="s"]');
    expect(wrapper.find('[data-role="editor"]').exists()).toBe(false);
    await click('[data-role="contributor"]');
    expect(wrapper.text()).toContain('Фото');
    expect(update).not.toHaveBeenCalled();
    await click('[data-confirm]');
    await flushPromises();
    expect(update).toHaveBeenCalledWith({ targetType: 'space', targetId: 'space', userId: 'user', role: 'editor' });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('withdraws only the pending invitation after confirmation', async () => {
    const remove = vi.spyOn(sharesApi, 'removeGrant').mockResolvedValue({ ok: true });
    await open(graph());
    await click('[data-pending]');
    await click('[data-revoke]');
    expect(remove).not.toHaveBeenCalled();
    await click('[data-confirm]');
    expect(remove).toHaveBeenCalledWith({ targetType: 'file', targetId: 'file', userId: 'user', pendingOnly: true, expectedInvitationId: 'invite-1' });
  });

  it('requires a fresh list after an invitation was replaced, without retrying the cancellation', async () => {
    const remove = vi.spyOn(sharesApi, 'removeGrant').mockRejectedValue({ status: 409 });
    await open(graph());
    await click('[data-pending]');
    await click('[data-revoke]');
    await click('[data-confirm]');
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('Обновите список');
    await click('[role="alert"] button');
    await flushPromises();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not offer a blanket folder revoke and disconnects a specific Space source', async () => {
    const remove = vi.spyOn(spacesApi, 'removeSource').mockResolvedValue(undefined);
    await open(graph());
    await click('[data-source="folder"]');
    expect(wrapper.find('[data-revoke-source]').exists()).toBe(false);
    await click('[data-info-back]');
    await click('[data-source="space_source"]');
    await click('[data-revoke-source]');
    expect(wrapper.text()).toContain('Путешествия');
    expect(remove).not.toHaveBeenCalled();
    await click('[data-confirm]');
    expect(remove).toHaveBeenCalledWith('space', 'connection');
  });

  it('shows protected links separately from people and revokes only the selected link', async () => {
    const revoke = vi.spyOn(sharesApi, 'revokeLink').mockResolvedValue({ ok: true });
    const result = graph();
    result.links.push({ id: 'public', kind: 'public', sourceId: 'direct', authRequired: false,
      passwordRequired: true, role: 'viewer', canManage: true });
    await open(result);
    await click('[data-source="direct"]');
    await click('[data-revoke-source]');
    await click('[data-confirm]');
    expect(revoke).toHaveBeenCalledWith('public');
  });

  it('opens only the server-provided internal folder and never offers edits on a read-only path', async () => {
    const result = graph();
    const folder = result.sources[1]!;
    folder.canManage = false;
    folder.href = '/files/folder';
    result.sources[2]!.href = '//elsewhere.example/space';
    await open(result);
    await click('[data-source="folder"]');
    expect(wrapper.get('a').attributes('href')).toBe('/files/folder');
    await click('[data-member="user"]');
    expect(wrapper.find('[data-revoke]').exists()).toBe(false);
    expect(wrapper.get('[data-role="viewer"]').attributes('disabled')).toBeDefined();
    await click('[data-info-back]');
    await click('[data-info-back]');
    await click('[data-source="space_source"]');
    expect(wrapper.find('a[href]').exists()).toBe(false);
  });

  it('removes only a selected Space item and leaves its members alone', async () => {
    const remove = vi.spyOn(spacesApi, 'removeItems').mockResolvedValue({ removed: 1 });
    const result = graph();
    const source = result.sources[2]!;
    source.kind = 'space';
    source.canManage = false;
    delete source.spaceSourceId;
    source.removeItem = { fileIds: ['file'] };
    await open(result);
    await click('[data-source="space"]');
    await click('[data-revoke-source]');
    expect(remove).not.toHaveBeenCalled();
    await click('[data-confirm]');
    expect(remove).toHaveBeenCalledWith('space', { fileIds: ['file'] });
  });

  it('warns before losing Space contributions, excluding every path through the same Space', async () => {
    const data = graph();
    data.sources.push({ id: 'second', kind: 'space', title: 'Тот же Space', targetType: 'space', targetId: 'space', canManage: true });
    data.people[0]!.paths = [
      { ...viewer, sourceId: 's', containerRole: 'contributor' },
      { ...viewer, sourceId: 'second', containerRole: 'contributor' },
    ];
    await open(data);
    await click('[data-person="user"]');
    await click('[data-path="s"]');
    await click('[data-role="viewer"]');
    expect(wrapper.get('[data-space-loss]').text()).toContain('Оригиналы сохранятся');
    await click('[data-cancel]');
    await click('[data-revoke]');
    expect(wrapper.get('[data-space-loss]').text()).toContain('у всех');
    expect(wrapper.text()).not.toContain('Тот же Space');
  });

  it.each(['direct', 'folder'] as const)('warns when revoking a %s path restores editing through an enclosing folder', async kind => {
    const data = graph();
    data.sources[1]!.kind = kind;
    data.sources.push({ id: 'far', kind: 'folder', title: 'Год', canManage: false });
    data.people[0]!.maxEffectiveRole = 'viewer';
    data.people[0]!.paths = [
      { ...viewer, sourceId: 'dir' },
      { ...viewer, sourceId: 'far', role: 'editor', applies: false },
    ];
    await open(data);
    await click('[data-person="user"]');
    await click('[data-path="dir"]');
    await click('[data-revoke]');
    expect(wrapper.get('[data-restores-edit]').text()).toContain('сможет редактировать');
    expect(wrapper.get('[data-restores-edit]').text()).toContain('Год');
  });

  it.each(['public', 'authenticated'] as const)('shows %s publication without a private label or link controls', async publication => {
    const source = { id: 'pub', kind: 'publication', title: 'Публикация', publication, canManage: false };
    await open({ owner, audience: 'owner', people: [], pending: [], links: [], sources: [source] });
    expect(wrapper.text()).not.toContain('только вам');
    expect(wrapper.text()).toContain(publication === 'public' ? 'Доступно всем' : 'после входа');
    await click('[data-source="publication"]');
    expect(wrapper.find('[data-publication]').exists()).toBe(true);
    expect(wrapper.find('[data-revoke-source], [data-link-mode]').exists()).toBe(false);
  });

  it('pins a change of sign-in mode to the inspected link', async () => {
    const result = graph();
    result.links.push({ id: 'public', kind: 'public', sourceId: 'direct', authRequired: false,
      passwordRequired: false, role: 'viewer', canManage: true });
    vi.spyOn(sharesApi, 'getState').mockResolvedValue({ link: { id: 'public' } } as Awaited<ReturnType<typeof sharesApi.getState>>);
    const update = vi.spyOn(sharesApi, 'upsertLink').mockResolvedValue({} as Awaited<ReturnType<typeof sharesApi.upsertLink>>);
    await open(result);
    await click('[data-source="direct"]');
    await click('[data-link-mode]');
    await click('[data-confirm]');
    await flushPromises();
    expect(update).toHaveBeenCalledWith({ targetType: 'file', targetId: 'file', expectedLinkId: 'public', authRequired: true });
  });

  it('never labels loading, failed or stale selections private', async () => {
    let finish!: (value: unknown) => void;
    load.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockRejectedValueOnce(new Error());
    wrapper = mount(AccessEntry, {
      props: { inline: true, expanded: true, item: { id: 'first', name: 'First' } }, attachTo: document.body,
    });
    expect(wrapper.find('[data-access-status]').exists()).toBe(false);
    await wrapper.setProps({ item: { id: 'second', name: 'Second' } });
    await flushPromises();
    finish(graph());
    await flushPromises();
    expect(wrapper.find('[data-access-status]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('Анна');
    load.mockResolvedValue({ ...graph(), people: [] });
    await wrapper.setProps({ item: { id: 'third', name: 'Third' } });
    await flushPromises();
    expect(wrapper.get('[data-access-entry]').attributes('data-access-status')).toBe('pending');
    expect(wrapper.text()).toContain('Анна');
  });
});
