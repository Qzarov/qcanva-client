// @vitest-environment jsdom

import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import type { PersonSummary } from '../../api/photos';
import PeopleFilterStrip from './PeopleFilterStrip.vue';

function mkPerson(id: string, name: string, count: number, thumbUrl: string | null = `/api/photos/faces/${id}/crop`): PersonSummary {
  return {
    id,
    name,
    count,
    ownCount: count,
    sharedCount: 0,
    pinned: false,
    hidden: false,
    birthDate: null,
    coverFaceId: `f-${id}`,
    thumbUrl,
  };
}

describe('PeopleFilterStrip', () => {
  it('hides completely when there are 0 recognized people in scope', () => {
    const w = mount(PeopleFilterStrip, {
      props: { people: [], selectedIds: [] },
    });
    expect(w.find('[data-testid="people-filter-strip"]').exists()).toBe(false);
    w.unmount();
  });

  it('renders circular portrait medallions with name & count below and clean faces', () => {
    const people = [
      mkPerson('p-anya', 'Аня', 6),
      mkPerson('p-anon', '', 2, null),
    ];
    const w = mount(PeopleFilterStrip, {
      props: { people, selectedIds: [] },
    });

    const region = w.get('[data-testid="people-filter-strip"]');
    expect(region.attributes('role')).toBe('region');

    const chips = w.findAll('.pfs-chip');
    expect(chips).toHaveLength(2);

    // First chip: named portrait with image and zero overlay text inside .pfs-ava
    const first = chips[0]!;
    expect(first.attributes('aria-pressed')).toBe('false');
    expect(first.find('.pfs-ava img').exists()).toBe(true);
    expect(first.find('.pfs-ava').text().trim()).toBe('');
    expect(first.find('.pfs-name').text()).toBe('Аня');
    expect(first.find('.pfs-count').text()).toBe('6');

    // Second chip: unnamed fallback initial & muted caption
    const second = chips[1]!;
    expect(second.find('.pfs-ava-fallback').text()).toBe('?');
    expect(second.find('.pfs-name').classes()).toContain('is-unnamed');
    expect(second.find('.pfs-count').text()).toBe('2');

    w.unmount();
  });

  it('emits toggle on click, surfaces selected people first, and shows Reset medallion only at >= 2 selected', async () => {
    const people = [
      mkPerson('p-1', 'Аня', 6),
      mkPerson('p-2', 'Ваня', 3),
      mkPerson('p-3', 'Дима', 2),
    ];
    const w = mount(PeopleFilterStrip, {
      props: { people, selectedIds: [] },
    });

    // Click Дима -> emits toggle
    await w.get('[data-pfs-person="p-3"]').trigger('click');
    expect(w.emitted('toggle')).toEqual([['p-3']]);

    // 1 selected: surfaced first with check badge, no Reset medallion yet
    await w.setProps({ selectedIds: ['p-3'] });
    const ordered1 = w.findAll('.pfs-chip').map((c) => c.attributes('data-pfs-person'));
    expect(ordered1).toEqual(['p-3', 'p-1', 'p-2']);
    expect(w.get('[data-pfs-person="p-3"]').classes()).toContain('is-selected');
    expect(w.get('[data-pfs-person="p-3"]').attributes('aria-pressed')).toBe('true');
    expect(w.find('[data-pfs-person="p-3"] .pfs-check-dot').exists()).toBe(true);
    expect(w.find('[data-testid="people-filter-strip-clear"]').exists()).toBe(false);

    // 2 selected: shows circular Reset medallion and emits clear on click
    await w.setProps({ selectedIds: ['p-3', 'p-1'] });
    const clearBtn = w.get('[data-testid="people-filter-strip-clear"]');
    expect(clearBtn.find('.pfs-clear-disc').exists()).toBe(true);
    await clearBtn.trigger('click');
    expect(w.emitted('clear')).toHaveLength(1);

    // When showClear is false, Reset medallion is hidden even with >= 2 selected
    await w.setProps({ showClear: false });
    expect(w.find('[data-testid="people-filter-strip-clear"]').exists()).toBe(false);

    w.unmount();
  });
});
