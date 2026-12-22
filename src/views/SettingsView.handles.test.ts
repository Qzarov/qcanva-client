// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';

const {
  flagMock,
  getMyHandleMock,
  updateMyHandleMock,
  updateTgSettingsMock,
  createTgLinkTokenMock,
} = vi.hoisted(() => ({
  flagMock: vi.fn(),
  getMyHandleMock: vi.fn(),
  updateMyHandleMock: vi.fn(),
  updateTgSettingsMock: vi.fn(),
  createTgLinkTokenMock: vi.fn(),
}));

vi.mock('../notifications/notificationsFlag', () => ({
  isNotificationsAndHandlesEnabled: flagMock,
}));

vi.mock('../api/notifications', () => ({
  notificationsApi: {
    getMyHandle: getMyHandleMock,
    updateMyHandle: updateMyHandleMock,
    updateTelegramSettings: updateTgSettingsMock,
    createTelegramLinkToken: createTgLinkTokenMock,
  },
}));

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client');
  return {
    ...actual,
    getCurrentUser: () => ({ id: 'u-1', name: 'Влад', email: '777@telegram.invalid', role: 'user', accessMode: 'user' }),
    htmlDocuments: { settings: vi.fn(), updateSettings: vi.fn() },
  };
});

vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

import SettingsView from './SettingsView.vue';

const stubs = {
  RouterLink: { template: '<a><slot /></a>' },
  AccountMenu: { template: '<div data-stub-account-menu />' },
  NotificationBell: { template: '<div data-stub-bell />' },
  TelegramAuth: { template: '<div data-stub-tg />' },
  ThemeSelector: { template: '<div />' },
  ThemePalettePicker: { template: '<div />' },
  HubOverrideField: { template: '<div />' },
  DriveDevicesView: { template: '<div />' },
  McpTokensPanel: { template: '<div />' },
  PlanSettingsPanel: { template: '<div />' },
  TagsSettingsPanel: { template: '<div />' },
  ContactsSettingsPanel: { template: '<div />' },
};

beforeEach(() => {
  flagMock.mockReset().mockReturnValue(true);
  getMyHandleMock.mockReset().mockResolvedValue({
    handle: 'vlad_old',
    telegramUsername: 'vlad_tg',
    telegramBotLinked: false,
    telegramBotNotifications: false,
  });
  updateMyHandleMock.mockReset().mockResolvedValue({
    handle: 'vlad_dev',
    telegramUsername: 'vlad_tg',
    telegramBotLinked: false,
    telegramBotNotifications: false,
  });
  updateTgSettingsMock.mockReset().mockResolvedValue({ enabled: true, linked: false });
  createTgLinkTokenMock.mockReset().mockResolvedValue({
    botUsername: 'QSpaceBot',
    deepLink: 'https://t.me/QSpaceBot?start=tok123',
    expiresAt: '2026-12-22T12:00:00Z',
    startToken: 'tok123',
  });
});

describe('SettingsView — @handle & @QSpaceBot', () => {
  it('masks @telegram.invalid, updates @handle, and opens @QSpaceBot deepLink', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    const wrapper = mount(SettingsView, { global: { stubs } });
    await flushPromises();

    // Synthetic @telegram.invalid email is never displayed
    const accountCard = wrapper.get('[data-settings-account]');
    expect(accountCard.text()).not.toContain('telegram.invalid');
    expect(accountCard.text()).toContain('@vlad_old');

    // Update handle
    const handleInput = wrapper.get<HTMLInputElement>('[data-settings-handle-input]');
    await handleInput.setValue('vlad_dev');
    await wrapper.get('[data-settings-handle-form]').trigger('submit');
    await flushPromises();
    expect(updateMyHandleMock).toHaveBeenCalledWith('vlad_dev');
    expect(wrapper.find('[data-settings-handle-saved]').exists()).toBe(true);

    // Telegram bot panel is collapsed by default
    expect(wrapper.find('[data-settings-tg-panel]').exists()).toBe(false);

    // Toggle Telegram notifications -> calls PATCH and opens configuration when unlinked
    const toggle = wrapper.get<HTMLInputElement>('[data-settings-tg-toggle]');
    toggle.element.checked = true;
    await toggle.trigger('change');
    await flushPromises();
    expect(updateTgSettingsMock).toHaveBeenCalledWith({ enabled: true });
    expect(wrapper.find('[data-settings-tg-panel]').exists()).toBe(true);

    // Click connect @QSpaceBot
    await wrapper.get('[data-settings-tg-connect]').trigger('click');
    await flushPromises();
    expect(createTgLinkTokenMock).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledWith('https://t.me/QSpaceBot?start=tok123', '_blank', 'noopener,noreferrer');

    // Reject unsafe non-t.me deepLink
    openSpy.mockClear();
    createTgLinkTokenMock.mockResolvedValueOnce({
      botUsername: 'EvilBot',
      deepLink: 'javascript:alert(1)',
      expiresAt: '2026-12-22T12:00:00Z',
      startToken: 'bad',
    });
    await wrapper.get('[data-settings-tg-connect]').trigger('click');
    await flushPromises();
    expect(openSpy).not.toHaveBeenCalled();

    openSpy.mockRestore();
  });
});
