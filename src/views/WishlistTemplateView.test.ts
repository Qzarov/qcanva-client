// @vitest-environment jsdom

import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToast } from '../composables/useToast';

const api = vi.hoisted(() => ({
  get: vi.fn(), updateItem: vi.fn(), deleteItem: vi.fn(), reorder: vi.fn(), reveal: vi.fn(),
  addItem: vi.fn(), updateSettings: vi.fn(), reserveInternal: vi.fn(), cancelInternal: vi.fn(), confirm: vi.fn(),
}));
vi.mock('../api/client', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/client')>()), wishlists: api }));
vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { id: 't1' }, query: {} }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('../composables/useDocumentTitle', () => ({ useDocumentTitle: () => undefined }));
vi.mock('../composables/useResourceBackTarget', () => ({ useResourceBackTarget: () => ({ backTarget: { value: { to: '/', label: 'Назад' } } }) }));
vi.mock('../composables/appDialog', () => ({ confirmDialog: api.confirm }));
vi.mock('../components/wishlist/WishlistShareModal.vue', () => ({ default: { template: '<div data-testid="share-modal" />' } }));

import WishlistTemplateView from './WishlistTemplateView.vue';

enableAutoUnmount(afterEach);

const ownerItem = (id: string, order: number, over = {}) => ({
  id, title: `Желание ${id}`, description: '', url: null, imageUrl: null, priority: 'normal', allowMultiple: false,
  fulfilled: false, order, archivedAt: null, createdAt: '', ...over,
});
const snapshot = (role: 'owner' | 'edit', items = [ownerItem('a', 0), ownerItem('b', 1)]) => ({
  viewerMode: 'owner', role, id: 't1', title: 'ДР', description: '', eventDate: null, ownerName: 'Влад', revision: 1,
  publicEnabled: true, publicToken: role === 'owner' ? 'tok' : null, imageToken: 'i', imageTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(), items,
});
const mountView = () => mount(WishlistTemplateView, { attachTo: document.body });

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  localStorage.clear();
  document.body.innerHTML = '';
  useToast().toasts.value = [];
});

describe('WishlistTemplateView', () => {
  it('owner: toggles 🔥 optimistically and rolls back with a toast on failure', async () => {
    api.get.mockResolvedValue(snapshot('owner'));
    let fail!: (e: Error) => void;
    api.updateItem.mockReturnValue(new Promise((_, reject) => { fail = reject; }));
    const wrapper = mountView();
    await flushPromises();
    const hot = () => wrapper.findAll('[data-testid="wl-hot-toggle"]')[0]!;
    await hot().trigger('click');
    expect(hot().attributes('aria-pressed')).toBe('true');
    expect(api.updateItem).toHaveBeenCalledWith('t1', 'a', { priority: 'high' });
    fail(new Error('нет сети'));
    await flushPromises();
    expect(hot().attributes('aria-pressed')).toBe('false');
    expect(useToast().toasts.value.map((t) => t.message)).toContain('нет сети');
  });

  it('owner: deletes only after confirmation', async () => {
    api.get.mockResolvedValue(snapshot('owner'));
    api.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    api.deleteItem.mockResolvedValue(undefined);
    const wrapper = mountView();
    await flushPromises();
    await wrapper.findAll('[data-testid="wl-delete"]')[0]!.trigger('click');
    await flushPromises();
    expect(api.deleteItem).not.toHaveBeenCalled();
    await wrapper.findAll('[data-testid="wl-delete"]')[0]!.trigger('click');
    await flushPromises();
    expect(api.deleteItem).toHaveBeenCalledWith('t1', 'a');
    expect(wrapper.findAll('[data-testid="wl-card"]')).toHaveLength(1);
  });

  it('owner: sends the full active id list on reorder and rolls the order back on failure', async () => {
    api.get.mockResolvedValue(snapshot('owner'));
    api.reorder.mockRejectedValue(new Error('x'));
    const wrapper = mountView();
    await flushPromises();
    await wrapper.findAll('[data-testid="wl-move-down"]')[0]!.trigger('click');
    expect(api.reorder).toHaveBeenCalledWith('t1', ['b', 'a']);
    await flushPromises();
    expect(wrapper.findAll('[data-testid="wl-card"]').map((c) => c.attributes('data-item-id'))).toEqual(['a', 'b']);
  });

  it('editor: owner board without the reveal eye', async () => {
    api.get.mockResolvedValue(snapshot('edit'));
    const wrapper = mountView();
    await flushPromises();
    expect(wrapper.find('[data-testid="wl-fab"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="wl-spoil-eye"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="wl-share"]').exists()).toBe(true);
  });

  it('owner: the eye reveals through the hub', async () => {
    api.get.mockResolvedValue(snapshot('owner'));
    api.reveal.mockResolvedValue({ reserved: false, count: 0 });
    const wrapper = mountView();
    await flushPromises();
    await wrapper.findAll('[data-testid="wl-spoil-eye"]')[0]!.trigger('click');
    (document.querySelector('[data-spoil="status"]') as HTMLElement).click();
    await flushPromises();
    expect(api.reveal).toHaveBeenCalledWith('t1', 'a', 'status');
  });

  it('reader: guest board that reserves through the in-app route', async () => {
    api.get.mockResolvedValue({
      viewerMode: 'guest', role: 'read', id: 't1', title: 'ДР', description: '', eventDate: null, ownerName: 'Влад', revision: 1,
      publicEnabled: false, publicToken: null, imageToken: 'i', imageTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      items: [{ ...ownerItem('a', 0), isMine: false, removedByOwner: false, reservations: [] }],
    });
    api.reserveInternal.mockResolvedValue({ claimToken: 'ct', reservation: { id: 'r1', guestName: 'Катя', guestNote: null, isMine: true, createdAt: '' } });
    const wrapper = mountView();
    await flushPromises();
    expect(wrapper.find('[data-testid="wl-fab"]').exists()).toBe(false);
    await wrapper.get('[data-testid="wl-book"]').trigger('click');
    const name = document.querySelector('[data-testid="reserve-name"]') as HTMLInputElement;
    name.value = 'Катя';
    name.dispatchEvent(new Event('input'));
    (document.querySelector('[data-testid="reserve-confirm"]') as HTMLElement).click();
    await flushPromises();
    expect(api.reserveInternal).toHaveBeenCalledWith('t1', 'a', { guestName: 'Катя', guestNote: null });
    expect(JSON.parse(localStorage.getItem('qspace:wishlist-claims:t1')!)[0].claimToken).toBe('ct');
  });
});
