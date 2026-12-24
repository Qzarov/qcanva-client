// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { useI18n } from '../composables/useI18n';
import { useNotifications } from './useNotifications';
import { useUnreadDot } from './useUnreadDot';

describe('useUnreadDot', () => {
  it('follows the bell counter and says so in the button name', () => {
    useI18n().setLocale('ru');
    const { unreadCount } = useNotifications();
    const { hasUnread, labelWithUnread } = useUnreadDot();
    unreadCount.value = 0;
    expect(hasUnread.value).toBe(false);
    expect(labelWithUnread('Меню')).toBe('Меню');
    unreadCount.value = 3;
    expect(hasUnread.value).toBe(true);
    expect(labelWithUnread('Меню')).toBe('Меню, есть новые уведомления');
    unreadCount.value = 0;
  });
});
