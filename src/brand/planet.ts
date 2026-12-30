import { shallowRef } from 'vue';
import { DEFAULT_PALETTE, type ThemePalette } from '../theme/palettes';

export function planetEnabled(): boolean {
  return import.meta.env.VITE_QSPACE_PLANET_ENABLED === '1';
}

// Updated at the same point as data-palette, including account and cross-tab changes.
const currentPalette = shallowRef<ThemePalette>(DEFAULT_PALETTE);

type PlanetFile = 'q-planet.png' | 'q-orbit-start.webp' | 'q-orbit.webp' | 'q-orbit-motion.webp' | 'q-photon.webp' | 'q-photon-start.webp';

export function planetUrl(file: PlanetFile): string {
  return `/planet/${currentPalette.value}/${file}`;
}

export function logoUrl(): string {
  return planetEnabled() ? planetUrl('q-planet.png') : '/qcanva-logo.png';
}

export function applyPlanetPalette(palette: ThemePalette): void {
  if (!planetEnabled()) return;
  currentPalette.value = palette;
  // Server preferences can arrive while the initial route is still loading.
  if (document.getElementById('q-startup')) {
    const style = document.documentElement.style;
    const preload = document.querySelector<HTMLLinkElement>('link[data-planet-preload]');
    const motion = planetUrl('q-orbit-motion.webp');
    if (preload && preload.getAttribute('href') !== motion) {
      // A late load event on the detached link must not hide the new cover.
      const next = preload.cloneNode() as HTMLLinkElement;
      next.href = motion;
      next.onload = preload.onload;
      if (next.onload) style.setProperty('--planet-cover', `url("${planetUrl('q-orbit-start.webp')}")`);
      preload.replaceWith(next);
    }
    style.setProperty('--planet-motion', `url("${motion}")`);
    style.setProperty('--planet-still', `url("${planetUrl('q-orbit.webp')}")`);
  }
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (icon && icon.getAttribute('href') !== logoUrl()) icon.setAttribute('href', logoUrl());
}
