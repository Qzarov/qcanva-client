// @vitest-environment jsdom
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useI18n } from '../../composables/useI18n';
import ActiveFiltersStrip, { formatScopeDisplayLabel, stripTagHash } from './ActiveFiltersStrip.vue';

enableAutoUnmount(afterEach);

describe('ActiveFiltersStrip (Variant A contextual scope & active filters)', () => {
  beforeEach(() => {
    useI18n().setLocale('ru');
  });

  it('normalizes scope display labels, strips legacy Q Disk, and strips # from tags', () => {
    expect(formatScopeDisplayLabel('Область: «Q Disk»')).toBe('');
    expect(formatScopeDisplayLabel('Q Disk')).toBe('');
    expect(formatScopeDisplayLabel('Q disk')).toBe('');
    expect(formatScopeDisplayLabel('Scope: “Поездки”')).toBe('Поездки');
    expect(stripTagHash('##закат')).toBe('закат');
  });

  it('stays hidden at rest when search is inactive and no filters are selected (even inside a folder)', () => {
    const wrapper = mount(ActiveFiltersStrip, {
      props: {
        types: [],
        tags: [],
        scopeLabel: 'Поездки',
        scopeMode: 'current',
        searchActive: false,
        dateLabel: null,
        favorites: false,
      },
    });
    expect(wrapper.find('[data-testid="active-filters-strip"]').exists()).toBe(false);
  });

  it('shows inline 2-segment scope toggle and results count when searchActive inside a folder, without duplicating scope chip', async () => {
    const wrapper = mount(ActiveFiltersStrip, {
      props: {
        scopeLabel: 'Поездки',
        scopeMode: 'current',
        searchActive: true,
        resultsCount: 7,
        types: [],
        tags: [],
      },
    });

    const strip = wrapper.get('[data-testid="active-filters-strip"]');
    const toggle = strip.get('[data-testid="afs-scope-toggle"]');
    expect(toggle.get('[data-s2-inline-scope="current"]').text()).toContain('В «Поездки»');
    expect(toggle.get('[data-s2-inline-scope="global"]').text()).toContain('Весь Q Space');
    expect(strip.get('[data-testid="afs-results-count"]').text()).toBe('Найдено: 7');
    expect(strip.find('[data-filter-chip-kind="scope"]').exists()).toBe(false);

    await toggle.get('[data-s2-inline-scope="global"]').trigger('click');
    expect(wrapper.emitted('update:scopeMode')?.[0]).toEqual(['global']);
    expect(wrapper.emitted('remove-scope')).toHaveLength(1);
  });

  it('omits scope toggle on Home (scopeLabel = null)', () => {
    const wrapper = mount(ActiveFiltersStrip, {
      props: {
        scopeLabel: null,
        searchActive: true,
        resultsCount: 12,
        types: ['pdf'],
        tags: [],
      },
    });

    expect(wrapper.find('[data-testid="afs-scope-toggle"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="afs-results-count"]').text()).toBe('Найдено: 12');
    expect(wrapper.text()).toContain('PDF');
  });

  it('renders removable chips for types, tags (WITHOUT #), date, favorites, and emits removal & reset-all', async () => {
    const wrapper = mount(ActiveFiltersStrip, {
      props: {
        scopeLabel: 'Поездки',
        scopeMode: 'current',
        types: ['photo', 'canvas'],
        tags: ['#природа', 'семья'],
        dateLabel: 'Май 2026',
        favorites: true,
      },
    });

    const strip = wrapper.get('[data-testid="active-filters-strip"]');
    expect(strip.get('[data-testid="afs-scope-toggle"]').text()).toContain('В «Поездки»');
    expect(strip.text()).toContain('Фото');
    expect(strip.text()).toContain('Канвасы');
    expect(strip.text()).toContain('природа');
    expect(strip.text()).toContain('семья');
    expect(strip.text()).toContain('Май 2026');
    expect(strip.text()).toContain('Избранное');
    expect(strip.text()).not.toContain('#');
    expect(strip.text()).not.toContain('Область:');

    await wrapper.get('[data-testid="active-filter-remove-type-photo"]').trigger('click');
    expect(wrapper.emitted('remove-type')?.[0]).toEqual(['photo']);

    await wrapper.get('[data-testid="active-filter-remove-tag-природа"]').trigger('click');
    expect(wrapper.emitted('remove-tag')?.[0]).toEqual(['природа']);

    await wrapper.get('[data-testid="active-filter-remove-date-date"]').trigger('click');
    expect(wrapper.emitted('remove-date')).toHaveLength(1);

    await wrapper.get('[data-testid="active-filter-remove-favorites-favorites"]').trigger('click');
    expect(wrapper.emitted('remove-favorites')).toHaveLength(1);

    const resetBtn = wrapper.get('[data-testid="active-filters-reset"]');
    expect(resetBtn.text()).toContain('Сбросить всё');
    await resetBtn.trigger('click');
    expect(wrapper.emitted('reset-all')).toHaveLength(1);
  });

  it('localizes labels cleanly in EN locale', () => {
    useI18n().setLocale('en');
    const wrapper = mount(ActiveFiltersStrip, {
      props: {
        scopeLabel: 'Trips',
        scopeMode: 'current',
        searchActive: true,
        resultsCount: 4,
        types: ['video', 'board'],
        favorites: true,
      },
    });

    expect(wrapper.text()).toContain('In "Trips"');
    expect(wrapper.text()).toContain('All Q Space');
    expect(wrapper.text()).toContain('Found: 4');
    expect(wrapper.text()).toContain('Videos');
    expect(wrapper.text()).toContain('Boards');
    expect(wrapper.text()).toContain('Favorites');
    expect(wrapper.get('[data-testid="active-filters-reset"]').text()).toContain('Reset all');
  });

  it('on mobile (<= 768px), omits scope switcher and results count while keeping removable filter chips (#9)', () => {
    const original = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query.includes('768px'),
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
      // With searchActive only (no filter chips), strip stays hidden on mobile
      const emptyMobile = mount(ActiveFiltersStrip, {
        props: {
          scopeLabel: 'Поездки',
          scopeMode: 'current',
          searchActive: true,
          resultsCount: 7,
          types: [],
          tags: [],
        },
      });
      expect(emptyMobile.find('[data-testid="active-filters-strip"]').exists()).toBe(false);

      // With active filter chips, strip shows chips + reset but omits scope toggle and count
      const mobile = mount(ActiveFiltersStrip, {
        props: {
          scopeLabel: 'Поездки',
          scopeMode: 'current',
          searchActive: true,
          resultsCount: 7,
          types: ['photo'],
          tags: ['отпуск'],
        },
      });
      const strip = mobile.get('[data-testid="active-filters-strip"]');
      expect(strip.find('[data-testid="afs-scope-toggle"]').exists()).toBe(false);
      expect(strip.find('[data-testid="afs-results-count"]').exists()).toBe(false);
      expect(strip.text()).toContain('Фото');
      expect(strip.text()).toContain('отпуск');
      expect(strip.find('[data-testid="active-filters-reset"]').exists()).toBe(true);
    } finally {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: original,
      });
    }
  });
});
