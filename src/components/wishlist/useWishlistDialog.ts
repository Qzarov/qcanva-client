import { onBeforeUnmount, onMounted, type Ref } from 'vue';
import { useBackHandler } from '../../composables/useBackHandler';

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * Shared dialog lifecycle for wishlist modals hosted inside `UiModal`:
 * Android Back (released while asleep in `<KeepAlive>`), initial `[data-autofocus]`
 * focus, focus restoration on close, and Tab trapping within the dialog.
 */
export function useWishlistDialog(
  modalRef: Ref<{ root: HTMLElement | null } | null>,
  onClose: () => void,
) {
  let previousFocus: HTMLElement | null = null;
  useBackHandler(() => {
    onClose();
    return true;
  });

  const dialogEl = () => modalRef.value?.root?.querySelector<HTMLElement>('[role="dialog"]') ?? null;

  onMounted(() => {
    previousFocus = document.activeElement as HTMLElement | null;
    const dialog = dialogEl();
    const target = dialog?.querySelector<HTMLElement>('[data-autofocus]') ?? dialog?.querySelector<HTMLElement>(FOCUSABLE);
    target?.focus();
  });

  onBeforeUnmount(() => {
    if (previousFocus?.isConnected) previousFocus.focus();
  });

  function trapTab(event: KeyboardEvent) {
    const elements = Array.from(dialogEl()?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    if (!elements.length) return;
    const first = elements[0];
    const last = elements[elements.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  return { trapTab };
}
