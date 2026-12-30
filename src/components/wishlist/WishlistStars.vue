<template>
  <span ref="glint" class="rime-glint" aria-hidden="true">
    <span v-for="side in [0, 1]" :key="side" class="stardust" :class="{ 'stardust-top': side }">
      <svg viewBox="0 0 172 82" fill="currentColor">
        <g v-for="(group, idx) in dust[side]" :key="idx" class="star-grains" :data-distance="group.distance">
          <circle
            v-for="([x, y, r, alpha], j) in group.dots"
            :key="j"
            :cx="x"
            :cy="y"
            :r="r"
            :opacity="alpha"
          />
        </g>
      </svg>
      <span
        v-for="([x, y, k], idx) in stars[side]"
        :key="idx"
        class="star-bud"
        :data-distance="(side ? 1 : -1) * (y - x)"
        :style="{
          left: (x / 172) * 100 + '%',
          bottom: (y / 82) * 100 + '%',
          width: ((k * 30) / 172) * 100 + '%',
        }"
      >
        <svg viewBox="-15 -15 30 30" fill="currentColor">
          <path
            d="M0 -7 C.85 -1.6 1.3 -.95 5.7 0 C1.2 .8 .8 1.7 0 7 C-.8 1.7 -1.2 .8 -5.7 0 C-1.3 -.95 -.85 -1.6 0 -7Z"
          />
        </svg>
      </span>
    </span>
    <span v-for="side in [0, 1]" :key="'flight' + side" class="star-flight">
      <span
        v-for="lag in [23, 13, 5, 0]"
        :key="lag"
        :data-lag="lag"
        :class="lag ? 'star-wisp' : 'star-guide'"
      />
      <span v-for="(_, idx) in stars[side]" :key="'r' + idx" class="star-return" />
    </span>
    <span class="wick-glow" />
    <span class="rime-path"><span class="rime-light" /></span>
    <span class="rime-path"><span class="rime-point" /></span>
  </span>
</template>
<script lang="ts">
import { defineComponent, onMounted, onBeforeUnmount, ref } from 'vue';
import { releaseWick } from '../../composables/wishlistIgnition';
import { arrival, flight, homeward } from './sparkFlight';

// One shared timer keeps neighbouring cards from sparkling in unison.
const cards = new Set<HTMLElement>();
const reduced =
  typeof window === 'undefined' ? undefined : window.matchMedia?.('(prefers-reduced-motion: reduce)');
const stars: [number, number, number][][] = [
  [
    [8, 51, 0.52],
    [15, 13, 0.82],
    [39, 9, 0.4],
    [70, 7, 0.6],
    [118, 5, 0.35],
  ],
  [
    [8, 39, 0.53],
    [17, 10, 0.75],
    [41, 8, 0.37],
    [77, 8, 0.51],
    [111, 6, 0.29],
  ],
];
const dust = [0, 1].map((side) => {
  let seed = 754 + side * 2445;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const groups = new Map<number, [number, number, number, number][]>();
  for (let i = 0; i < 82; i++) {
    const d = random() ** 1.45,
      width = 2 + random() ** 2 * (15 - 9 * d);
    const [x, y]: [number, number] = i % 3 ? [8 + d * 162, width] : [width, 9 + d * 72];
    const distance = 56 * Math.round(((side ? 1 : -1) * (y - x)) / 56);
    if (!groups.has(distance)) groups.set(distance, []);
    groups.get(distance)!.push([x, 82 - y, 0.32 + random() * 0.8, (0.32 + 0.62 * random()) * (1 - 0.8 * d)]);
  }
  return [...groups].map(([distance, dots]) => ({ distance, dots }));
});
let timer: number;
let last: HTMLElement | undefined;
let current: Animation[] = [];

function stop() {
  clearTimeout(timer);
  current.forEach((animation) => animation.cancel());
  current = [];
}

function resume() {
  stop();
  if (cards.size && typeof Element.prototype.animate === 'function' && !document.hidden && !reduced?.matches)
    timer = window.setTimeout(play, 2250);
}

