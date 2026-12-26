import { ref, watch } from 'vue';

export const SPACES_MINE_ONLY_KEY = 'qcanva:spaces:mine-only:v1';

function read(): boolean {
  try {
    return localStorage.getItem(SPACES_MINE_ONLY_KEY) === '1';
  } catch {
    return false;
  }
}

/** «Мои» on the Spaces page: only the Spaces the user owns. Shared by the top bar and the feed. */
const mineOnly = ref(read());
watch(mineOnly, (on) => {
  try {
    localStorage.setItem(SPACES_MINE_ONLY_KEY, on ? '1' : '0');
  } catch {
    // A private window: the switch still works until the page is left.
  }
}, { flush: 'sync' });

export function useSpacesMineOnly() {
  return mineOnly;
}
