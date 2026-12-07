// @vitest-environment jsdom
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useI18n } from '../../composables/useI18n';
import ActiveFiltersStrip, { formatScopeDisplayLabel, stripTagHash } from './ActiveFiltersStrip.vue';

enableAutoUnmount(afterEach);

describe('ActiveFiltersStrip (#8.4, #8.5, #7)', () => {
  beforeEach(() => {
    useI18n().setLocale('ru');
  });

  it('normalizes scope display labels and strips # from tags cleanly', () => {
    expect(formatScopeDisplayLabel('Область: «Q Disk»')).toBe('Q disk');
    expect(formatScopeDisplayLabel('Q Disk')).toBe('Q disk');
    expect(formatScopeDisplayLabel('Scope: “Поездки”')).toBe('Поездки');
    expect(stripTagHash('##закат')).toBe('закат');
  });

  it('does not render when no filters are active', () => {
    const wrapper = mount(ActiveFiltersStrip, {
      props: {
        types: [],
        tags: [],
        scopeLabel: null,
        dateLabel: null,
        favorites: false,
      },
    });
    expect(wrapper.find('[data-testid="active-filters-strip"]').exists()).toBe(false);
  });

  it('renders removable chips for scope, types, tags (WITHOUT #), date, favorites, and emits removal & reset-all', async () => {
    const wrapper = mount(ActiveFiltersStrip, {
      props: {
        scopeLabel: 'Q Disk',
        scopeMode: 'current',
        types: ['photo', 'canvas'],
        tags: ['#природа', 'семья'],
        dateLabel: 'Май 2026',
        favorites: true,
      },
    });

    const strip = wrapper.get('[data-testid="active-filters-strip"]');
    expect(strip.text()).toContain('Q disk');
    expect(strip.text()).toContain('Фото');
    expect(strip.text()).toContain('Канвасы');
    expect(strip.text()).toContain('природа');
    expect(strip.text()).toContain('семья');
    expect(strip.text()).toContain('Май 2026');
    expect(strip.text()).toContain('Избранное');
    expect(strip.text()).not.toContain('#');
    expect(strip.text()).not.toContain('Область:');

    await wrapper.get('[data-testid="active-filter-remove-scope-scope"]').trigger('click');
    expect(wrapper.emitted('remove-scope')).toHaveLength(1);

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
        types: ['video', 'board'],
        favorites: true,
      },
    });

    expect(wrapper.text()).toContain('Videos');
    expect(wrapper.text()).toContain('Boards');
    expect(wrapper.text()).toContain('Favorites');
    expect(wrapper.get('[data-testid="active-filters-reset"]').text()).toContain('Reset all');
  });
});
