// @vitest-environment jsdom

import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { reactive } from 'vue';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { useToast } from '../composables/useToast';

const api = vi.hoisted(() => ({
  getPublic: vi.fn(),
  reservePublic: vi.fn(),
  cancelPublic: vi.fn(),
  refreshPublicImageToken: vi.fn(),
}));
const route = reactive({ params: { token: 'tok1' }, query: {} });
vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  wishlists: api,
}));
vi.mock('vue-router', () => ({ useRoute: () => route }));
vi.mock('../composables/useDocumentTitle', () => ({ useDocumentTitle: () => undefined }));

import { ApiError } from '../api/client';
import PublicWishlistView from './PublicWishlistView.vue';

enableAutoUnmount(afterEach);

const reservation = (over = {}) => ({ id: 'r1', guestName: 'Олег', guestNote: null, isMine: false, createdAt: '2026-01-01T00:00:00Z', ...over });
const guestItem = (over = {}) => ({
  id: 'i1', title: 'Лампа', description: '', url: null, imageUrl: null, priority: 'normal', allowMultiple: false,
  fulfilled: false, order: 0, createdAt: '2026-01-01T00:00:00Z', isMine: false, removedByOwner: false, reservations: [], ...over,
});
const guestSnapshot = (items: unknown[] = [guestItem()], over: Record<string, unknown> = {}) => ({
  viewerMode: 'guest', id: 't1', title: 'Мой ДР', description: '', eventDate: null, ownerName: 'Влад',
  imageToken: 'img', imageTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(), items, ...over,
});
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
async function withVisibility(state: DocumentVisibilityState, fn: () => Promise<void>) {
  const original = Object.getOwnPropertyDescriptor(document, 'visibilityState');
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  try {
    await fn();
  } finally {
    if (original) Object.defineProperty(document, 'visibilityState', original);
    else delete (document as { visibilityState?: unknown }).visibilityState;
  }
}
const stubs = { 'router-link': { props: ['to'], template: '<a :href="to"><slot /></a>' } };
const mountView = () => mount(PublicWishlistView, { global: { stubs }, attachTo: document.body });

const book = async (wrapper: ReturnType<typeof mountView>) => {
  await wrapper.get('[data-testid="wl-book"]').trigger('click');
  const name = document.querySelector('[data-testid="reserve-name"]') as HTMLInputElement;
  name.value = 'Катя';
  name.dispatchEvent(new Event('input'));
  (document.querySelector('[data-testid="reserve-confirm"]') as HTMLElement).click();
  await flushPromises();
};

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  route.params.token = 'tok1';
  localStorage.clear();
  document.body.innerHTML = '';
  useToast().toasts.value = [];
});
afterEach(() => vi.useRealTimers());

