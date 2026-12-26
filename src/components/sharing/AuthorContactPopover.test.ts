// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';

const { listMock, suggestionsMock, createMock } = vi.hoisted(() => ({
  listMock: vi.fn(),
  suggestionsMock: vi.fn(),
  createMock: vi.fn(),
}));

vi.mock('../../api/client', async () => {
  const actual = await vi.importActual<typeof import('../../api/client')>('../../api/client');
  return {
    ...actual,
    contacts: {
      ...actual.contacts,
      list: listMock,
      suggestions: suggestionsMock,
      create: createMock,
    },
  };
});

import { resetContactsCache } from '../../composables/useContacts';
import AuthorContactPopover from './AuthorContactPopover.vue';

beforeEach(() => {
  document.body.innerHTML = '';
  resetContactsCache();
  listMock.mockReset().mockResolvedValue({ contacts: [] });
  suggestionsMock.mockReset().mockResolvedValue({ suggestions: [] });
  createMock.mockReset().mockResolvedValue({
    contacts: [{ id: 'c-1', email: null, name: null, userName: 'Аля', userId: 'u-alya', handle: 'alya', telegramUsername: null, createdAt: '' }],
  });
});

describe('AuthorContactPopover', () => {
  it('opens on LMB click, hides @telegram.invalid, adds to contacts, and emits filter-owner', async () => {
    const wrapper = mount(AuthorContactPopover, {
      props: {
        person: {
          id: 'u-alya',
          name: 'Аля',
          email: '12345@telegram.invalid',
          handle: 'alya_art',
          telegramUsername: 'alya_tg',
          isContact: false,
        },
        showFilter: true,
      },
      attachTo: document.body,
    });

    expect(wrapper.get('[data-author-contact-trigger]').text()).toBe('Аля');

    await wrapper.get('[data-author-contact-trigger]').trigger('click');
    await flushPromises();

    const pop = document.body.querySelector('[data-author-contact-popover]')!;
    expect(pop).toBeTruthy();
    expect(pop.textContent).toContain('@alya_art');
    expect(pop.textContent).toContain('@alya_tg');
    expect(pop.textContent).not.toContain('telegram.invalid');

    const addBtn = pop.querySelector<HTMLButtonElement>('[data-author-add-contact]')!;
    addBtn.click();
    await flushPromises();

    expect(createMock).toHaveBeenCalledWith({ userId: 'u-alya' });
    expect(addBtn.disabled).toBe(true);
    expect(addBtn.textContent).toContain('В контактах');

    const filterBtn = pop.querySelector<HTMLButtonElement>('[data-author-filter-btn]')!;
    filterBtn.click();
    await flushPromises();
    expect(wrapper.emitted('filter-owner')).toEqual([['u-alya']]);

    wrapper.unmount();
  });
});
