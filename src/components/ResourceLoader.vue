<script lang="ts">
// The template resolver can swap to a second loading view during one Vue patch.
let handoffTime: number | undefined

function elapsed(root: Element | null) {
  const time = root?.querySelector('.startup-mark')?.getAnimations?.()[0]?.currentTime
  return typeof time === 'number' ? time : undefined
}
</script>

<script setup lang="ts">
import { planetEnabled } from '../brand/planet'
import { useLoaderFade } from '../brand/loaderFade'
import PlanetMotion from './PlanetMotion.vue'
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from '../composables/useI18n'

const { t } = useI18n()
const screen = ref<HTMLElement | null>(null)
const previous = useLoaderFade('screen', () => screen.value)
/** Continues a mark already on screen: no fade in, or it would blink. */
const continued = ref(Boolean(document.getElementById('q-startup')) || handoffTime !== undefined || Boolean(previous))

onMounted(() => {
  // On direct links, keep the legacy triangle in phase with the startup screen.
  const startup = document.getElementById('q-startup')
  if (planetEnabled() && screen.value && window.qSpaceFlight?.(screen.value, previous)) {
    // Both layers and the original clock have moved into this screen.
    startup?.remove()
    return
  }
  const time = elapsed(startup) ?? handoffTime
  if (time !== undefined && screen.value) {
    for (const animation of screen.value.getAnimations({ subtree: true })) animation.currentTime = time
  }
  // Let the startup screen fade out over the resource loader.
  startup?.classList.add('is-ready')
  if (startup) window.setTimeout(() => startup.remove(), 420)
})

onBeforeUnmount(() => {
  handoffTime = elapsed(screen.value)
  queueMicrotask(() => { handoffTime = undefined })
})
</script>

<template>
  <Transition name="q-loading" :appear="!continued && !planetEnabled()">
  <div ref="screen" class="q-loading-screen resource-loader" :class="{ 'photon-enter': planetEnabled() && !continued }" role="status" :aria-label="t('loadingDots')">
    <PlanetMotion v-if="planetEnabled()" variant="photon" />
    <div v-else class="startup-mark" aria-hidden="true">
      <img class="startup-left" src="/qcanva-logo.png" alt="" />
      <img class="startup-right" src="/qcanva-logo.png" alt="" />
      <img class="startup-base" src="/qcanva-logo.png" alt="" />
      <svg class="startup-vortex" viewBox="0 0 512 512" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="resource-brand-body" x1="0%" y1="30%" x2="100%" y2="65%">
            <stop class="loader-body-stop-0" />
            <stop class="loader-body-stop-1" offset=".25" />
            <stop class="loader-body-stop-2" offset=".51" />
            <stop class="loader-body-stop-3" offset=".78" />
            <stop class="loader-body-stop-4" offset="1" />
          </linearGradient>
          <linearGradient id="resource-brand-glint">
            <stop class="loader-glint-stop-0" />
            <stop class="loader-glint-stop-1" offset=".44" />
            <stop class="loader-glint-stop-2" offset=".66" />
            <stop class="loader-glint-stop-3" offset="1" />
          </linearGradient>
        </defs>
        <g transform="translate(256 322.33) scale(1.043 1)" stroke-linejoin="round">
          <g class="startup-blade" transform="rotate(0)">
            <path class="blade-body" fill="url(#resource-brand-body)" stroke-width="3" />
            <path class="blade-bevel" opacity=".56" />
            <path class="blade-rim" stroke="url(#resource-brand-glint)" stroke-width="5" />
            <path class="blade-crest" stroke="url(#resource-brand-glint)" stroke-width="4" />
          </g>
          <g class="startup-blade" transform="rotate(120)">
            <path class="blade-body" fill="url(#resource-brand-body)" stroke-width="3" />
            <path class="blade-bevel" opacity=".56" />
            <path class="blade-rim" stroke="url(#resource-brand-glint)" stroke-width="5" />
            <path class="blade-crest" stroke="url(#resource-brand-glint)" stroke-width="4" />
          </g>
          <g class="startup-blade" transform="rotate(240)">
            <path class="blade-body" fill="url(#resource-brand-body)" stroke-width="3" />
            <path class="blade-bevel" opacity=".56" />
            <path class="blade-rim" stroke="url(#resource-brand-glint)" stroke-width="5" />
            <path class="blade-crest" stroke="url(#resource-brand-glint)" stroke-width="4" />
          </g>
        </g>
      </svg>
      <img class="startup-whole" src="/qcanva-logo.png" alt="" />
    </div>
    <span class="startup-word" role="img" aria-label="QSpace">
      <span class="startup-letters" aria-hidden="true"><span>Q</span><span>S</span><span>p</span><span>a</span><span>c</span><span>e</span></span>
    </span>
  </div>
  </Transition>
