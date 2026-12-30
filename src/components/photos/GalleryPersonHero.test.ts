// @vitest-environment jsdom

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, describe, expect, it } from 'vitest';
import type { PersonSummary } from '../../api/photos';
import GalleryPersonHero from './GalleryPersonHero.vue';

function mkPerson(over: Partial<PersonSummary> = {}): PersonSummary {
  return {
    id: 'p-anya',
    name: 'Аня',
    count: 6,
    ownCount: 3,
    sharedCount: 3,
    pinned: true,
    hidden: false,
    birthDate: '1998-05-12',
    coverFaceId: 'f-1',
    thumbUrl: '/api/photos/faces/f-1/crop',
    ...over,
  };
}

describe('GalleryPersonHero', () => {
  let hostEl: HTMLElement | null = null;

  afterEach(() => {
    hostEl?.remove();
    hostEl = null;
  });

  it('renders .sib hero facts and teleports ONLY a single ⋯ menu trigger (no Back, no Joint, no top Merge)', async () => {
    hostEl = document.createElement('div');
    document.body.appendChild(hostEl);

    const person = mkPerson();
    const w = mount(GalleryPersonHero, {
      props: {
        people: [person],
        totalPhotos: 6,
        scope: 'all',
        actionsTo: hostEl,
      },
      attachTo: document.body,
    });

    const hero = w.get('[data-testid="person-hero"]');
    expect(hero.classes()).toContain('sib');
    expect(w.get('[data-testid="person-hero-name"]').text()).toBe('Аня');
    expect(hero.text()).toContain('6 фото');
    expect(hero.text()).toContain('3 общ.');
    expect(hero.text()).toContain('1998-05-12');

    // Teleported actions host contains strictly one ⋯ button
    const teleportedBtns = hostEl.querySelectorAll('button');
    expect(teleportedBtns).toHaveLength(1);
    const moreBtn = hostEl.querySelector('[data-testid="hero-more"]') as HTMLButtonElement | null;
    expect(moreBtn).toBeTruthy();
    expect(hostEl.textContent).not.toContain('Совместные');
    expect(hostEl.textContent).not.toContain('Объединить');

    moreBtn!.click();
    await nextTick();
    expect(w.emitted('more')).toHaveLength(1);
    expect(w.emitted('more')![0]![1]).toEqual(person);

    // Cover click emits pick-cover
    await w.get('[data-testid="person-hero-cover"]').trigger('click');
    expect(w.emitted('pick-cover')).toEqual([['p-anya']]);

    w.unmount();
  });

  it('supports inline rename via pencil button and skips emit when name is unchanged', async () => {
    const w = mount(GalleryPersonHero, {
      props: { people: [mkPerson()] },
      attachTo: document.body,
    });

    await w.get('[data-testid="person-hero-rename-btn"]').trigger('click');
    await nextTick();
    const input = w.get('[data-testid="person-hero-rename-input"]');
    await input.setValue('Анна Петрова');
    await input.trigger('keydown.enter');

    expect(w.emitted('rename')).toEqual([['p-anya', 'Анна Петрова']]);

    // Unchanged commit emits nothing
    await w.get('[data-testid="person-hero-rename-btn"]').trigger('click');
    await nextTick();
    await w.get('[data-testid="person-hero-rename-input"]').trigger('keydown.enter');
    expect(w.emitted('rename')).toHaveLength(1);

    w.unmount();
  });
});
