// @vitest-environment jsdom

import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { useToast } from '../composables/useToast';

const api = vi.hoisted(() => ({
  getPublic: vi.fn(),
  reservePublic: vi.fn(),
  cancelPublic: vi.fn(),
  refreshPublicImageToken: vi.fn(),
}));
vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  wishlists: api,
}));
vi.mock('vue-router', () => ({ useRoute: () => ({ params: { token: 'tok1' }, query: {} }) }));
vi.mock('../composables/useDocumentTitle', () => ({ useDocumentTitle: () => undefined }));

import { ApiError } from '../api/client';
import PublicWishlistView from './PublicWishlistView.vue';

enableAutoUnmount(afterEach);

const reservation = (over = {}) => ({ id: 'r1', guestName: 'Олег', guestNote: null, isMine: false, createdAt: '2026-01-01T00:00:00Z', ...over });
const guestItem = (over = {}) => ({
  id: 'i1', title: 'Лампа', description: '', url: null, imageUrl: null, priority: 'normal', allowMultiple: false,
  fulfilled: false, order: 0, createdAt: '2026-01-01T00:00:00Z', isMine: false, removedByOwner: false, reservations: [], ...over,
});
const guestSnapshot = (items: unknown[] = [guestItem()]) => ({
  viewerMode: 'guest', id: 't1', title: 'Мой ДР', description: '', eventDate: null, ownerName: 'Влад', revision: 1,
  imageToken: 'img', imageTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(), items,
});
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

  it('asks for the page anonymously with the stored claims', async () => {
    localStorage.setItem('qspace:wishlist-claims:tok1', JSON.stringify([{ itemId: 'i1', reservationId: 'r9', claimToken: 'ct-old', createdAt: '' }]));
    api.getPublic.mockResolvedValue(guestSnapshot());
    mountView();
    await flushPromises();
    expect(api.getPublic).toHaveBeenCalledWith('tok1', ['ct-old']);
  });

  it('shows the read-only banner to the owner and no booking buttons', async () => {
    api.getPublic.mockResolvedValue({ ...guestSnapshot([]), viewerMode: 'owner', items: [{ ...guestItem(), archivedAt: null }] });
    const wrapper = mountView();
    await flushPromises();
    expect(wrapper.get('[data-testid="wl-owner-banner"]').text()).toContain('Это ваш вишлист — брони скрыты, чтобы не испортить сюрприз');
    expect(wrapper.get('[data-testid="wl-open-edit"]').attributes('href')).toBe('/templates/t1');
    expect(wrapper.find('[data-testid="wl-book"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="wl-fab"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="wl-spoil-eye"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="wl-back"]').exists()).toBe(false);
  });

  it('stores the claim after reserving and sends it on the reload', async () => {
    api.getPublic.mockResolvedValue(guestSnapshot());
    api.reservePublic.mockResolvedValue({ claimToken: 'ct-new', reservation: reservation({ id: 'r7', guestName: 'Катя', isMine: true }) });
    const wrapper = mountView();
    await flushPromises();
    await book(wrapper);
    expect(api.reservePublic).toHaveBeenCalledWith('tok1', 'i1', { guestName: 'Катя', guestNote: null });
    expect(JSON.parse(localStorage.getItem('qspace:wishlist-claims:tok1')!)).toEqual([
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
    expect(localStorage.getItem('qspace:wishlist-claims:tok1')).toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('cancels with the matching claim token and forgets it', async () => {
    localStorage.setItem('qspace:wishlist-claims:tok1', JSON.stringify([{ itemId: 'i1', reservationId: 'r7', claimToken: 'ct-7', createdAt: '' }]));
    api.getPublic.mockResolvedValue(guestSnapshot([guestItem({ reservations: [reservation({ id: 'r7', guestName: 'Катя', isMine: true })] })]));
    api.cancelPublic.mockResolvedValue({ cancelled: true, itemId: 'i1', reservationId: 'r7' });
    const wrapper = mountView();
    await flushPromises();
    await wrapper.get('[data-testid="wl-unbook"]').trigger('click');
    await flushPromises();
    expect(api.cancelPublic).toHaveBeenCalledWith('tok1', 'r7', 'ct-7');
    expect(JSON.parse(localStorage.getItem('qspace:wishlist-claims:tok1')!)).toEqual([]);
  });

  it('refreshes once when the tab becomes visible, without overlapping requests', async () => {
    vi.useFakeTimers();
    api.getPublic.mockResolvedValue(guestSnapshot());
    mountView();
    await flushPromises();
    expect(api.getPublic).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(400);
    await flushPromises();
    expect(api.getPublic).toHaveBeenCalledTimes(2);
  });
});
