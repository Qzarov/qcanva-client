// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';

const { flagMock, listMock, suggestionsMock, resolveMock } = vi.hoisted(() => ({
  flagMock: vi.fn(),
  listMock: vi.fn(),
  suggestionsMock: vi.fn(),
  resolveMock: vi.fn(),
}));

vi.mock('../notifications/notificationsFlag', () => ({
  isNotificationsAndHandlesEnabled: flagMock,
}));

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client');
  return {
    ...actual,
    contacts: {
      ...actual.contacts,
      list: listMock,
      suggestions: suggestionsMock,
      resolve: resolveMock,
    },
  };
});

import { resetContactsCache } from '../composables/useContacts';
import ContactEmailInput from './ContactEmailInput.vue';

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '';
  resetContactsCache();
  flagMock.mockReset().mockReturnValue(true);
  listMock.mockReset().mockResolvedValue({
    contacts: [
      {
        id: 'c-1',
        email: '9988@telegram.invalid',
        name: null,
        userName: 'Аля',
        userId: 'u-alya',
        handle: 'alya_art',
        telegramUsername: null,
        createdAt: '',
      },
    ],
  });
  suggestionsMock.mockReset().mockResolvedValue({ suggestions: [] });
  resolveMock.mockReset().mockResolvedValue({
    userId: 'u-ivan',
    name: 'Иван',
    handle: 'ivan_dev',
    telegramUsername: null,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ContactEmailInput — @handle autocomplete & resolve', () => {
  it('merges local contacts with debounced contacts.resolve and never renders @telegram.invalid', async () => {
    const wrapper = mount(ContactEmailInput, {
      props: { modelValue: '' },
      attachTo: document.body,
    });

    const input = wrapper.get<HTMLInputElement>('[data-contact-email-input]');
    expect(input.attributes('type')).toBe('text');

    await input.trigger('focus');
    await flushPromises();

    // Local contact shows @alya_art and hides @telegram.invalid
    const list = document.body.querySelector('[data-contact-email-list]')!;
    expect(list.textContent).toContain('Аля');
    expect(list.textContent).toContain('@alya_art');
    expect(list.textContent).not.toContain('telegram.invalid');

    // Type @ivan to trigger debounced resolve
    await wrapper.setProps({ modelValue: '@ivan' });
    await input.setValue('@ivan');
    vi.advanceTimersByTime(250);
    await flushPromises();

    expect(resolveMock).toHaveBeenCalledWith('@ivan');
    const resolvedOption = document.body.querySelector<HTMLElement>('[data-contact-email-option="@ivan_dev"]');
    expect(resolvedOption).toBeTruthy();

    resolvedOption!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await flushPromises();
    expect(wrapper.emitted('pick')).toEqual([['@ivan_dev']]);

    wrapper.unmount();
  });
});
