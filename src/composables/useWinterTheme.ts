import { computed, ref } from 'vue';
import './winter-motion.css';

const winterKey = 'qcanva.winterTheme';
const winterEnabled = ref(true);
const phase = ref<'leaving' | 'entering' | null>(null);
const winterVisible = computed(() => winterEnabled.value || phase.value === 'leaving');
let motionTimer: number | undefined;

try {
  winterEnabled.value = localStorage.getItem(winterKey) !== 'off';
} catch {
  // Storage may be disabled in embedded browsers.
}

function finishMotion() {
  phase.value = null;
  delete document.documentElement.dataset.winterMotion;
  motionTimer = undefined;
}

function toggleWinter() {
  const enable = !winterEnabled.value;
  if (typeof document !== 'undefined') {
    if (motionTimer !== undefined) window.clearTimeout(motionTimer);
    const root = document.documentElement;
    if (typeof root.animate === 'function' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      phase.value = enable ? 'entering' : 'leaving';
      root.dataset.winterMotion = phase.value;
      motionTimer = window.setTimeout(finishMotion, 540);
    } else {
      finishMotion();
    }
  }
  winterEnabled.value = enable;
  try {
    localStorage.setItem(winterKey, winterEnabled.value ? 'on' : 'off');
  } catch {
    // The switch still works for the current session.
  }
}

export function useWinterTheme() {
  return { winterEnabled, winterVisible, toggleWinter };
}