function play() {
  if (document.hidden || reduced?.matches || !cards.size) return;
  timer = window.setTimeout(play, 6900 + Math.random() * 2200);
  if (document.documentElement.dataset.topOverlay) return;
  const topEdge = document.querySelector('.wl-topbar')?.getBoundingClientRect().bottom ?? 0;
  const visible = Array.from(cards).flatMap((el) => {
    if (
      el.dataset.igniting ||
      el.closest('[data-gathering]') ||
      el.closest('.wl-card')?.querySelector('[data-growing]')
    )
      return [];
    const { top, bottom, left, right } = el.getBoundingClientRect();
    const upper = top >= topEdge && top + 60 < innerHeight && right <= innerWidth && right > 120;
    const lower = bottom <= innerHeight && bottom - 60 > topEdge && left >= 0 && left + 120 < innerWidth;
    return upper || lower ? [{ el, upper, lower }] : [];
  });
  if (!visible.length) return;
  const choices = visible.length > 1 ? visible.filter((c) => c.el !== last) : visible;
  const { el, upper, lower } = choices[last ? Math.floor(Math.random() * choices.length) : 0]!;
  last = el;
  el.classList.toggle('upper', upper && (!lower || Math.random() > 0.5));
  // One continuous glint. The two straight runs meet a tangent quarter-circle.
  const timing: KeyframeAnimationOptions = {
    duration: 2850,
    direction: Math.random() < 0.5 ? 'normal' : 'reverse',
    easing: 'cubic-bezier(.28,.08,.61,.97)',
  };
  current = Array.from(el.querySelectorAll('.rime-light,.rime-point')).map((node) =>
    node.animate(sweep, timing),
  );
}

const sweep = Array.from({ length: 65 }, (_, i) => {
  const offset = i / 64,
    turn = (10 * Math.PI) / 2;
  const d = offset * (103 + turn + 45);
  const angle = Math.max(0, Math.min(Math.PI / 2, (d - 103) / 10));
  const x = 16 + Math.max(0, 103 - d) - 10 * Math.sin(angle);
  const y = 16 + Math.max(0, d - 103 - turn) - 10 * Math.cos(angle);
  const intensity = Math.sin(Math.PI * offset) ** 1.35;
  const scale = 0.32 + 0.67 * intensity;
  return {
    offset,
    opacity: 0.93 * intensity,
    transform: 'translate3d(' + x + 'px,-' + y + 'px,0) scale(' + scale + ')',
  };
});

