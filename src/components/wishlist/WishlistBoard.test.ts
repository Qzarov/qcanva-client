// @vitest-environment jsdom

import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useI18n } from '../../composables/useI18n';
import { useWinterTheme } from '../../composables/useWinterTheme';
import { useToast } from '../../composables/useToast';
import type { BoardItem } from '../../utils/wishlistBoard';

vi.mock('../../api/client', () => ({ uploadImage: vi.fn(), wishlists: {} }));

import WishlistBoard from './WishlistBoard.vue';

enableAutoUnmount(afterEach);

const item = (over: Partial<BoardItem> = {}): BoardItem => ({
  id: 'i1', title: 'Лампа', description: '', url: null, imageUrl: null, priority: 'normal',
  allowMultiple: false, fulfilled: false, order: 0, reservations: [], removedByOwner: false, ...over,
});
const base = {
  title: 'Мой ДР', eventDate: '2026-05-14', description: 'Привет', ownerName: 'Влад',
  showBack: true, showShare: true,
};
const ownerProps = (items: BoardItem[], extra: Record<string, unknown> = {}) =>
  ({ ...base, mode: 'owner' as const, canEdit: true, canReveal: true, items, ...extra });
const guestProps = (items: BoardItem[], extra: Record<string, unknown> = {}) =>
  ({ ...base, mode: 'guest' as const, canEdit: false, canReveal: false, showShare: false, items, ...extra });
const mountBoard = (props: Record<string, unknown>) => mount(WishlistBoard, { props: props as any, attachTo: document.body });

function makePointerEvent(type: string, init: MouseEventInit & { pointerType?: string; pointerId?: number } = {}) {
  const { pointerType = 'mouse', pointerId = 1, ...mouseInit } = init;
  return Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, ...mouseInit }), {
    pointerType,
    pointerId,
  });
}

