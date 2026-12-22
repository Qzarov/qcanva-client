// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';

const { flagMock, listMock, suggestionsMock, createMock, acceptMock, dismissMock } = vi.hoisted(() => ({
  flagMock: vi.fn(),
  listMock: vi.fn(),
  suggestionsMock: vi.fn(),
  createMock: vi.fn(),
  acceptMock: vi.fn(),
  dismissMock: vi.fn(),
}));

vi.mock('../../notifications/notificationsFlag', () => ({
  isNotificationsAndHandlesEnabled: flagMock,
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
      accept: acceptMock,
      dismiss: dismissMock,
    },
  };
});

import ContactsSettingsPanel from './ContactsSettingsPanel.vue';

beforeEach(() => {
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
        telegramUsername: 'alya_tg',
        createdAt: '2026-12-21T10:00:00Z',
      },
    ],
  });
  suggestionsMock.mockReset().mockResolvedValue({
    suggestions: [
      {
        email: '5544@telegram.invalid',
        userName: 'Максим',
        userId: 'u-max',
        handle: null,
        telegramUsername: 'max_tg',
        reasons: ['shared-with-me'],
      },
    ],
  });
  createMock.mockReset().mockResolvedValue({
    contacts: [
      {
        id: 'c-2',
        email: null,
        name: 'Дизайнер',
        userName: 'Олег',
        userId: 'u-oleg',
        handle: 'oleg_ui',
        telegramUsername: null,
        createdAt: '2026-12-21T11:00:00Z',
      },
    ],
  });
  acceptMock.mockReset().mockResolvedValue({ contacts: [] });
  dismissMock.mockReset().mockResolvedValue({ suggestions: [] });
});

describe('ContactsSettingsPanel — @handle & Telegram contacts', () => {
  it('masks @telegram.invalid, adds contacts by @handle identifier, and accepts TG suggestions by userId', async () => {
    const wrapper = mount(ContactsSettingsPanel);
    await flushPromises();

    // Saved contact shows @alya_art, never @telegram.invalid
    expect(wrapper.text()).toContain('Аля');
    expect(wrapper.text()).toContain('@alya_art');
    expect(wrapper.text()).not.toContain('telegram.invalid');

    // Add by @handle
    await wrapper.get('[data-contact-add-open]').trigger('click');
    await wrapper.get('[data-contact-email]').setValue('@oleg_ui');
    await wrapper.get('[data-contact-name]').setValue('Дизайнер');
    await wrapper.get('[data-contact-form]').trigger('submit');
    await flushPromises();

    expect(createMock).toHaveBeenCalledWith({ identifier: '@oleg_ui', name: 'Дизайнер' });

    // Switch to Suggested tab and accept email-less TG suggestion by userId
    await wrapper.get('[data-contacts-tab="suggested"]').trigger('click');
    expect(wrapper.text()).toContain('@max_tg');
    expect(wrapper.text()).not.toContain('telegram.invalid');

    await wrapper.get('[data-contact-accept]').trigger('click');
    await flushPromises();
    expect(acceptMock).toHaveBeenCalledWith({ userId: 'u-max', email: undefined });
  });
});
