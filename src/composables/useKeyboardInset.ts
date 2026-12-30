import { ref, watch, type Ref } from 'vue';

/** Below this the difference is a browser bar sliding away, not a keyboard. */
const KEYBOARD_MIN_PX = 80;

export interface KeyboardArea {
  /** How much of the page bottom the keyboard covers. */
  inset: number;
  /** How far the browser has panned the page to show the focused field. */
  offsetTop: number;
  /** Height that is still visible above the keyboard. */
  height: number;
}

/**
 * The part of the screen an on-screen keyboard leaves visible, or `null` without one.
 * Phones draw the keyboard over the page: `100dvh` and `position: fixed` do not notice it,
 * only `visualViewport` does.
 */
export function useKeyboardInset(enabled: Ref<boolean> | (() => boolean)): Ref<KeyboardArea | null> {
  const area = ref<KeyboardArea | null>(null);
  const isEnabled = () => (typeof enabled === 'function' ? enabled() : enabled.value);

  function measure(): void {
    const view = window.visualViewport;
    // A pinch zoom shrinks the visual viewport too.
    if (!view || !isEnabled() || view.scale > 1.01) {
      area.value = null;
      return;
    }
    const offsetTop = Math.max(0, Math.round(view.offsetTop));
    const height = Math.round(view.height);
    const inset = Math.round(window.innerHeight) - height - offsetTop;
    const covered = Math.round(window.innerHeight) - height;
    const next = covered > KEYBOARD_MIN_PX ? { inset: Math.max(0, inset), offsetTop, height } : null;
    const was = area.value;
    if (was?.inset === next?.inset && was?.offsetTop === next?.offsetTop && was?.height === next?.height) return;
    area.value = next;
  }

  watch(isEnabled, (enabledNow, _, onCleanup) => {
    if (!enabledNow || typeof window === 'undefined' || !window.visualViewport) {
      area.value = null;
      return;
    }
    const viewport = window.visualViewport;
    viewport.addEventListener('resize', measure);
    viewport.addEventListener('scroll', measure);
    measure();
    onCleanup(() => {
      viewport.removeEventListener('resize', measure);
      viewport.removeEventListener('scroll', measure);
    });
  }, { immediate: true });
  return area;
}
