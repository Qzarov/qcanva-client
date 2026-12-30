// @vitest-environment jsdom

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { describe, expect, it } from 'vitest';
import GalleryPeopleGrid, { type GalleryPerson } from './GalleryPeopleGrid.vue';

function mkPerson(over: Partial<GalleryPerson> & { id: string; name: string; count: number }): GalleryPerson {
  return {
    ownCount: over.count,
    sharedCount: 0,
    pinned: false,
    hidden: false,
    thumbUrl: `/api/photos/faces/${over.id}/crop`,
    ...over,
  };
}

describe('GalleryPeopleGrid', () => {
  it('renders TileBody 1:1 cards without .gpg-badge, instructional hint, or Select button', () => {
    const people: GalleryPerson[] = [
      mkPerson({ id: 'p-anya', name: 'Аня', count: 6, ownCount: 3, sharedCount: 3, pinned: true }),
      mkPerson({ id: 'p-dima', name: 'Дима', count: 3, ownCount: 0, sharedCount: 3 }),
      mkPerson({ id: 'p-anon', name: '', count: 2 }),
    ];

    const w = mount(GalleryPeopleGrid, {
      props: { people, scope: 'all', hiddenCount: 1 },
    });

    const cards = w.findAll('.q-tile.gpg-tile.gpg-card');
    expect(cards).toHaveLength(3);
    for (const card of cards) {
      expect(card.attributes('data-winter-frost')).toBeDefined();
      expect(card.attributes('data-winter-snowdrift')).toBeDefined();
    }

    // Visual debt removed: no rainbow badge, no instructional hint, no "Выбрать" button
    expect(w.find('.gpg-badge').exists()).toBe(false);
    expect(w.find('.gpg-sec-hint').exists()).toBe(false);
    expect(w.text()).not.toContain('Перетащите карточку');
    expect(w.findAll('button').some((b) => b.text().trim() === 'Выбрать')).toBe(false);

    // Scope-aware counts
    expect(w.get('[data-person-id="p-anya"] .gpg-count').text()).toContain('6 фото');
    expect(w.get('[data-person-id="p-anya"] .gpg-count').text()).toContain('3 общ.');
    expect(w.get('[data-person-id="p-dima"] .gpg-count').text()).toContain('общий Space');

    // Hidden people toggle button
    const hiddenBtn = w.find('.gpg-hidden-row button');
    expect(hiddenBtn.exists()).toBe(true);
    expect(hiddenBtn.text()).toContain('1');

    w.unmount();
  });

  it('supports inline rename on unnamed person card (Enter commits, Escape cancels)', async () => {
    const people = [mkPerson({ id: 'p-anon', name: '', count: 2 })];
    const w = mount(GalleryPeopleGrid, {
      props: { people },
      attachTo: document.body,
    });

    await w.get('[data-inline-rename="p-anon"]').trigger('click');
    await nextTick();
    const input = w.get('.gpg-inline-input');
    await input.setValue('Оля');
    await input.trigger('keydown.enter');

    expect(w.emitted('rename')).toEqual([['p-anon', 'Оля']]);
    expect(w.find('.gpg-inline-input').exists()).toBe(false);

    // Escape cancels without emitting
    await w.get('[data-inline-rename="p-anon"]').trigger('click');
    await nextTick();
    const input2 = w.get('.gpg-inline-input');
    await input2.setValue('Отмена');
    await input2.trigger('keydown.esc');
    expect(w.emitted('rename')).toHaveLength(1);

    w.unmount();
  });

  it('shows compact dismissible indexing pill without model internals and hides during multiselect', async () => {
    const people = [mkPerson({ id: 'p-anya', name: 'Аня', count: 6 })];
    const w = mount(GalleryPeopleGrid, {
      props: {
        people,
        indexing: { totalPhotos: 792, scannedPhotos: 648, pendingPhotos: 144, pendingClusterFaces: 0 },
      },
    });

    const pill = w.get('[data-testid="people-scan-status"]');
    expect(pill.text()).toContain('648 / 792');
    expect(pill.text().toLowerCase()).not.toContain('buffalo');

    // Hides automatically during multiselect
    await w.setProps({ multiSelectedIds: ['p-anya'] });
    expect(w.find('[data-testid="people-scan-status"]').exists()).toBe(false);

    // Reappears when multiselect cleared, and can be dismissed
    await w.setProps({ multiSelectedIds: [] });
    expect(w.find('[data-testid="people-scan-status"]').exists()).toBe(true);
    await w.get('[data-testid="people-scan-status"] button').trigger('click');
    expect(w.find('[data-testid="people-scan-status"]').exists()).toBe(false);

    w.unmount();
  });

  it('emits toggle-select on checkbox click and merge on drag-and-drop', async () => {
    const people = [
      mkPerson({ id: 'p-1', name: 'Аня', count: 6 }),
      mkPerson({ id: 'p-2', name: 'Ваня', count: 3 }),
    ];
    const w = mount(GalleryPeopleGrid, { props: { people } });

    await w.get('[data-person-id="p-1"] .gpg-chk').trigger('click');
    expect(w.emitted('toggle-select')).toEqual([['p-1']]);

    const dt = {
      effectAllowed: '',
      data: {} as Record<string, string>,
      setData(k: string, v: string) { this.data[k] = v; },
      getData(k: string) { return this.data[k] ?? ''; },
    };
    await w.get('[data-person-id="p-2"]').trigger('dragstart', { dataTransfer: dt });
    await w.get('[data-person-id="p-1"]').trigger('dragover', { dataTransfer: dt });
    await w.get('[data-person-id="p-1"]').trigger('drop', { dataTransfer: dt });

    expect(w.emitted('merge')).toEqual([['p-1', ['p-2']]]);
    w.unmount();
  });
});
