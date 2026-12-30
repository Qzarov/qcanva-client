// @vitest-environment jsdom

import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { defineComponent, KeepAlive, ref } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToast } from '../composables/useToast';
import { TAB_CONTEXT } from '../tabs/tabContext';

const api = vi.hoisted(() => ({
  get: vi.fn(), updateItem: vi.fn(), deleteItem: vi.fn(), reorder: vi.fn(), reveal: vi.fn(),
  addItem: vi.fn(), updateSettings: vi.fn(), reserveInternal: vi.fn(), cancelInternal: vi.fn(), confirm: vi.fn(),
}));
vi.mock('../api/client', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/client')>()), wishlists: api }));
import { ApiError } from '../api/client';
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
  viewerMode: 'owner', role, id: 't1', title: 'ДР', description: '', eventDate: null, ownerName: 'Влад',
  publicEnabled: true, publicToken: role === 'owner' ? 'tok' : null, imageToken: 'i', imageTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(), items,
});
const mountView = (tabSetTitle = vi.fn()) => mount(WishlistTemplateView, {
  attachTo: document.body,
  global: {
    provide: {
      [TAB_CONTEXT as symbol]: {
        key: 'tab-1',
        active: ref(true),
        registerAlias: vi.fn(),
        setTitle: tabSetTitle,
        setStatus: vi.fn(),
        setUnsent: vi.fn(),
        forget: vi.fn(),
      },
    },
  },
});

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  localStorage.clear();
  document.body.innerHTML = '';
  useToast().toasts.value = [];
});
afterEach(() => vi.useRealTimers());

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
    await wrapper.findAll('[data-testid="wl-card"]')[0]!.trigger('keydown', { key: 'ArrowDown', altKey: true });
    expect(api.reorder).toHaveBeenCalledWith('t1', ['b', 'a']);
    await flushPromises();
    expect(wrapper.findAll('[data-testid="wl-card"]').map((c) => c.attributes('data-item-id'))).toEqual(['a', 'b']);
  });

  it('editor: owner board without the reveal eye', async () => {
    api.get.mockResolvedValue(snapshot('edit'));
    const wrapper = mountView();
    await flushPromises();
    expect(wrapper.find('[data-testid="wl-fab"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="wl-add-tile"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="wl-top-add"]').exists()).toBe(true);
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
    expect(wrapper.find('[data-testid="wl-add-tile"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="wl-top-add"]').exists()).toBe(false);
    await wrapper.get('[data-testid="wl-book"]').trigger('click');
    const name = document.querySelector('[data-testid="reserve-name"]') as HTMLInputElement;
    name.value = 'Катя';
    name.dispatchEvent(new Event('input'));
    (document.querySelector('[data-testid="reserve-confirm"]') as HTMLElement).click();
    await flushPromises();
    expect(api.reserveInternal).toHaveBeenCalledWith('t1', 'a', { guestName: 'Катя', guestNote: null });
    expect(JSON.parse(localStorage.getItem('qspace:wishlist-claims:t1')!)[0].claimToken).toBe('ct');
  });

  it('sets the tab title via useTab().setTitle', async () => {
    const setTitle = vi.fn();
    api.get.mockResolvedValue(snapshot('owner'));
    mountView(setTitle);
    await flushPromises();
    expect(setTitle).toHaveBeenCalledWith('ДР');
  });

  it('owner: latest-wins generation counter prevents stale toggleHot rollback on rapid double-click', async () => {
    api.get.mockResolvedValue(snapshot('owner'));
    let reject1!: (e: Error) => void;
    let resolve2!: (v: unknown) => void;
    api.updateItem
      .mockReturnValueOnce(new Promise((_, r) => { reject1 = r; }))
      .mockReturnValueOnce(new Promise((r) => { resolve2 = r; }));
    const wrapper = mountView();
    await flushPromises();
    const hot = () => wrapper.findAll('[data-testid="wl-hot-toggle"]')[0]!;

    await hot().trigger('click');
    expect(hot().attributes('aria-pressed')).toBe('true');
    await hot().trigger('click');
    expect(hot().attributes('aria-pressed')).toBe('false');

    // Older failure must NOT revert newer click or show a toast
    reject1(new Error('stale fail'));
    await flushPromises();
    expect(hot().attributes('aria-pressed')).toBe('false');
    expect(useToast().toasts.value).toEqual([]);

    resolve2({ ...ownerItem('a', 0), priority: 'normal' });
    await flushPromises();
    expect(hot().attributes('aria-pressed')).toBe('false');
  });

  it('owner: a stale success arriving after the newest toggle settled does not poison the next rollback', async () => {
    api.get.mockResolvedValue(snapshot('owner'));
    let resolve1!: (v: unknown) => void;
    let resolve2!: (v: unknown) => void;
    let reject3!: (e: Error) => void;
    api.updateItem
      .mockReturnValueOnce(new Promise((r) => { resolve1 = r; }))
      .mockReturnValueOnce(new Promise((r) => { resolve2 = r; }))
      .mockReturnValueOnce(new Promise((_, r) => { reject3 = r; }));
    const wrapper = mountView();
    await flushPromises();
    const hot = () => wrapper.findAll('[data-testid="wl-hot-toggle"]')[0]!;

    await hot().trigger('click'); // → high (slow)
    await hot().trigger('click'); // → normal
    resolve2({ ...ownerItem('a', 0), priority: 'normal' });
    await flushPromises();
    resolve1({ ...ownerItem('a', 0), priority: 'high' }); // stale, after the newest settled
    await flushPromises();
    expect(hot().attributes('aria-pressed')).toBe('false');

    await hot().trigger('click'); // → high, then fails
    reject3(new Error('nope'));
    await flushPromises();
    expect(hot().attributes('aria-pressed')).toBe('false');
  });

  it('owner: toggles fulfilled optimistically and rolls back with a toast on failure', async () => {
    api.get.mockResolvedValue(snapshot('owner'));
    let rejectFulfil!: (e: Error) => void;
    api.updateItem.mockReturnValueOnce(new Promise((_, r) => { rejectFulfil = r; }));
    const wrapper = mountView();
    await flushPromises();

    await wrapper.findAll('[data-testid="wl-fulfil"]')[0]!.trigger('click');
    expect(wrapper.findAll('[data-testid="wl-card"]')).toHaveLength(1);
    expect(wrapper.get('[data-testid="wl-fulfilled-toggle"]').text()).toContain('(1)');

    rejectFulfil(new Error('не удалось исполнить'));
    await flushPromises();
    expect(wrapper.findAll('[data-testid="wl-card"]')).toHaveLength(2);
    expect(wrapper.get('[data-testid="wl-fulfilled-toggle"]').text()).toContain('(0)');
    expect(useToast().toasts.value.map((t) => t.message)).toContain('не удалось исполнить');
  });

  it('owner: reorder places fulfilled items after active ones and ignores stale reorder failures', async () => {
    api.get.mockResolvedValue(snapshot('owner', [
      ownerItem('a', 0),
      ownerItem('b', 1),
      ownerItem('f1', 0, { fulfilled: true }),
    ]));
    let reject1!: (e: Error) => void;
    let resolve2!: () => void;
    api.reorder
      .mockReturnValueOnce(new Promise((_, r) => { reject1 = r; }))
      .mockReturnValueOnce(new Promise<void>((r) => { resolve2 = r; }));
    const wrapper = mountView();
    await flushPromises();

    // First reorder: ['b', 'a'] -> must include fulfilled 'f1' in API payload so hub activeItems check passes
    await wrapper.findAll('[data-testid="wl-card"]')[0]!.trigger('keydown', { key: 'ArrowDown', altKey: true });
    expect(api.reorder).toHaveBeenNthCalledWith(1, 't1', ['b', 'a', 'f1']);
    // Second reorder before first settles: ['a', 'b'] -> ['a', 'b', 'f1']
    await wrapper.findAll('[data-testid="wl-card"]')[0]!.trigger('keydown', { key: 'ArrowDown', altKey: true });
    expect(api.reorder).toHaveBeenNthCalledWith(2, 't1', ['a', 'b', 'f1']);
    reject1(new Error('old reorder'));
    await flushPromises();
    expect(wrapper.findAll('[data-testid="wl-card"]').map((c) => c.attributes('data-item-id'))).toEqual(['a', 'b']);
    resolve2();
    await flushPromises();

    // Unfulfilling f1 puts it after active items ['a', 'b'] without colliding at order 0
    api.updateItem.mockResolvedValueOnce({ ...ownerItem('f1', 2), fulfilled: false });
    await wrapper.get('[data-testid="wl-fulfilled-toggle"]').trigger('click');
    await wrapper.get('[data-testid="wl-unfulfil"]').trigger('click');
    await flushPromises();
    expect(wrapper.findAll('[data-testid="wl-card"]').map((c) => c.attributes('data-item-id'))).toEqual(['a', 'b', 'f1']);
  });

  it('owner: recovers from 400 active-items mismatch on a stale tab by reloading and retrying reorder once', async () => {
    api.get
      .mockResolvedValueOnce(snapshot('owner', [
        ownerItem('a', 0),
        ownerItem('b', 1),
        ownerItem('stale-removed', 2),
      ]))
      .mockResolvedValueOnce(snapshot('owner', [
        ownerItem('a', 0),
        ownerItem('b', 1),
        ownerItem('c-added-elsewhere', 2),
        ownerItem('f1', 3, { fulfilled: true }),
      ]));
    api.reorder
      .mockRejectedValueOnce(new ApiError(400, 'itemIds must list every active item exactly once'))
      .mockResolvedValueOnce({ itemIds: ['b', 'a', 'c-added-elsewhere', 'f1'] });

    const wrapper = mountView();
    await flushPromises();

    // Move 'a' down past 'b': stale local list sends ['b', 'a', 'stale-removed'], gets 400, reloads, and retries with ['b', 'a', 'c-added-elsewhere', 'f1'].
    await wrapper.findAll('[data-testid="wl-card"]')[0]!.trigger('keydown', { key: 'ArrowDown', altKey: true });
    await flushPromises();

    expect(api.get).toHaveBeenCalledTimes(2);
    expect(api.reorder).toHaveBeenCalledTimes(2);
    expect(api.reorder).toHaveBeenNthCalledWith(1, 't1', ['b', 'a', 'stale-removed']);
    expect(api.reorder).toHaveBeenNthCalledWith(2, 't1', ['b', 'a', 'c-added-elsewhere', 'f1']);
    expect(wrapper.findAll('[data-testid="wl-card"]').map((c) => c.attributes('data-item-id'))).toEqual([
      'b',
      'a',
      'c-added-elsewhere',
    ]);
    expect(useToast().toasts.value).toHaveLength(0);
  });

  it('owner: stale background load resolving after reorder 400-recovery does not overwrite new order, and unmount suppresses toast', async () => {
    vi.useFakeTimers();
    let resolveBackgroundGet!: (value: any) => void;
    api.get
      .mockResolvedValueOnce(snapshot('owner', [ownerItem('a', 0), ownerItem('b', 1)]))
      .mockImplementationOnce(() => new Promise((r) => { resolveBackgroundGet = r; }))
      .mockResolvedValueOnce(snapshot('owner', [ownerItem('a', 0, { fulfilled: true }), ownerItem('b', 1), ownerItem('c', 2)]));
    api.reorder
      .mockRejectedValueOnce(new ApiError(400, 'itemIds must list every active item exactly once'))
      .mockResolvedValueOnce({ itemIds: ['b', 'c', 'a'] });

    const origDesc = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    const wrapper = mountView();
    try {
      await flushPromises();
      // Start background load(true) via visibilitychange BEFORE the user drags
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(350);
      expect(api.get).toHaveBeenCalledTimes(2);

      // User reorders while background load(true) is still in flight -> 400 -> fresh get -> 'a' became fulfilled, so retry sends ['b', 'c', 'a']
      await wrapper.findAll('[data-testid="wl-card"]')[0]!.trigger('keydown', { key: 'ArrowDown', altKey: true });
      await flushPromises();
      expect(api.reorder).toHaveBeenNthCalledWith(2, 't1', ['b', 'c', 'a']);

      // Now the older background load(true) resolves with stale pre-reorder snapshot: must be ignored without wedging inFlight
      resolveBackgroundGet(snapshot('owner', [ownerItem('a', 0), ownerItem('b', 1)]));
      await flushPromises();
      expect(wrapper.findAll('[data-testid="wl-card"]').map((c) => c.attributes('data-item-id'))).toEqual(['b', 'c']);

      // Unmount while a subsequent failing reorder is in flight: must NOT leak an error toast
      let rejectAfterUnmount!: (e: Error) => void;
      api.reorder.mockReturnValueOnce(new Promise((_, r) => { rejectAfterUnmount = r; }));
      await wrapper.findAll('[data-testid="wl-card"]')[0]!.trigger('keydown', { key: 'ArrowDown', altKey: true });
      wrapper.unmount();
      rejectAfterUnmount(new ApiError(400, 'itemIds must list every active item exactly once'));
      await flushPromises();
      expect(useToast().toasts.value).toHaveLength(0);
    } finally {
      if (origDesc) Object.defineProperty(document, 'visibilityState', origDesc);
      else delete (document as { visibilityState?: unknown }).visibilityState;
      vi.useRealTimers();
    }
  });

  it('refreshes debounced on visibilitychange and KeepAlive activation without overlapping loads', async () => {
    vi.useFakeTimers();
    api.get.mockResolvedValue(snapshot('owner'));
    const active = ref(true);
    const Host = defineComponent({
      components: { KeepAlive, WishlistTemplateView },
      setup() { return { active }; },
      template: `<KeepAlive><WishlistTemplateView v-if="active" /><div v-else /></KeepAlive>`,
    });
    const wrapper = mount(Host, { attachTo: document.body });
    await flushPromises();
    expect(api.get).toHaveBeenCalledTimes(1);

    const origDesc = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    try {
      document.dispatchEvent(new Event('visibilitychange'));
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(350);
      await flushPromises();
      expect(api.get).toHaveBeenCalledTimes(2);

      // Sleep and wake inside KeepAlive triggers one debounced refresh
      active.value = false;
      await flushPromises();
      active.value = true;
      await vi.advanceTimersByTimeAsync(350);
      await flushPromises();
      expect(api.get).toHaveBeenCalledTimes(3);
    } finally {
      if (origDesc) Object.defineProperty(document, 'visibilityState', origDesc);
      else delete (document as { visibilityState?: unknown }).visibilityState;
      wrapper.unmount();
    }
  });
});