describe('PublicWishlistView', () => {
  it('shows a friendly state on 404', async () => {
    api.getPublic.mockRejectedValue(new ApiError(404, 'Not found'));
    const wrapper = mountView();
    await flushPromises();
    expect(wrapper.get('[data-testid="wl-not-found"]').text()).toBe('Ссылка не работает или вишлист закрыт');
    expect(wrapper.find('[data-testid="wl-card"]').exists()).toBe(false);
  });

  it('asks for the page anonymously with the stored claims when link->template is cached', async () => {
    localStorage.setItem('qspace:wishlist-link:tok1', 't1');
    localStorage.setItem('qspace:wishlist-claims:t1', JSON.stringify([{ itemId: 'i1', reservationId: 'r9', claimToken: 'ct-old', createdAt: '' }]));
    api.getPublic.mockResolvedValue(guestSnapshot());
    mountView();
    await flushPromises();
    expect(api.getPublic).toHaveBeenCalledTimes(1);
    expect(api.getPublic).toHaveBeenCalledWith('tok1', ['ct-old']);
  });

  it('sends template claims on a second token via one silent refetch when uncached', async () => {
    localStorage.setItem('qspace:wishlist-claims:t1', JSON.stringify([{ itemId: 'i1', reservationId: 'r9', claimToken: 'ct-old', createdAt: '' }]));
    route.params.token = 'tok2';
    api.getPublic
      .mockResolvedValueOnce(guestSnapshot())
      .mockResolvedValueOnce(guestSnapshot([guestItem({ reservations: [reservation({ id: 'r9', guestName: 'Катя', isMine: true })] })]));
    const wrapper = mountView();
    await flushPromises();
    expect(api.getPublic).toHaveBeenCalledTimes(2);
    expect(api.getPublic.mock.calls[0]).toEqual(['tok2', []]);
    expect(api.getPublic.mock.calls[1]).toEqual(['tok2', ['ct-old']]);
    expect(localStorage.getItem('qspace:wishlist-link:tok2')).toBe('t1');
    expect(wrapper.find('[data-testid="wl-unbook"]').exists()).toBe(true);
  });

  it('shows the read-only banner to the owner and no booking buttons', async () => {
    api.getPublic.mockResolvedValue({ ...guestSnapshot([]), viewerMode: 'owner', items: [{ ...guestItem(), archivedAt: null }] });
    const wrapper = mountView();
    await flushPromises();
    expect(wrapper.get('[data-testid="wl-owner-banner"]').text()).toContain('Это ваш вишлист — брони скрыты, чтобы не испортить сюрприз');
    expect(wrapper.get('[data-testid="wl-open-edit"]').attributes('href')).toBe('/templates/t1');
    expect(wrapper.find('[data-testid="wl-book"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="wl-fab"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="wl-add-tile"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="wl-top-add"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="wl-topbar-add"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="wl-spoil-eye"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="wl-back"]').exists()).toBe(false);
  });

  it('stores the claim under templateId after reserving and sends it on the reload', async () => {
    api.getPublic.mockResolvedValue(guestSnapshot());
    api.reservePublic.mockResolvedValue({ claimToken: 'ct-new', reservation: reservation({ id: 'r7', guestName: 'Катя', isMine: true }) });
    const wrapper = mountView();
    await flushPromises();
    await book(wrapper);
    expect(api.reservePublic).toHaveBeenCalledWith('tok1', 'i1', { guestName: 'Катя', guestNote: null });
    expect(localStorage.getItem('qspace:wishlist-link:tok1')).toBe('t1');
    expect(localStorage.getItem('qspace:wishlist-claims:tok1')).toBeNull();
    expect(JSON.parse(localStorage.getItem('qspace:wishlist-claims:t1')!)).toEqual([
      expect.objectContaining({ itemId: 'i1', reservationId: 'r7', claimToken: 'ct-new' }),
    ]);
    expect(api.getPublic).toHaveBeenCalledTimes(2);
    expect(api.getPublic.mock.calls[1]).toEqual(['tok1', ['ct-new']]);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('on 409 says it is taken, reloads and closes the modal', async () => {
    api.getPublic.mockResolvedValue(guestSnapshot());
    api.reservePublic.mockRejectedValue(new ApiError(409, 'Conflict'));
    const wrapper = mountView();
    await flushPromises();
    await book(wrapper);
    expect(useToast().toasts.value.map((t) => t.message)).toContain('Этот подарок уже забронировали');
    expect(api.getPublic).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem('qspace:wishlist-claims:t1')).toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('on 403 closes the modal, reloads into the owner banner and shows no error toast', async () => {
    api.getPublic
      .mockResolvedValueOnce(guestSnapshot())
      .mockResolvedValueOnce(guestSnapshot([], { viewerMode: 'owner' }));
    api.reservePublic.mockRejectedValue(new ApiError(403, 'Forbidden'));
    const wrapper = mountView();
    await flushPromises();
    await book(wrapper);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(api.getPublic).toHaveBeenCalledTimes(2);
    expect(wrapper.get('[data-testid="wl-owner-banner"]').text()).toContain('Это ваш вишлист');
    expect(useToast().toasts.value).toEqual([]);
  });

  it('cancels with the matching claim token and forgets it', async () => {
    localStorage.setItem('qspace:wishlist-link:tok1', 't1');
    localStorage.setItem('qspace:wishlist-claims:t1', JSON.stringify([{ itemId: 'i1', reservationId: 'r7', claimToken: 'ct-7', createdAt: '' }]));
    api.getPublic.mockResolvedValue(guestSnapshot([guestItem({ reservations: [reservation({ id: 'r7', guestName: 'Катя', isMine: true })] })]));
    api.cancelPublic.mockResolvedValue({ cancelled: true, itemId: 'i1', reservationId: 'r7' });
    const wrapper = mountView();
    await flushPromises();
    await wrapper.get('[data-testid="wl-unbook"]').trigger('click');
    await flushPromises();
    expect(api.cancelPublic).toHaveBeenCalledWith('tok1', 'r7', 'ct-7');
    expect(JSON.parse(localStorage.getItem('qspace:wishlist-claims:t1')!)).toEqual([]);
  });

  it('refreshes once when the tab becomes visible, without overlapping requests', async () => {
    vi.useFakeTimers();
    api.getPublic.mockResolvedValue(guestSnapshot());
    mountView();
    await flushPromises();
    expect(api.getPublic).toHaveBeenCalledTimes(1);
    await withVisibility('visible', async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(400);
      await flushPromises();
    });
    expect(api.getPublic).toHaveBeenCalledTimes(2);
  });

  it('clears error and shows the board after a silent refresh succeeds', async () => {
    vi.useFakeTimers();
    api.getPublic.mockRejectedValueOnce(new Error('Сеть недоступна')).mockResolvedValueOnce(guestSnapshot());
    const wrapper = mountView();
    await flushPromises();
    expect(wrapper.text()).toContain('Сеть недоступна');
    expect(wrapper.find('[data-testid="wl-card"]').exists()).toBe(false);
    await withVisibility('visible', async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(400);
      await flushPromises();
    });
    expect(wrapper.find('[data-testid="wl-card"]').exists()).toBe(true);
    expect(wrapper.text()).not.toContain('Сеть недоступна');
  });

  it('ignores a slow load for the old token when the token switches', async () => {
    const slow1 = deferred<ReturnType<typeof guestSnapshot>>();
    const fast2 = deferred<ReturnType<typeof guestSnapshot>>();
    api.getPublic.mockReturnValueOnce(slow1.promise).mockReturnValueOnce(fast2.promise);
    const wrapper = mountView();
    await flushPromises();
    route.params.token = 'tok2';
    await flushPromises();
    slow1.resolve(guestSnapshot([], { id: 't1', title: 'Старый' }));
    await flushPromises();
    expect(wrapper.find('.resource-loader').exists()).toBe(true);
    fast2.resolve(guestSnapshot([], { id: 't2', title: 'Новый' }));
    await flushPromises();
    expect(wrapper.find('.resource-loader').exists()).toBe(false);
    expect(wrapper.get('[data-testid="wl-topbar-title"]').text()).toBe('Новый');
    expect(localStorage.getItem('qspace:wishlist-link:tok1')).toBeNull();
    expect(localStorage.getItem('qspace:wishlist-link:tok2')).toBe('t2');
  });

  it('does not start a queued reloadAfter fetch after unmount', async () => {
    vi.useFakeTimers();
    const slow = deferred<ReturnType<typeof guestSnapshot>>();
    api.getPublic.mockReturnValueOnce(slow.promise).mockResolvedValue(guestSnapshot());
    const wrapper = mountView();
    await withVisibility('visible', async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(350);
    });
    wrapper.unmount();
    slow.resolve(guestSnapshot());
    await flushPromises();
    expect(api.getPublic).toHaveBeenCalledTimes(1);
  });

  it('skips loading when route token is empty or undefined', async () => {
    (route.params as { token?: string }).token = undefined;
    mountView();
    await flushPromises();
    expect(api.getPublic).not.toHaveBeenCalled();
  });

  it('resets the image token cache when the token changes', async () => {
    const uuidA = '00000000-0000-0000-0000-000000000001.png';
    const uuidB = '00000000-0000-0000-0000-000000000002.png';
    api.getPublic
      .mockResolvedValueOnce(guestSnapshot([guestItem({ id: 'i1', imageUrl: `/api/interactive-templates/t1/images/${uuidA}` })], { id: 't1', imageToken: 'img-1' }))
      .mockResolvedValueOnce(guestSnapshot([guestItem({ id: 'i1', imageUrl: `/api/interactive-templates/t2/images/${uuidB}` })], { id: 't2', imageToken: 'img-2' }));
    const wrapper = mountView();
    await flushPromises();
    expect(wrapper.get('.wl-card-media img').attributes('src')).toContain('t=img-1');

    route.params.token = 'tok2';
    await flushPromises();
    expect(wrapper.get('.wl-card-media img').attributes('src')).toContain('t=img-2');
  });
});
