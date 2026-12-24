import { computed } from 'vue';
import { useI18n } from '../composables/useI18n';
import { useNotifications } from './useNotifications';

/**
 * The dot on the button that opens the sidebar, where the bell lives: the sidebar's bell is hidden
 * with it. It only reads the bell's counter and starts nothing of its own.
 */
export function useUnreadDot() {
  const { t } = useI18n();
  const { unreadCount } = useNotifications();
  const hasUnread = computed(() => unreadCount.value > 0);
  const labelWithUnread = (label: string) => (hasUnread.value ? `${label}, ${t('notificationsUnreadDot')}` : label);
  return { hasUnread, labelWithUnread };
}