beforeEach(() => {
  document.body.innerHTML = '';
  useI18n().setLocale('ru');
  useToast().toasts.value = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('WishlistBoard winter theme', () => {
  it('decorates only lit winter wishes and keeps their branches when filtering', async () => {
    const { winterEnabled } = useWinterTheme();
    const initial = winterEnabled.value;
    winterEnabled.value = true;
    try {
      const wrapper = mountBoard(ownerProps([
        item({ id: 'g0' }),
        item({ id: 'g1', priority: 'high', order: 1 }),
        item({ id: 'g2', priority: 'high', order: 2 }),
      ]));
      const kinds = () => wrapper.findAll('.wl-card.is-hot').map(card => card.get('.twig-growth').attributes('data-plant'));
      expect(wrapper.find('[data-filter="hot"] .wl-flame-canvas').exists()).toBe(true);
      expect(wrapper.find('.wl-card:not(.is-hot) .twig-growth').exists()).toBe(false);
      expect(wrapper.findAll('.rime-glint')).toHaveLength(2);
      const plants = kinds();
      expect(new Set(plants)).toEqual(new Set(['rowan', 'spruce']));
      await wrapper.get('[data-filter="hot"]').trigger('click');
      expect(kinds()).toEqual(plants);
      winterEnabled.value = false;
      await flushPromises();
      expect(wrapper.find('.twig-growth, .rime-glint').exists()).toBe(false);
      expect(wrapper.findAll('.wl-card.is-hot')).toHaveLength(2);
    } finally {
      winterEnabled.value = initial;
    }
  });

  it.each(['owner', 'guest'] as const)('shares the winter setting with the %s and preserves gift cards', async (mode) => {
    const { winterEnabled } = useWinterTheme();
    const initial = winterEnabled.value;
    const saved = localStorage.getItem('qcanva.winterTheme');
    winterEnabled.value = true;
    try {
      const props = mode === 'owner' ? ownerProps : guestProps;
      const wrapper = mountBoard(props([item()]));
      const toggle = wrapper.get('.wl-topbar [data-testid="wl-winter-toggle"]');
      const card = wrapper.get('.wl-card').element;
      expect(toggle.attributes('aria-label')).toBeTruthy();
      expect(toggle.attributes('aria-pressed')).toBe('true');
      expect(wrapper.classes()).toContain('wl-winter');
      expect(wrapper.find('.wl-snow').exists()).toBe(true);
      expect(wrapper.find('.wl-garland').exists()).toBe(true);

      await toggle.trigger('click');
      expect(winterEnabled.value).toBe(false);
      expect(toggle.attributes('aria-pressed')).toBe('false');
      expect(wrapper.classes()).not.toContain('wl-winter');
      expect(wrapper.find('.wl-snow, .wl-garland').exists()).toBe(false);
      expect(wrapper.get('.wl-card').element).toBe(card);

      await toggle.trigger('click');
      expect(wrapper.classes()).toContain('wl-winter');
      expect(wrapper.get('.wl-card').element).toBe(card);
    } finally {
      winterEnabled.value = initial;
      if (saved === null) localStorage.removeItem('qcanva.winterTheme');
      else localStorage.setItem('qcanva.winterTheme', saved);
    }
  });
});

describe('WishlistBoard owner topbar & headroom', () => {
  it('has icon-only back and share, add controls instead of FAB, and omits removed pills/counts', async () => {
    const wrapper = mountBoard(ownerProps([item()]));
    const back = wrapper.get('[data-testid="wl-back"]');
    const share = wrapper.get('[data-testid="wl-share"]');
    expect(back.text()).toBe('');
    expect(share.text()).toBe('');
    expect(back.attributes('aria-label')).toBeTruthy();
    expect(share.attributes('aria-label')).toBeTruthy();
    expect(wrapper.get('[data-testid="wl-topbar-title"]').text()).toBe('Мой ДР');
    expect(wrapper.get('[data-testid="wl-topbar-title"]').element.tagName).toBe('SPAN');
    expect(wrapper.findAll('h1')).toHaveLength(1);
    expect(wrapper.find('[data-testid="wl-download"]').exists()).toBe(false);
    expect(wrapper.find('select').exists()).toBe(false);

    expect(wrapper.find('[data-testid="wl-fab"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="wl-edit"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="wl-move-up"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="wl-move-down"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="wl-count"]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('Сюрприз');
    expect(wrapper.get('[data-testid="wl-card"]').text()).not.toContain('Подарок');

    expect(wrapper.find('[data-testid="wl-add-tile"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="wl-top-add"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="wl-topbar-add"]').exists()).toBe(true);

    await back.trigger('click');
    await share.trigger('click');
    expect(wrapper.emitted('back')).toHaveLength(1);
    expect(wrapper.emitted('share')).toHaveLength(1);
  });

  it('shows only «Все» and «Оч хочу» filters to the owner', () => {
    const wrapper = mountBoard(ownerProps([item()]));
    const filters = wrapper.findAll('[data-filter]').map((b) => b.attributes('data-filter'));
    expect(filters).toEqual(['all', 'hot']);
  });

  it('hides add controls and every edit control when the board is read-only', () => {
    const wrapper = mountBoard(ownerProps([item()], { canEdit: false, canReveal: false, showShare: false }));
    for (const id of ['wl-fab', 'wl-add-tile', 'wl-top-add', 'wl-topbar-add', 'wl-share', 'wl-edit', 'wl-fulfil', 'wl-delete', 'wl-hot-toggle', 'wl-spoil-eye']) {
      expect(wrapper.find(`[data-testid="${id}"]`).exists()).toBe(false);
    }
  });

  it('toggles .is-collapsed on wl-chrome-anchor on downward scroll and expands on upward scroll', async () => {
    const wrapper = mountBoard(ownerProps([item()]));
    const page = wrapper.element as HTMLElement;
    const anchor = wrapper.get('[data-testid="wl-chrome-anchor"]');
    expect(anchor.classes()).not.toContain('is-collapsed');

    page.scrollTop = 10;
    await wrapper.trigger('scroll');
    page.scrollTop = 60;
    await wrapper.trigger('scroll');
    expect(anchor.classes()).toContain('is-collapsed');

    page.scrollTop = 20;
    await wrapper.trigger('scroll');
    expect(anchor.classes()).not.toContain('is-collapsed');
  });
});

describe('WishlistBoard hero note', () => {
  it('collapses a long note and expands it with aria-expanded', async () => {
    const wrapper = mountBoard(ownerProps([item()], { description: 'строка\n'.repeat(40) }));
    const toggle = wrapper.get('[data-testid="wl-note-toggle"]');
    expect(toggle.attributes('aria-expanded')).toBe('false');
    expect(toggle.text()).toContain('Развернуть заметку и размеры');
    expect(wrapper.get('[data-testid="wl-note-body"]').classes()).toContain('is-collapsed');
    await toggle.trigger('click');
    expect(toggle.attributes('aria-expanded')).toBe('true');
    expect(toggle.text()).toContain('Свернуть заметку');
    expect(wrapper.get('[data-testid="wl-note-body"]').classes()).not.toContain('is-collapsed');
  });

  it('does not offer collapsing a short note', () => {
    const wrapper = mountBoard(ownerProps([item()]));
    expect(wrapper.find('[data-testid="wl-note-toggle"]').exists()).toBe(false);
  });

  it('measures note height via ResizeObserver and ignores the 360-char heuristic when layout size is known', async () => {
    const callbacks: Array<() => void> = [];
    const disconnect = vi.fn();
    const origRO = (globalThis as any).ResizeObserver;
    (globalThis as any).ResizeObserver = class {
      constructor(cb: () => void) { callbacks.push(cb); }
      observe() {}
      disconnect = disconnect;
    };
    let scrollH = 120;
    const origDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight');
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => scrollH });
    try {
      const wrapper = mountBoard(ownerProps([item()], { description: 'а'.repeat(400) }));
      await flushPromises();
      expect(wrapper.find('[data-testid="wl-note-toggle"]').exists()).toBe(false);

      scrollH = 220;
      callbacks.forEach((cb) => cb());
      await flushPromises();
      expect(wrapper.find('[data-testid="wl-note-toggle"]').exists()).toBe(true);
      wrapper.unmount();
      expect(disconnect).toHaveBeenCalled();
    } finally {
      (globalThis as any).ResizeObserver = origRO;
      if (origDesc) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', origDesc);
      else delete (HTMLElement.prototype as any).scrollHeight;
    }
  });
});

describe('WishlistBoard owner cards', () => {
  it('toggles hot priority in one click without opening a modal and renders an empty unlit glass bauble without inner flame', async () => {
    const wrapper = mountBoard(ownerProps([item()]));
    const hot = wrapper.get('[data-testid="wl-hot-toggle"]');
    expect(hot.attributes('aria-pressed')).toBe('false');
    expect(hot.find('.wl-corner-cold-hint .wl-bauble-hanger').exists()).toBe(true);
    expect(hot.find('.wl-corner-cold-glyph').exists()).toBe(false);
    await hot.trigger('click');
    expect(wrapper.emitted('toggle-hot')).toEqual([['i1']]);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('reveals the status after the spoil question and hides it again', async () => {
    const revealItem = vi.fn().mockResolvedValue({ reserved: true, count: 2 });
    const wrapper = mountBoard(ownerProps([item()], { revealItem }));
    const eye = wrapper.get('[data-testid="wl-spoil-eye"]');
    expect(eye.attributes('aria-label')).toBe('Узнать о бронировании');
    expect(eye.attributes('title')).toBe('Узнать о бронировании');
    expect(eye.text()).toBe('');
    await eye.trigger('click');
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    (document.querySelector('[data-spoil="status"]') as HTMLElement).click();
    await flushPromises();
    expect(revealItem).toHaveBeenCalledWith('i1', 'status');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    const status = wrapper.get('[data-testid="wl-reveal-box"]');
    expect(status.get('strong').text()).toBe('Статус брони');
    expect(status.text()).toContain('Забронировано (2)');
    await wrapper.get('[data-testid="wl-reveal-hide"]').trigger('click');
    expect(wrapper.find('[data-testid="wl-reveal-box"]').exists()).toBe(false);
  });

  it('shows who gives it, with notes, and "nobody" when empty', async () => {
    const revealItem = vi.fn()
      .mockResolvedValueOnce({ reserved: true, count: 1, reservations: [{ id: 'r', guestName: 'Маша', guestNote: 'я куплю', createdAt: '' }] })
      .mockResolvedValueOnce({ reserved: false, count: 0, reservations: [] });
    const wrapper = mountBoard(ownerProps([item(), item({ id: 'i2', title: 'Книга', order: 1 })], { revealItem }));
    await wrapper.findAll('[data-testid="wl-spoil-eye"]')[0]!.trigger('click');
    (document.querySelector('[data-spoil="who"]') as HTMLElement).click();
    await flushPromises();
    expect(wrapper.get('[data-testid="wl-reveal-box"] strong').text()).toBe('Дарители');
    expect(wrapper.get('[data-testid="wl-reveal-box"]').text()).toContain('Маша');
    expect(wrapper.get('[data-testid="wl-reveal-box"]').text()).toContain('я куплю');
    await wrapper.findAll('[data-testid="wl-spoil-eye"]')[1]!.trigger('click');
    (document.querySelector('[data-spoil="status"]') as HTMLElement).click();
    await flushPromises();
    expect(wrapper.findAll('[data-testid="wl-reveal-box"]')[1]!.text()).toContain('Пока никто не бронировал');
  });

  it('cancelling the spoil question reveals nothing', async () => {
    const revealItem = vi.fn();
    const wrapper = mountBoard(ownerProps([item()], { revealItem }));
    await wrapper.get('[data-testid="wl-spoil-eye"]').trigger('click');
    (document.querySelector('[data-spoil="cancel"]') as HTMLElement).click();
    await flushPromises();
    expect(revealItem).not.toHaveBeenCalled();
    expect(wrapper.find('[data-testid="wl-reveal-box"]').exists()).toBe(false);
  });

  it('has fulfill and icon-only delete in the owner footer; fulfill and delete emit', async () => {
    const wrapper = mountBoard(ownerProps([item()]));
    const row = wrapper.get('[data-testid="wl-owner-foot"]');
    const btns = row.findAll('button');
    expect(btns).toHaveLength(2);
    expect(btns[0]!.attributes('data-testid')).toBe('wl-fulfil');
    expect(btns[0]!.text()).toBe('Исполнено');
    expect(btns[1]!.attributes('data-testid')).toBe('wl-delete');
    expect(btns[1]!.text()).toBe('');
    expect(btns[1]!.attributes('aria-label')).toBe('Удалить');

    await wrapper.get('[data-testid="wl-fulfil"]').trigger('click');
    await wrapper.get('[data-testid="wl-delete"]').trigger('click');
    expect(wrapper.emitted('fulfill')).toEqual([['i1']]);
    expect(wrapper.emitted('remove')).toEqual([['i1']]);
  });

  it('opens edit modal on dblclick and Enter on desktop, and on single tap for coarse pointer ignoring buttons/links', async () => {
    const origMatchMedia = window.matchMedia;
    let coarseMatches = false;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn((query: string) => ({
        matches: query.includes('pointer: coarse') ? coarseMatches : false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    try {
      const wrapper = mountBoard(ownerProps([item({ url: 'https://ozon.ru/p/1' })]));
      const card = wrapper.get('[data-testid="wl-card"]');

      // Single click on desktop does not open edit
      await card.trigger('click');
      expect(document.querySelector('[role="dialog"]')).toBeNull();

      // Double-click opens edit
      await card.trigger('dblclick');
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
      (document.querySelector('[data-testid="modal-close"]') as HTMLElement).click();
      await flushPromises();
      expect(document.querySelector('[role="dialog"]')).toBeNull();

      // Enter key on card opens edit
      await card.trigger('keydown', { key: 'Enter' });
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
      (document.querySelector('[data-testid="modal-close"]') as HTMLElement).click();
      await flushPromises();
      expect(document.querySelector('[role="dialog"]')).toBeNull();

      // Coarse pointer: clicking buttons/links does NOT open edit, clicking card body DOES
      coarseMatches = true;
      await wrapper.get('[data-testid="wl-hot-toggle"]').trigger('click');
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      await wrapper.get('a.wl-store-link').trigger('click');
      expect(document.querySelector('[role="dialog"]')).toBeNull();

      await card.trigger('click');
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    } finally {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: origMatchMedia,
      });
    }
  });

  it('renders a photo card with a 4:3 box when there is an image, and a text card with .wl-corner-wedge otherwise', () => {
    const wrapper = mountBoard(ownerProps([
      item({ imageUrl: '/api/canvas/files/images/a.png' }),
      item({ id: 'i2', title: 'Без фото', order: 1 }),
    ], { resolveImage: (u: string) => `${u}?t=x` }));
    const cards = wrapper.findAll('[data-testid="wl-card"]');
    expect(cards[0]!.find('.wl-card-media img').attributes('src')).toBe('/api/canvas/files/images/a.png?t=x');
    expect(cards[0]!.find('.wl-corner-wedge').exists()).toBe(false);
    expect(cards[1]!.find('.wl-card-media').exists()).toBe(false);
    expect(cards[1]!.find('.wl-corner-wedge').exists()).toBe(true);
    expect(cards[1]!.text()).not.toContain('Подарок');
  });

  it('toggles long card description (>140 chars) with wl-desc-more and aria-expanded', async () => {
    const longDesc = 'Очень подробное описание подарка '.repeat(6);
    const wrapper = mountBoard(ownerProps([item({ description: longDesc })]));
    const moreBtn = wrapper.get('[data-testid="wl-desc-more"]');
    expect(moreBtn.attributes('aria-expanded')).toBe('false');
    expect(moreBtn.text()).toContain('Показать полностью');

    await moreBtn.trigger('click');
    expect(moreBtn.attributes('aria-expanded')).toBe('true');
    expect(moreBtn.text()).toContain('Свернуть');

    await moreBtn.trigger('click');
    expect(moreBtn.attributes('aria-expanded')).toBe('false');
    expect(moreBtn.text()).toContain('Показать полностью');
  });

  it('reorders with keyboard Alt+ArrowDown and Alt+ArrowUp', async () => {
    const wrapper = mountBoard(ownerProps([item(), item({ id: 'i2', title: 'Книга', order: 1 })]));
    const cards = wrapper.findAll('[data-testid="wl-card"]');
    await cards[0]!.trigger('keydown', { key: 'ArrowDown', altKey: true });
    await cards[1]!.trigger('keydown', { key: 'ArrowUp', altKey: true });
    expect(wrapper.emitted('reorder')).toEqual([[['i2', 'i1']], [['i2', 'i1']]]);
  });

  describe('pointer drag', () => {
    /** jsdom has no layout: one column of 200px cards, 300px wide, the grid at the window origin. */
    const dragBoard = () => {
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(200);
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(300);
      const wrapper = mountBoard(ownerProps([item(), item({ id: 'i2', title: 'Книга', order: 1 }), item({ id: 'i3', title: 'Чай', order: 2 })]));
      const card = wrapper.get('.wl-slot[data-slot-id="i1"] [data-testid="wl-card"]').element as HTMLElement;
      const fire = (type: string, clientY: number, over: Record<string, unknown> = {}) =>
        (type === 'pointerdown' ? card : window).dispatchEvent(makePointerEvent(type, { button: 0, clientX: 60, clientY, ...over }));
      const shown = () => wrapper.findAll('.wl-slot[data-slot-id^="i"]').map((slot) => slot.attributes('data-slot-id'));
      const touchMove = () => {
        const event = Object.assign(new Event('touchmove', { bubbles: true, cancelable: true }), { touches: [] });
        card.dispatchEvent(event);
        return event.defaultPrevented;
      };
      return { wrapper, fire, shown, touchMove };
    };

    it('reorders live under the mouse, cleans the proxy up and emits one reorder', async () => {
      const { wrapper, fire, shown } = dragBoard();
      fire('pointerdown', 40);
      fire('pointermove', 300);
      await flushPromises();
      expect(document.querySelector('.wl-drag-proxy')).not.toBeNull();
      expect(document.querySelector('.wl-drag-proxy [data-winter-snowdrift]')).toBeNull();
      expect(shown()).toEqual(['i2', 'i1', 'i3']);
      fire('pointerup', 300);
      await flushPromises();
      expect(document.querySelector('.wl-drag-proxy')).toBeNull();
      expect(document.body.classList.contains('wl-reordering')).toBe(false);
      expect(wrapper.emitted('reorder')).toEqual([[['i2', 'i1', 'i3']]]);
    });

    it('keeps the touch away from native scrolling only once the held card is lifted', async () => {
      vi.useFakeTimers();
      const { fire, touchMove } = dragBoard();
      fire('pointerdown', 40, { pointerType: 'touch' });
      expect(touchMove()).toBe(false);
      vi.advanceTimersByTime(330);
      expect(document.querySelector('.wl-drag-proxy')).not.toBeNull();
      expect(touchMove()).toBe(true);
      fire('pointerup', 40, { pointerType: 'touch' });
      expect(touchMove()).toBe(false);
    });

    it('returns the old order when the system cancels the gesture', async () => {
      vi.useFakeTimers();
      const { wrapper, fire, shown } = dragBoard();
      fire('pointerdown', 40, { pointerType: 'touch' });
      vi.advanceTimersByTime(330);
      fire('pointermove', 300, { pointerType: 'touch' });
      await flushPromises();
      expect(shown()).toEqual(['i2', 'i1', 'i3']);
      fire('pointercancel', 300, { pointerType: 'touch' });
      await flushPromises();
      expect(shown()).toEqual(['i1', 'i2', 'i3']);
      expect(document.querySelector('.wl-drag-proxy')).toBeNull();
      expect(wrapper.emitted('reorder')).toBeUndefined();
    });
  });

  it('renders an external link only for http(s) URLs', () => {
    const wrapper = mountBoard(ownerProps([
      item({ id: 'safe', url: 'https://ozon.ru/p/1' }),
      item({ id: 'unsafe', url: 'javascript:alert(1)', order: 1 }),
    ]));
    const cards = wrapper.findAll('[data-testid="wl-card"]');
    expect(cards[0]!.find('a.wl-store-link').attributes('href')).toBe('https://ozon.ru/p/1');
    expect(cards[1]!.find('a.wl-store-link').exists()).toBe(false);
  });
});

describe('WishlistBoard fulfilled section', () => {
  it('lists fulfilled wishes with «Вернуть» for the owner', async () => {
    const wrapper = mountBoard(ownerProps([item(), item({ id: 'f1', title: 'Готово', fulfilled: true, order: 1 })]));
    expect(wrapper.find('[data-testid="wl-unfulfil"]').exists()).toBe(false);
    const toggle = wrapper.get('[data-testid="wl-fulfilled-toggle"]');
    expect(toggle.attributes('aria-expanded')).toBe('false');
    await toggle.trigger('click');
    expect(toggle.attributes('aria-expanded')).toBe('true');
    await wrapper.get('[data-testid="wl-unfulfil"]').trigger('click');
    expect(wrapper.emitted('unfulfill')).toEqual([['f1']]);
  });

  it('is read-only for guests', async () => {
    const wrapper = mountBoard(guestProps([item({ id: 'f1', fulfilled: true })]));
    await wrapper.get('[data-testid="wl-fulfilled-toggle"]').trigger('click');
    expect(wrapper.text()).toContain('Лампа');
    expect(wrapper.find('[data-testid="wl-unfulfil"]').exists()).toBe(false);
  });
});

describe('WishlistBoard guest mode', () => {
  const guestItems = () => [
    item({ id: 'free', title: 'Свободный', order: 0 }),
    item({ id: 'taken', title: 'Занятый', order: 1, reservations: [{ id: 'r1', guestName: 'Олег', guestNote: 'мой', isMine: false }] }),
    item({ id: 'mine', title: 'Мой', order: 2, reservations: [{ id: 'r2', guestName: 'Маша', guestNote: null, isMine: true }] }),
    item({ id: 'multi', title: 'Много', order: 3, allowMultiple: true, priority: 'high', reservations: [{ id: 'r3', guestName: 'Дима', guestNote: null, isMine: false }] }),
    item({ id: 'gone', title: 'Убранный', order: 4, removedByOwner: true, reservations: [{ id: 'r4', guestName: 'Маша', guestNote: null, isMine: true }] }),
  ];
  const titles = (w: ReturnType<typeof mountBoard>) => w.findAll('[data-testid="wl-card"] .wl-card-title').map((n) => n.text());

  it('offers the four filters and filters free / mine / hot', async () => {
    const wrapper = mountBoard(guestProps(guestItems()));
    expect(wrapper.findAll('[data-filter]').map((b) => b.attributes('data-filter'))).toEqual(['all', 'free', 'hot', 'mine']);
    expect(titles(wrapper)).toEqual(['Свободный', 'Занятый', 'Мой', 'Много']);
    await wrapper.get('[data-filter="free"]').trigger('click');
    expect(titles(wrapper)).toEqual(['Свободный', 'Много']);
    await wrapper.get('[data-filter="mine"]').trigger('click');
    expect(titles(wrapper)).toEqual(['Мой']);
    await wrapper.get('[data-filter="hot"]').trigger('click');
    expect(titles(wrapper)).toEqual(['Много']);
  });

  it('puts the guest badge into the title row, and over the photo when there is one', () => {
    const own = [{ id: 'r', guestName: 'Маша', guestNote: null, isMine: true }];
    const wrapper = mountBoard(guestProps([
      item({ id: 'plain', reservations: own }),
      item({ id: 'photo', order: 1, imageUrl: 'https://img.test/1.png', reservations: own }),
      item({ id: 'other', order: 2, reservations: [{ ...own[0]!, isMine: false }] }),
    ]));
    const badge = (id: string, place: string) => wrapper.find(`.wl-card[data-item-id="${id}"] ${place} [data-testid="wl-mine-badge"]`).exists();
    expect([badge('plain', '.wl-card-head'), badge('plain', '.wl-card-corners')]).toEqual([true, false]);
    expect([badge('photo', '.wl-card-head'), badge('photo', '.wl-card-corners')]).toEqual([false, true]);
    expect(wrapper.find('.wl-card[data-item-id="other"] [data-testid="wl-mine-badge"]').exists()).toBe(false);
  });

  it('shows the removed-by-owner notice separately from the cards', () => {
    const wrapper = mountBoard(guestProps(guestItems()));
    const section = wrapper.get('[data-testid="wl-removed-section"]');
    expect(section.text()).toContain('Убрано владельцем (бронь осталась)');
    expect(section.text()).toContain('Убранный');
    expect(titles(wrapper)).not.toContain('Убранный');
  });

  it('shows reservers as pills and the right action per card', () => {
    const wrapper = mountBoard(guestProps(guestItems()));
    const cards = wrapper.findAll('[data-testid="wl-card"]');
    expect(cards[0]!.find('[data-testid="wl-book"]').exists()).toBe(true);
    expect(cards[1]!.find('[data-testid="wl-taken"]').attributes('disabled')).toBeDefined();
    expect(cards[1]!.text()).toContain('Олег');
    expect(cards[1]!.text()).toContain('мой');
    expect(cards[2]!.find('[data-testid="wl-unbook"]').exists()).toBe(true);
    expect(cards[3]!.text()).toContain('Можно дарить несколько');
    expect(cards[3]!.text()).toContain('Уже берут: 1');
    expect(cards[3]!.find('[data-testid="wl-book"]').exists()).toBe(true);
  });

  it('books through the reserve modal and unbooks with an emit', async () => {
    const reserveItem = vi.fn().mockResolvedValue(undefined);
    const wrapper = mountBoard(guestProps(guestItems(), { reserveItem }));
    await wrapper.findAll('[data-testid="wl-book"]')[0]!.trigger('click');
    const name = document.querySelector('[data-testid="reserve-name"]') as HTMLInputElement;
    name.value = 'Катя';
    name.dispatchEvent(new Event('input'));
    (document.querySelector('[data-testid="reserve-confirm"]') as HTMLElement).click();
    await flushPromises();
    expect(reserveItem).toHaveBeenCalledWith('free', { guestName: 'Катя', guestNote: null });
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    await wrapper.get('[data-testid="wl-unbook"]').trigger('click');
    expect(wrapper.emitted('unbook')).toEqual([['mine', 'r2']]);
  });

  it('keeps the reserve modal open and says why when the reservation fails', async () => {
    const reserveItem = vi.fn().mockRejectedValue(new Error('сеть упала'));
    const wrapper = mountBoard(guestProps(guestItems(), { reserveItem }));
    await wrapper.findAll('[data-testid="wl-book"]')[0]!.trigger('click');
    const name = document.querySelector('[data-testid="reserve-name"]') as HTMLInputElement;
    name.value = 'Катя';
    name.dispatchEvent(new Event('input'));
    (document.querySelector('[data-testid="reserve-confirm"]') as HTMLElement).click();
    await flushPromises();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(useToast().toasts.value.map((t) => t.message)).toContain('сеть упала');
  });

  it('never shows owner controls or the eye to a guest', () => {
    const wrapper = mountBoard(guestProps(guestItems()));
    for (const id of ['wl-fab', 'wl-add-tile', 'wl-top-add', 'wl-topbar-add', 'wl-spoil-eye', 'wl-hot-toggle', 'wl-fulfil', 'wl-delete']) {
      expect(wrapper.find(`[data-testid="${id}"]`).exists()).toBe(false);
    }
  });
});

describe('WishlistBoard add flow (failure keeps the input)', () => {
  const openAdd = async (saveItem: ReturnType<typeof vi.fn>, triggerTestId: 'wl-add-tile' | 'wl-top-add' = 'wl-add-tile') => {
    const wrapper = mountBoard(ownerProps([], { saveItem }));
    await wrapper.get(`[data-testid="${triggerTestId}"]`).trigger('click');
    const title = document.querySelector('[data-testid="item-title"]') as HTMLInputElement;
    title.value = 'Лампа';
    title.dispatchEvent(new Event('input'));
    return { wrapper, title };
  };

  it('submits priority: "high" when adding a wish while filter === "hot"', async () => {
    const saveItem = vi.fn().mockResolvedValue(undefined);
    const wrapper = mountBoard(ownerProps([], { saveItem }));
    await wrapper.get('[data-filter="hot"]').trigger('click');
    await wrapper.get('[data-testid="wl-top-add"]').trigger('click');
    const title = document.querySelector('[data-testid="item-title"]') as HTMLInputElement;
    title.value = 'Срочный подарок';
    title.dispatchEvent(new Event('input'));
    (document.querySelector('[data-testid="item-save"]') as HTMLElement).click();
    await flushPromises();
    expect(saveItem).toHaveBeenCalledWith(null, expect.objectContaining({ title: 'Срочный подарок', priority: 'high' }));
  });

  it('keeps the typed wish and shows the error when «Сохранить и добавить ещё» fails', async () => {
    const saveItem = vi.fn().mockRejectedValue(new Error('сервер недоступен'));
    const { title } = await openAdd(saveItem);
    (document.querySelector('[data-testid="item-save-more"]') as HTMLElement).click();
    await flushPromises();
    expect(saveItem).toHaveBeenCalledWith(null, expect.objectContaining({ title: 'Лампа' }));
    expect(title.value).toBe('Лампа');
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(useToast().toasts.value.map((t) => t.message)).toContain('сервер недоступен');
  });

  it('resets the form only after a successful «Сохранить и добавить ещё»', async () => {
    const saveItem = vi.fn().mockResolvedValue(undefined);
    const { title } = await openAdd(saveItem);
    (document.querySelector('[data-testid="item-save-more"]') as HTMLElement).click();
    await flushPromises();
    expect(title.value).toBe('');
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('closes the modal after a plain successful save and keeps wl-add-tile mounted', async () => {
    const saveItem = vi.fn().mockResolvedValue(undefined);
    const { wrapper } = await openAdd(saveItem, 'wl-top-add');
    expect(wrapper.find('[data-testid="wl-add-tile"]').exists()).toBe(true);
    expect(document.querySelector('.ui-modal-backdrop.wl-modal-backdrop')).not.toBeNull();
    expect(document.querySelector('.ui-modal-backdrop')).not.toBeNull();
    (document.querySelector('[data-testid="item-save"]') as HTMLElement).click();
    await flushPromises();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(wrapper.find('[data-testid="wl-add-tile"]').exists()).toBe(true);
  });
});