</template>

<style>
/* Theme- and accent-adaptive styling for the rotating Q Space brand loader.
   Kept non-scoped so :root[data-theme][data-palette][data-accent] selectors
   stay clean, beat public/startup.css (up to 0,3,0), and pass topLayerGuard lint. */
.q-loading-screen.resource-loader,
:root[data-theme='dark'] .q-loading-screen.resource-loader {
  --loader-accent: var(--ui-brand, #00ff00);
  --loader-accent-hi: var(--ui-accent-strong, var(--ui-glass-accent-text, #8cff8c));
  --loader-blade-deep: color-mix(in srgb, var(--loader-accent) 36%, #050a0c);
  --loader-blade-mid: color-mix(in srgb, var(--loader-accent) 72%, #0a1418);
  --loader-blade-peak: color-mix(in srgb, var(--loader-accent-hi) 86%, #ffffff);
  --loader-blade-shade: color-mix(in srgb, var(--loader-accent) 56%, #071014);
  --loader-blade-tail: color-mix(in srgb, var(--loader-accent) 28%, #04080a);
  --loader-blade-stroke: color-mix(in srgb, var(--loader-accent) 82%, var(--loader-accent-hi));
  --loader-blade-bevel: color-mix(in srgb, var(--loader-accent) 24%, #020608);
  --loader-glint-0: color-mix(in srgb, var(--loader-accent) 76%, #ffffff);
  --loader-glint-1: color-mix(in srgb, var(--loader-accent-hi) 68%, #ffffff);
  --loader-glint-2: color-mix(in srgb, var(--loader-accent-hi) 24%, #ffffff);
  --loader-glint-3: color-mix(in srgb, var(--loader-accent) 88%, var(--loader-accent-hi));
  --loader-img-filter: none;
  --glow: color-mix(in srgb, var(--loader-accent) 18%, var(--ui-page, #060a0a));
  --dot: color-mix(in srgb, var(--loader-accent-hi) 18%, transparent);
  --ring: color-mix(in srgb, var(--loader-accent) 36%, transparent);
  --loader-page: var(--ui-page, #1f2128);
  color: var(--ui-text, #f4fbf8);
  transition: background-color 240ms ease, color 240ms ease;
}

:root[data-theme='light'] .q-loading-screen.resource-loader {
  --loader-accent: var(--ui-brand, #20cf45);
  --loader-accent-hi: var(--ui-accent-strong, var(--ui-glass-accent-text, #145b25));
  --loader-blade-deep: color-mix(in srgb, var(--loader-accent) 58%, #0c1418);
  --loader-blade-mid: color-mix(in srgb, var(--loader-accent) 86%, #0f1a20);
  --loader-blade-peak: color-mix(in srgb, var(--loader-accent) 72%, #ffffff);
  --loader-blade-shade: color-mix(in srgb, var(--loader-accent) 74%, #0d161b);
  --loader-blade-tail: color-mix(in srgb, var(--loader-accent) 46%, #0a1216);
  --loader-blade-stroke: color-mix(in srgb, var(--loader-accent) 92%, #0c1418);
  --loader-blade-bevel: color-mix(in srgb, var(--loader-accent) 38%, #080e12);
  --loader-glint-0: color-mix(in srgb, var(--loader-accent) 82%, #ffffff);
  --loader-glint-1: color-mix(in srgb, var(--loader-accent) 44%, #ffffff);
  --loader-glint-2: color-mix(in srgb, var(--loader-accent) 16%, #ffffff);
  --loader-glint-3: color-mix(in srgb, var(--loader-accent) 92%, #ffffff);
  --glow: color-mix(in srgb, var(--loader-accent) 24%, transparent);
  --dot: color-mix(in srgb, var(--loader-accent) 20%, transparent);
  --ring: color-mix(in srgb, var(--loader-accent) 32%, transparent);
  --loader-page: var(--ui-page, #e4eae5);
  color: var(--ui-text, #172019);
}

/* Keep the startup sky behind the camera throughout the handoff. */
:root .q-loading-screen.resource-loader:not([data-flight]) {
  background-color: var(--loader-page);
}

/* Match the seam/fallback PNG mark and letter glow to each palette & accent. */
:root[data-palette='pulsar'] .q-loading-screen.resource-loader {
  --loader-img-filter: hue-rotate(130deg);
  --letter-glow-rgb: 190 146 255;
}

:root[data-palette='twilight'] .q-loading-screen.resource-loader {
  --loader-img-filter: hue-rotate(92deg) saturate(1.06);
  --letter-glow-rgb: 127 140 255;
}

:root[data-palette='graphite'] .q-loading-screen.resource-loader,
:root[data-palette='graphite'][data-accent='sapphire'] .q-loading-screen.resource-loader {
  --loader-img-filter: hue-rotate(74deg) saturate(1.05);
  --letter-glow-rgb: 79 139 255;
}

:root[data-palette='graphite'][data-accent='emerald'] .q-loading-screen.resource-loader {
  --loader-img-filter: none;
  --letter-glow-rgb: 34 212 88;
}

:root[data-palette='graphite'][data-accent='lavender'] .q-loading-screen.resource-loader {
  --loader-img-filter: hue-rotate(112deg) saturate(1.04);
  --letter-glow-rgb: 143 122 255;
}

:root[data-palette='graphite'][data-accent='amber'] .q-loading-screen.resource-loader {
  --loader-img-filter: hue-rotate(-108deg) saturate(1.08) brightness(1.04);
  --letter-glow-rgb: 232 158 46;
}

:root[data-palette='graphite'][data-accent='coral'] .q-loading-screen.resource-loader {
  --loader-img-filter: hue-rotate(-150deg) saturate(1.05);
  --letter-glow-rgb: 240 90 101;
}

:root[data-palette='graphite'][data-accent='teal'] .q-loading-screen.resource-loader {
  --loader-img-filter: hue-rotate(30deg) saturate(0.95);
  --letter-glow-rgb: 30 196 184;
}

:root[data-palette='hearth'] .q-loading-screen.resource-loader {
  --loader-img-filter: hue-rotate(-112deg) saturate(0.96) brightness(1.02);
  --letter-glow-rgb: 227 152 54;
}

/* The approved silver planet keeps the same light across Graphite accents. */
:root[data-palette='graphite'][data-accent] .q-loading-screen.resource-loader:has(.startup-planet) {
  --loader-accent: rgb(var(--planet-rgb));
  --loader-accent-hi: rgb(var(--planet-rgb));
  --letter-glow-rgb: var(--planet-rgb);
}

.resource-loader .loader-body-stop-0 { stop-color: var(--loader-blade-deep); }
.resource-loader .loader-body-stop-1 { stop-color: var(--loader-blade-mid); }
.resource-loader .loader-body-stop-2 { stop-color: var(--loader-blade-peak); }
.resource-loader .loader-body-stop-3 { stop-color: var(--loader-blade-shade); }
.resource-loader .loader-body-stop-4 { stop-color: var(--loader-blade-tail); }

.resource-loader .loader-glint-stop-0 { stop-color: var(--loader-glint-0); }
.resource-loader .loader-glint-stop-1 { stop-color: var(--loader-glint-1); }
.resource-loader .loader-glint-stop-2 { stop-color: var(--loader-glint-2); }
.resource-loader .loader-glint-stop-3 { stop-color: var(--loader-glint-3); }

.resource-loader .startup-vortex stop {
  transition: stop-color 240ms ease;
}

.resource-loader .blade-body {
  stroke: var(--loader-blade-stroke);
  transition: stroke 240ms ease;
}

.resource-loader .blade-bevel {
  fill: var(--loader-blade-bevel);
  transition: fill 240ms ease;
}

.resource-loader .startup-mark img {
  filter: var(--loader-img-filter);
  transition: filter 240ms ease;
}

@media (prefers-reduced-motion: no-preference) {
  .resource-loader.photon-enter { animation: photon-arrive 260ms cubic-bezier(.22, .7, .25, 1) 160ms both; }
  @keyframes photon-arrive { from { opacity: 0; } }
}

/* A quick load never shows the mark: it waits, then comes up softly, and dissolves into the page. */
.q-loading-screen.resource-loader.q-loading-enter-active { transition: opacity 260ms cubic-bezier(0.23, 1, 0.32, 1) 140ms; }
.q-loading-screen.resource-loader.q-loading-leave-active { transition: opacity 380ms cubic-bezier(0.4, 0, 0.2, 1); }
.q-loading-screen.resource-loader:is(.q-loading-enter-from, .q-loading-leave-to) { opacity: 0; }

@media (prefers-reduced-motion: reduce) {
  .resource-loader,
  .resource-loader .startup-vortex stop,
  .resource-loader .blade-body,
  .resource-loader .blade-bevel,
  .resource-loader .startup-mark img {
    transition: none;
  }
}
</style>
