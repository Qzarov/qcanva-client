import { readonly, ref } from 'vue';

/**
 * «Back» of the top bar: the screen before this one, as the browser's own Back. «Up» is another
 * thing, the level above. vue-router keeps the previous address of the app in `history.state.back`;
 * a page opened by a direct link has none, and then there is nowhere to go back to.
 */
const canGoBack = ref(false);

export function readAppBack(): void {
  const back = (window.history.state as { back?: unknown } | null)?.back;
  canGoBack.value = typeof back === 'string' && !/^\/(login|register|auth)\b/.test(back);
}

export function useAppBack() {
  return {
    canGoBack: readonly(canGoBack),
    goBack: (): void => { if (canGoBack.value) window.history.back(); },
  };
}