export default defineComponent({
  setup() {
    const glint = ref<HTMLElement>();
    let card: HTMLElement;
    let batch: Animation[] = [];
    function finish() {
      releaseWick(card);
      delete glint.value!.dataset.igniting;
      delete glint.value!.dataset.waiting;
    }
    function clear() {
      batch.forEach((a) => a.cancel());
      batch = [];
      finish();
    }
    function illuminate(travel: boolean) {
      const el = glint.value!;
      batch.forEach((a) => a.cancel());
      const origin = document.timeline?.currentTime ?? null;
      const opening: Animation[] = (batch = []);
      delete el.dataset.waiting;
      const bounds = el.getBoundingClientRect();
      const w = el.clientWidth,
        h = el.clientHeight;
      if (
        !el.animate ||
        reduced?.matches ||
        document.hidden ||
        !w ||
        !h ||
        bounds.bottom < -60 ||
        bounds.top > innerHeight + 60
      ) {
        finish();
        return;
      }
      el.dataset.igniting = 'true';
      const guides = el.querySelectorAll<HTMLElement>('.star-flight');
      const scale = Math.min(1, w / 344);
      if (travel && card.dataset.gathering) {
        // Start from the original mirrored frost opacity on the very same
        // animation timeline as the guides, even after a slow first frame.
        const ice = card.querySelector<HTMLElement>('.wl-ice-rime');
        if (ice) {
          const full = Number(getComputedStyle(ice).getPropertyValue('--ice-opacity')) || 0.46;
          opening.push(
            ice.animate([{ opacity: full }, { opacity: full * 0.82, offset: 0.39 }, { opacity: 0 }], {
              duration: 2180,
              fill: 'backwards',
              easing: 'ease-in-out',
            }),
          );
          card.dataset.gathering = 'flying';
        }
      }
      let landing: Animation | undefined;
      el.querySelectorAll<HTMLElement>('.stardust').forEach((cluster, side) => {
        const across = !!side;
        const route = flight(
          across,
          across ? w : h,
          Math.min((across ? 76 : 167) * scale, (across ? h : w) - 18),
        );
        const delay = travel ? (across ? 40 : 115) : 60 + side * 95;
        const duration = travel ? Math.min(2140, 1220 + route.length * 1.65) : 670;
        if (travel) {
          const strip = guides[side]!;
          for (const mote of strip.querySelectorAll<HTMLElement>('[data-lag]')) {
            const lag = Number(mote.dataset.lag);
            const frames = route.frames(lag);
            if (lag) {
              opening.push(mote.animate(frames, { duration, delay, fill: 'backwards' }));
              continue;
            }
            // Share the last outward point with the return arc: no jump,
            // disappearance or reversal of the light at the far corner.
            const total = arrival - delay - (across ? 0 : 85);
            const split = duration / total;
            const outward = frames
              .slice(0, -1)
              .map((f) => ({ ...f, offset: f.offset * split, opacity: f.offset > 0.61 ? 0.94 : f.opacity }));
            const inward = homeward(route.endpoint, across, 0, true).map((f) => ({
              ...f,
              offset: split + f.offset * (1 - split),
            }));
            const lead = mote.animate([...outward, ...inward], { duration: total, delay, fill: 'backwards' });
            if (across) landing = lead;
            opening.push(lead);
          }
          strip.querySelectorAll<HTMLElement>('.star-return').forEach((node, i) => {
            const [x, y] = stars[side]![i]!;
            const depart = 1960 + i * 84 + (across ? 55 : 0);
            const end = arrival - 35 - (4 - i) * 63 - (across ? 0 : 40);
            opening.push(
              node.animate(
                homeward(across ? [w - scale * x, scale * y] : [scale * x, h - scale * y], across, i),
                { delay: depart, duration: end - depart, fill: 'backwards' },
              ),
            );
          });
        }
        for (const group of cluster.querySelectorAll<HTMLElement | SVGGElement>('[data-distance]')) {
          const d = Number(group.dataset.distance);
          const progress = travel ? (route.corner + d * scale) / route.length : (side ? d + 172 : d + 82) / 254;
          const at = delay + duration * Math.min(1, Math.max(0, progress));
          if (group.classList.contains('star-grains')) {
            opening.push(
              group.animate([{ opacity: 0 }, { opacity: 1 }], {
                duration: travel ? 760 : 640,
                delay: Math.max(0, at - (travel ? 320 : 70)),
                fill: 'backwards',
                easing: 'ease-in-out',
              }),
            );
          } else {
            opening.push(
              group.animate(
                [
                  { opacity: 0, transform: 'scale(.25)' },
                  { opacity: 0.82, transform: 'scale(.78)', offset: 0.24 },
                  { opacity: 1, transform: travel ? 'scale(1.65)' : 'scale(1.18)', offset: 0.46 },
                  { opacity: 1, transform: 'scale(1)' },
                ],
                {
                  duration: travel ? 1060 : 970,
                  delay: Math.max(0, at - (travel ? 215 : 60)),
                  fill: 'backwards',
                  easing: 'cubic-bezier(.29,.07,.44,1)',
                },
              ),
            );
          }
        }
      });
      if (landing) {
        // Leading flecks warm the glass just before the last one lights it.
        opening.push(
          el.querySelector('.wick-glow')!.animate(
            [
              { opacity: 0, transform: 'scale(.54)' },
              { opacity: 0.96, transform: 'scale(1)', offset: 0.36 },
              { opacity: 0, transform: 'scale(1.28)' },
            ],
            { duration: 920, delay: arrival - 320, fill: 'backwards', easing: 'ease-in-out' },
          ),
        );
        if (card.dataset.gathering) {
          // Schedule the reveal now. A busy frame at landing must not start
          // another 420 ms animation after the other lights have gone out.
          const flame = card.querySelector('.wl-flame-canvas')!;
          opening.push(
            flame.animate(
              [
                { opacity: 0, transform: 'scale(.48)' },
                { opacity: 1, transform: 'scale(1)' },
              ],
              { delay: arrival, duration: 420, fill: 'backwards', easing: 'cubic-bezier(.23,1,.32,1)' },
            ),
          );
          landing.finished.then(
            () => {
              if (batch === opening) releaseWick(card);
            },
            () => {},
          );
        }
      }
      // Use the launch frame, even when the next paint is delayed.
      if (origin !== null) for (const a of opening) a.startTime = origin;
      Promise.allSettled(opening.map((a) => a.finished)).then(() => {
        if (opening === batch) {
          finish();
          batch = [];
        }
      });
    }
    const bloom = () => illuminate(true);
    function visibility() {
      if (document.hidden) clear();
    }
    onMounted(() => {
      card = glint.value!.closest('.wl-card')!;
      card.addEventListener('wl-bloom', bloom);
      reduced?.addEventListener('change', clear);
      document.addEventListener('visibilitychange', visibility);
      if (card.dataset.sprouting) glint.value!.dataset.waiting = 'true';
      else illuminate(false);
      cards.add(glint.value!);
      if (cards.size === 1) {
        document.addEventListener('visibilitychange', resume);
        reduced?.addEventListener('change', resume);
        resume();
      }
    });
    onBeforeUnmount(() => {
      card.removeEventListener('wl-bloom', bloom);
      reduced?.removeEventListener('change', clear);
      document.removeEventListener('visibilitychange', visibility);
      clear();
      cards.delete(glint.value!);
      if (last === glint.value) last = undefined;
      if (!cards.size) {
        stop();
        document.removeEventListener('visibilitychange', resume);
        reduced?.removeEventListener('change', resume);
      }
    });
    return { glint, dust, stars };
  },
});
</script>
<style scoped>
.rime-glint,
.rime-path {
  position: absolute;
  inset: 0;
  pointer-events: none;
  border-radius: inherit;
}
.rime-glint {
  z-index: var(--z-surface-frost, 4);
  overflow: hidden;
  border-radius: 16px;
}
.stardust {
  position: absolute;
  width: min(172px, 50%);
  aspect-ratio: 172/82;
  bottom: 0;
  left: 0;
  color: var(--starlight, #ffda8a);
  opacity: 0.88;
}
.stardust-top {
  inset: 0 0 auto auto;
  transform: rotate(180deg);
}
.stardust svg {
  display: block;
  width: 100%;
  height: auto;
}
.star-bud {
  position: absolute;
  aspect-ratio: 1;
  translate: -50% 50%;
  background: radial-gradient(
    closest-side,
    color-mix(in srgb, currentColor 46%, transparent),
    color-mix(in srgb, currentColor 13%, transparent) 42%,
    transparent
  );
}
.rime-glint[data-waiting] :is(.star-grains, .star-bud) {
  opacity: 0;
}
.star-guide,
.star-wisp,
.star-return {
  position: absolute;
  left: 0;
  top: 0;
  opacity: 0;
  pointer-events: none;
}
.star-guide,
.star-return {
  margin: -12px;
  width: 24px;
  height: 24px;
  background: radial-gradient(closest-side, #fffef7 4%, #ffe7a6 11%, #ffc05d9e 21%, #ffb76136 45%, transparent);
}
.star-guide::after,
.star-return::after {
  content: '';
  position: absolute;
  inset: 6px;
  background: #fffef2;
  clip-path: polygon(50% 0, 59% 41%, 100% 50%, 59% 59%, 50% 100%, 41% 59%, 0 50%, 41% 41%);
}
/* Transparent on every side, including the trailing tip. The three
   overlapping ellipses follow the corner independently of the star. */
.star-wisp {
  width: 18px;
  height: 8px;
  margin: -4px 0 0 -9px;
  background:
    radial-gradient(ellipse 9px 1.9px, #fff2bedb, #ffd18580 46%, transparent),
    radial-gradient(closest-side, #ffbc6140, transparent);
}
.star-wisp[data-lag='13'] {
  width: 22px;
  margin-left: -11px;
  background:
    radial-gradient(ellipse 11px 1.6px, #ffe3a385, #ffbe6152 45%, transparent),
    radial-gradient(closest-side, #ffbc6124, transparent);
}
.star-wisp[data-lag='23'] {
  width: 26px;
  margin-left: -13px;
  background: radial-gradient(ellipse 13px 1.4px, #ffda8c47, #ffc97924 50%, transparent);
}
html[data-theme='light'] :is(.star-guide, .star-return) {
  background: radial-gradient(closest-side, #fffef7 4%, #fff3c0 11%, #f49212be 21%, #ed9c343d 48%, transparent);
}
.wick-glow {
  position: absolute;
  left: -10px;
  top: -6px;
  width: 62px;
  height: 62px;
  opacity: 0;
  background: radial-gradient(closest-side, #fffee9 3%, #ffdb89 16%, #ffb74078 42%, #f191261c 69%, transparent);
}
.rime-glint.upper .rime-path {
  transform: rotate(180deg);
}
.rime-light,
.rime-point {
  position: absolute;
  left: 0;
  bottom: 0;
  opacity: 0;
  pointer-events: none;
}
.rime-light {
  width: 46px;
  height: 46px;
  margin: 0 0 -23px -23px;
  background: radial-gradient(circle, #fffde8 2%, #ffd6897a 14%, #ffae4420 41%, transparent 70%);
}
.rime-point {
  width: 18px;
  height: 18px;
  margin: 0 0 -9px -9px;
  background: radial-gradient(circle, #ffffe6 6%, #ffbd5aa6 17%, #ffad4822 46%, transparent 72%);
}
.rime-point::after {
  content: '';
  position: absolute;
  inset: 1px;
  background: #ffffed;
  clip-path: polygon(
    50% 0,
    57% 38%,
    67% 45%,
    100% 50%,
    64% 57%,
    56% 63%,
    50% 100%,
    43% 63%,
    36% 56%,
    0 50%,
    38% 43%,
    43% 37%
  );
}
html[data-theme='light'] .rime-point {
  filter: drop-shadow(0 0 2px #cc7b1c);
}
html[data-theme='light'] .rime-light {
  background: radial-gradient(circle, #fff3be 6%, #ffb3339e 19%, #e3943926 41%, transparent 70%);
}
html[data-top-overlay] :is(.rime-path, .star-flight, .wick-glow) {
  visibility: hidden;
}
@media (prefers-reduced-motion: reduce) {
  .rime-path,
  .star-flight,
  .wick-glow {
    display: none;
  }
}
</style>
