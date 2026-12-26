import { inject, onBeforeUnmount, onMounted, provide } from 'vue';
import { isPointerAllowedForElement } from '../ui/topLayerGuard';
import { useWinterTheme } from './useWinterTheme';

const shakeInstalled = Symbol('frost-shake');
const cards = '.dashboard-add-option, .dashboard-recent-card, .subfolder-card, .canvas-card, .dashboard-add-tile, .ml-card, .wl-page.wl-winter .wl-card';
const controls = '.wl-card-media, .card-menu, button, a, input, select, textarea, [contenteditable], [role="button"], [role="menu"], [role="menuitem"]';
const bursts = new Set<HTMLElement>();

function shake(tile: HTMLElement) {
  const bounds = tile.getBoundingClientRect();
  const layer = document.createElement('div');
  layer.className = 'winter-frost-burst';
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:var(--z-ambient-fx, 250);user-select:none';
  document.body.append(layer);
  bursts.add(layer);
  tile.dataset.frostShaken = 'true';

  // The card can disappear during navigation. Finish the trail independently.
  window.setTimeout(() => {
    delete tile.dataset.frostShaken;
    bursts.delete(layer);
    layer.remove();
  }, 800);

  for (let i = 0; i < 34; i++) {
    const particle = document.createElement('span');
    const flake = i % 8 === 0;
    const chip = i % 4 === 0;
    const size = flake ? 11 : (chip ? 4 : 1.5) + Math.random() * 2;
    const side = i % 2 ? 1 : -1;
    const onEdge = i % 3 === 0;
    const bottom = i % 3 === 2;
    const x = bounds.left + bounds.width * (0.5 + side * (onEdge ? 0.5 : Math.random() / 2));
    const y = bottom ? bounds.bottom - Math.random() * 6
      : bounds.top + Math.random() * (onEdge ? bounds.height : 6);
    particle.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${size}px;height:${size}px;
      background:${flake ? 'transparent' : '#eafaff'};border-radius:${chip ? '25%' : '50%'};
      color:#f4fcff;font:normal ${size}px/1 sans-serif;filter:drop-shadow(0 1px 1px #4796d3)`;
    if (flake) particle.textContent = '❄';
    layer.append(particle);

    const drift = side * (14 + Math.random() * 48);
    const lift = bottom ? -Math.random() * 35 : 30 + Math.random() * 85;
    const gravity = 145 + Math.random() * 70;
    const spin = side * (90 + Math.random() * 150);
    particle.animate(Array.from({ length: 9 }, (_, frame) => {
      const t = frame / 8;
      return {
        transform: `translate(${drift * t}px, ${gravity * t * t - lift * t}px) rotate(${spin * t}deg)`,
        opacity: Math.min(1, (1 - t) * 2),
      };
    }), { duration: 510 + Math.random() * 240, delay: Math.random() * 45, fill: 'forwards' });
  }
}

export function useFrostShake() {
  // The add dialog also runs standalone in the preview.
  if (inject(shakeInstalled, false)) return;
  provide(shakeInstalled, true);
  const { winterEnabled } = useWinterTheme();

  function activate(event: KeyboardEvent | MouseEvent) {
    if (!winterEnabled.value || bursts.size >= 3 || event.defaultPrevented ||
        event.altKey || event.shiftKey || event.metaKey || event.ctrlKey) return;
    if (event instanceof KeyboardEvent && (event.key !== 'Enter' || event.repeat)) return;
    if (event instanceof MouseEvent && event.button !== 0) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const tile = target.closest<HTMLElement>(cards);
    if (!tile || typeof tile.animate !== 'function' || tile.matches(':disabled, .is-dragging-group, .wl-card.is-dragging, [data-frost-shaken]')) return;
    if (event instanceof MouseEvent && !isPointerAllowedForElement(tile, event)) return;
    if (event instanceof KeyboardEvent && (target !== tile || tile.matches('button'))) return;
    const control = target.closest(controls);
    if (control && tile !== control && tile.contains(control)) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    if (getComputedStyle(tile, '::before').getPropertyValue('--winter-frost').trim() === '1') shake(tile);
  }

  onMounted(() => {
    document.addEventListener('click', activate, true);
    document.addEventListener('keydown', activate, true);
  });
  onBeforeUnmount(() => {
    document.removeEventListener('click', activate, true);
    document.removeEventListener('keydown', activate, true);
  });
}
