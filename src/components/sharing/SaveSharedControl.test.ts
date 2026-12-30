// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';
import SaveSharedControl from './SaveSharedControl.vue';
import { useToast } from '../../composables/useToast';

const pushMock = vi.fn();
const routeMock = { fullPath: '/w/tok-1', query: {} };
vi.mock('vue-router', () => ({
  useRoute: () => routeMock,
  useRouter: () => ({ push: pushMock }),
}));

const authState = { loggedIn: true };
const copyMock = vi.fn();
const foldersMock = vi.fn();
vi.mock('../../api/client', () => ({
  isAuthenticated: () => authState.loggedIn,
  isPasswordAccess: () => false,
  resourceFolders: { list: () => foldersMock() },
  request: (...args: unknown[]) => copyMock(...args),
}));

const spacesRef = ref([
  { id: 'alb-1', name: 'Подарки', kind: 'album', role: 'owner', ownerId: 'u-1', memberCount: 1, sourceCount: 0, updatedAt: '2026-12-21T00:00:00Z' },
  { id: 'alb-2', name: 'НГ 2027', kind: 'album', role: 'editor', ownerId: 'u-2', memberCount: 2, sourceCount: 0, updatedAt: '2026-12-21T00:00:00Z' },
  { id: 'alb-ro', name: 'Чужой просмотр', kind: 'album', role: 'viewer', ownerId: 'u-3', memberCount: 2, sourceCount: 0, updatedAt: '2026-12-21T00:00:00Z' },
]);
const loadSpacesMock = vi.fn().mockResolvedValue(spacesRef.value);
const refreshSpacesMock = vi.fn().mockResolvedValue(spacesRef.value);
vi.mock('../../composables/useSpaces', () => ({
  useSpaces: () => ({ spaces: spacesRef, load: loadSpacesMock, refresh: refreshSpacesMock }),
}));

const createSpaceMock = vi.fn().mockResolvedValue({ id: 'alb-new', name: 'Новый' });
vi.mock('../../api/spaces', () => ({
  spacesApi: { create: (...args: unknown[]) => createSpaceMock(...args) },
}));

const createMountMock = vi.fn();
const mountTokenMock = vi.fn();
const updateAlbumsMock = vi.fn();
const removeMountMock = vi.fn();
const saveStateMock = vi.fn();
vi.mock('../../api/sharedMounts', () => ({
  sharedMountsApi: {
    create: (...args: unknown[]) => createMountMock(...args),
    mountToken: (...args: unknown[]) => mountTokenMock(...args),
    updateAlbums: (...args: unknown[]) => updateAlbumsMock(...args),
    remove: (...args: unknown[]) => removeMountMock(...args),
    saveState: (...args: unknown[]) => saveStateMock(...args),
  },
}));

const mediaState = { compact: false, coarse: false };
vi.mock('../../composables/layoutMedia', () => ({
  COARSE_POINTER: '(pointer: coarse)',
  LAYOUT: { canvasCompact: '(max-width: 640px)' },
  useMediaQuery: (query: string) => ref(query.includes('coarse') ? mediaState.coarse : mediaState.compact),
}));

describe('SaveSharedControl', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    authState.loggedIn = true;
    mediaState.compact = false;
    mediaState.coarse = false;
    useToast().toasts.value = [];
    sessionStorage.clear();
    copyMock.mockReset().mockResolvedValue({ items: [{ kind: 'file', name: 'Notes (1).md', id: 'copy' }], truncated: false });
    foldersMock.mockReset().mockResolvedValue({ own: [
      { id: 'parent', name: 'Work', role: 'owner' },
      { id: 'mine', name: 'Notes', role: 'owner', parentId: 'parent' },
      { id: 'other', name: 'Foreign', role: 'editor' },
    ] });
    pushMock.mockReset();
    createMountMock.mockReset().mockResolvedValue({ mountId: 'm-1', saved: true, inSharedWithMe: true, albumIds: [] });
    mountTokenMock.mockReset().mockResolvedValue({ mountId: 'm-1', saved: true, inSharedWithMe: true, albumIds: [] });
    updateAlbumsMock.mockReset().mockImplementation((_id: string, body: { albumIds?: string[]; inSharedWithMe?: boolean }) =>
      Promise.resolve({ mountId: 'm-1', saved: Boolean(body.inSharedWithMe || body.albumIds?.length), inSharedWithMe: body.inSharedWithMe ?? true, albumIds: body.albumIds ?? [] }),
    );
    removeMountMock.mockReset().mockResolvedValue(undefined);
    saveStateMock.mockReset().mockResolvedValue({ isOwner: false, saved: false, inSharedWithMe: false, mountId: null, albumIds: [] });
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('desktop: hover dwell opens menu, clicking trigger keeps menu open, and «Доступные мне» can be freely unchecked while keeping albums', async () => {
    const wrapper = mount(SaveSharedControl, {
      attachTo: document.body,
      props: { target: { kind: 'wishlist-token', token: 'tok-1' }, variant: 'wishlist' },
    });

    const trigger = wrapper.get('[data-save-shared-trigger]');
    await trigger.trigger('pointerenter', { pointerType: 'mouse' });
    vi.advanceTimersByTime(220);
    await flushPromises();

    expect(document.body.querySelector('[data-save-shared-menu]')).not.toBeNull();
    // Viewer-only album is filtered out; owner + editor albums are shown.
    expect(document.body.querySelector('[data-save-shared-album="alb-1"]')).not.toBeNull();
    expect(document.body.querySelector('[data-save-shared-album="alb-ro"]')).toBeNull();
    // No technical jargon in menu.
    expect(document.body.textContent).not.toMatch(/0\s*Б|по умолчанию/i);

    // Click trigger while menu is open -> saves to «Доступные мне» AND keeps menu open.
    await trigger.trigger('click');
    await flushPromises();
    expect(createMountMock).toHaveBeenCalledWith({
      token: 'tok-1',
      channel: 'wishlist_public',
      albumIds: [],
      inSharedWithMe: true,
    });
    expect(document.body.querySelector('[data-save-shared-menu]')).not.toBeNull();
    expect(document.body.querySelector('[data-save-shared-row="shared"]')?.getAttribute('aria-checked')).toBe('true');

    // Tick album «Подарки» -> menu stays open, toast coalesces to 1 toast.
    (document.body.querySelector('[data-save-shared-album="alb-1"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(updateAlbumsMock).toHaveBeenCalledWith('m-1', { albumIds: ['alb-1'], inSharedWithMe: true });
    expect(useToast().toasts.value).toHaveLength(1);

    // Uncheck «Доступные мне» while keeping album «Подарки» -> succeeds freely!
    (document.body.querySelector('[data-save-shared-row="shared"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(updateAlbumsMock).toHaveBeenLastCalledWith('m-1', { albumIds: ['alb-1'], inSharedWithMe: false });
    expect(document.body.querySelector('[data-save-shared-row="shared"]')?.getAttribute('aria-checked')).toBe('false');
    expect(document.body.querySelector('[data-save-shared-menu]')).not.toBeNull();
    expect(useToast().toasts.value).toHaveLength(1);

    wrapper.unmount();
  });

  it('mobile M2: tap saves immediately, opens UiModal bottom sheet with «Отменить», and undo removes mount', async () => {
    mediaState.compact = true;
    mediaState.coarse = true;
    const wrapper = mount(SaveSharedControl, {
      attachTo: document.body,
      props: { target: { kind: 'share-token', token: 'sh-1' }, variant: 'share' },
    });

    await wrapper.get('[data-save-shared-trigger]').trigger('click');
    await flushPromises();

    expect(mountTokenMock).toHaveBeenCalledWith('sh-1', { albumIds: [], inSharedWithMe: true });
    const modal = document.body.querySelector('[aria-modal="true"]');
    expect(modal).not.toBeNull();
    expect(modal?.textContent).not.toMatch(/0\s*Б|по умолчанию/i);

    const undoBtn = document.body.querySelector('[data-save-shared-undo]') as HTMLButtonElement | null;
    expect(undoBtn).not.toBeNull();
    undoBtn?.click();
    await flushPromises();

    expect(updateAlbumsMock).toHaveBeenCalledWith('m-1', { albumIds: [], inSharedWithMe: false });
    expect(document.body.querySelector('[aria-modal="true"]')).toBeNull();

    wrapper.unmount();
  });

  it('unauthenticated guest stores pending intent and redirects without opening popover or sheet', async () => {
    authState.loggedIn = false;
    const wrapper = mount(SaveSharedControl, {
      attachTo: document.body,
      props: { target: { kind: 'wishlist-token', token: 'tok-1' }, variant: 'wishlist' },
    });

    await wrapper.get('[data-save-shared-trigger]').trigger('click');
    await flushPromises();

    expect(pushMock).toHaveBeenCalledWith({ path: '/login', query: { next: '/w/tok-1' } });
    expect(sessionStorage.getItem('qspace:pending-save')).toContain('wishlist-token:tok-1');
    expect(createMountMock).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-save-shared-menu]')).toBeNull();
    expect(document.body.querySelector('[aria-modal="true"]')).toBeNull();

    wrapper.unmount();
  });

  it('direct grant without mountId persists inSharedWithMe=false via create() when unchecked, and ?st= loads saveState', async () => {
    // 1. Direct grant initially visible in «Доступные мне» (mountId=null, inSharedWithMe=true)
    saveStateMock.mockResolvedValueOnce({ isOwner: false, saved: true, inSharedWithMe: true, mountId: null, albumIds: [] });
    createMountMock.mockResolvedValueOnce({ mountId: 'm-hidden', saved: false, inSharedWithMe: false, albumIds: [] });
    const grantWrapper = mount(SaveSharedControl, {
      attachTo: document.body,
      props: { target: { kind: 'grant', targetType: 'text-document', targetId: 'doc-9' }, variant: 'resource' },
    });
    await flushPromises();
    await grantWrapper.get('[data-save-shared-trigger]').trigger('click');
    await flushPromises();
    (document.body.querySelector('[data-save-shared-row="shared"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(createMountMock).toHaveBeenCalledWith({
      targetType: 'text-document',
      targetId: 'doc-9',
      albumIds: [],
      inSharedWithMe: false,
    });
    grantWrapper.unmount();

    // 2. Direct view opened via ?st=token loads saveState when targetType/targetId are provided
    saveStateMock.mockResolvedValueOnce({ isOwner: false, saved: true, inSharedWithMe: true, mountId: 'm-st', albumIds: ['alb-unknown'] });
    const stWrapper = mount(SaveSharedControl, {
      attachTo: document.body,
      props: { target: { kind: 'share-token', token: 'st-1', targetType: 'canvas', targetId: 'cv-1' }, variant: 'resource' },
    });
    await flushPromises();
    expect(saveStateMock).toHaveBeenCalledWith({ targetType: 'canvas', targetId: 'cv-1' });
    // Fallback label when album name is not yet loaded: never renders empty quotes «»!
    expect(stWrapper.get('[data-save-shared-trigger]').text()).not.toContain('«»');
    stWrapper.unmount();
  });

  const copyProps = {
    target: { kind: 'share-token', token: 'public-link' }, variant: 'share',
    copyItem: { name: 'Notes.md', select: { fileId: 'file-id' } },
  } as const;
  const button = (id: string) => document.querySelector('[data-testid="' + id + '"]') as HTMLButtonElement;

  it('copies once to an owned folder without saving a mount on desktop', async () => {
    const wrapper = mount(SaveSharedControl, { attachTo: document.body, props: copyProps });
    await wrapper.get('[data-save-shared-trigger]').trigger('keydown', { key: 'ArrowDown' });
    await flushPromises();
    button('copy-shared-open').click();
    await flushPromises();
    const select = document.querySelector('[data-testid="copy-shared-folder"]') as HTMLSelectElement;
    expect(select.textContent).toContain('Work / Notes');
    expect(select.textContent).not.toContain('Foreign');
    expect(copyMock).not.toHaveBeenCalled();
    select.value = 'mine';
    select.dispatchEvent(new Event('change'));
    button('copy-shared-confirm').click();
    button('copy-shared-confirm').click();
    await flushPromises();
    expect(copyMock).toHaveBeenCalledTimes(1);
    expect(copyMock).toHaveBeenCalledWith('/s/public-link/copy', expect.objectContaining({
      method: 'POST', credentials: 'include', body: JSON.stringify({ fileId: 'file-id', targetFolderId: 'mine' }),
    }));
    expect(button('copy-shared-result')).not.toBeNull();
    expect(document.body.textContent).toContain('Notes (1).md');
    expect(mountTokenMock).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('keeps mobile save independent from a failed root copy', async () => {
    mediaState.compact = true;
    copyMock.mockRejectedValueOnce({ status: 409 });
    const wrapper = mount(SaveSharedControl, { attachTo: document.body, props: copyProps });
    await wrapper.get('[data-save-shared-trigger]').trigger('click');
    await flushPromises();
    expect(mountTokenMock).toHaveBeenCalledOnce();
    button('copy-shared-open').click();
    await flushPromises();
    button('copy-shared-confirm').click();
    await flushPromises();
    expect(copyMock).toHaveBeenCalledWith('/s/public-link/copy', expect.objectContaining({
      body: JSON.stringify({ fileId: 'file-id', targetFolderId: null }),
    }));
    expect(document.body.querySelector('[role="alert"]')).not.toBeNull();
    expect(button('copy-shared-result')).toBeNull();
    expect(removeMountMock).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('never loads the folder picker or starts a copy for a guest', async () => {
    authState.loggedIn = false;
    const wrapper = mount(SaveSharedControl, { attachTo: document.body, props: copyProps });
    await wrapper.get('[data-save-shared-trigger]').trigger('click');
    await flushPromises();
    expect(button('copy-shared-open')).toBeNull();
    expect(foldersMock).not.toHaveBeenCalled();
    expect(copyMock).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});
