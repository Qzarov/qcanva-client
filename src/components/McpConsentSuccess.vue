<script setup lang="ts">
import { planetEnabled } from '../brand/planet'
import PlanetMotion from './PlanetMotion.vue'
defineProps<{ title: string; subtitle: string }>()
</script>

<template>
  <main class="success" role="status">
    <div class="message">
      <PlanetMotion v-if="planetEnabled()" variant="synthesis" class="success-planet" />
      <div v-else class="mark" aria-hidden="true">
        <span class="wave"></span>
        <span class="wave echo"></span>
        <i v-for="angle in [12, 48, 96, 128, 173, 215, 246, 295, 321]"
           :key="angle" :style="{ '--angle': angle + 'deg' }"></i>
        <img class="facet left" src="/qcanva-logo.png" alt="" />
        <img class="facet right" src="/qcanva-logo.png" alt="" />
        <img class="facet base" src="/qcanva-logo.png" alt="" />
        <img class="whole" src="/qcanva-logo.png" alt="" />
        <svg viewBox="0 0 512 512" fill="none">
          <path d="M256 60 494 454H18Z" pathLength="1" />
        </svg>
      </div>
      <h1>{{ title }}</h1>
      <p>{{ subtitle }}</p>
    </div>
    <div class="brand">QCanva</div>
  </main>
</template>

<style scoped>
.success-planet {
  display: block;
  width: min(300px, 80vw, 50vh);
  margin: -6% auto -3%;
  aspect-ratio: 1;
}
.success:has(.success-planet) {
  background: radial-gradient(ellipse 500px 380px at 50% 44%, rgb(var(--planet-rgb) / 18%), transparent), #090b10;
}
.success:has(.success-planet)::before {
  background-image: radial-gradient(circle, rgb(var(--planet-rgb) / 17%) 1px, transparent 1.2px);
}
.success {
  position: fixed;
  inset: 0;
  display: grid;
  grid-template-rows: 1fr auto 1fr;
  justify-items: center;
  overflow: hidden auto;
  text-align: center;
  background: radial-gradient(ellipse 480px 370px at 50% 44%, #0a2a20, transparent), #060a0a;
  color: #f4fbf8;
}

.success::before {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(circle, #a3ffda26 1px, transparent 1.2px) center / 22px 22px;
  mask-image: radial-gradient(ellipse closest-side, black, transparent);
}

.message {
  grid-row: 2;
  position: relative;
  padding: 32px 20px;
  overflow-wrap: anywhere;
}

.mark {
  position: relative;
  width: min(150px, 40vw, 32vh);
  aspect-ratio: 1;
  margin: 0 auto 24px;
}

.mark img, .mark svg, .wave {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.facet {
  opacity: 0;
  animation: assemble 640ms cubic-bezier(.18,.78,.24,1) both;
}

.left {
  clip-path: polygon(0 0, 50% 0, 50% 61%, 0 90%);
  --start: translate(-36%, -20%) rotate(-16deg);
}

.right {
  clip-path: polygon(50% 0, 100% 0, 100% 90%, 50% 61%);
  --start: translate(36%, -20%) rotate(16deg);
}

.base {
  clip-path: polygon(0 90%, 50% 61%, 100% 90%, 100% 100%, 0 100%);
  --start: translateY(42%);
}

.whole {
  filter: drop-shadow(0 0 20px #24f59640);
  animation: reveal 100ms 510ms both;
}

.mark path {
  stroke: #c0ffdd;
  stroke-width: 5;
  stroke-linejoin: round;
  stroke-dasharray: 1;
  opacity: 0;
  filter: drop-shadow(0 0 8px #34ff99);
  animation: trace 850ms 490ms both;
}

.wave {
  border-radius: 50%;
  box-shadow: 0 0 20px #47ffac38, inset 0 0 14px #47ffac30;
  opacity: 0;
  animation: ripple 1100ms 460ms ease-out both;
}

.echo { animation-delay: 700ms; }

.mark i {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: #afffcd;
  box-shadow: 0 0 8px #45ffad;
  opacity: 0;
  animation: spark 840ms 530ms ease-out both;
}

.mark i:nth-of-type(even) {
  animation-delay: 620ms;
  width: 2px;
  height: 2px;
}

h1 {
  margin: 0;
  font-size: clamp(26px, 5vw, 36px);
  line-height: 1.2;
  letter-spacing: -.035em;
  animation: rise 470ms 240ms both;
}

p {
  margin: 12px 0 0;
  color: #abbbb6;
  font-size: 16px;
  line-height: 1.5;
  animation: rise 470ms 340ms both;
}

.brand {
  position: relative;
  grid-row: 3;
  align-self: end;
  padding-bottom: max(28px, env(safe-area-inset-bottom));
  color: #a0b3ac;
  font-size: 13px;
  font-weight: 600;
}

.brand::before {
  content: '';
  display: inline-block;
  vertical-align: middle;
  margin: 0 8px 2px 0;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #52eb9f;
  box-shadow: 0 0 10px #33ef9b99;
}

.success:has(.success-planet) .brand::before {
  background: rgb(var(--planet-rgb));
  box-shadow: 0 0 10px rgb(var(--planet-rgb) / 60%);
}

@keyframes assemble {
  from { transform: var(--start); opacity: 0; }
  35% { opacity: 1; }
  80%, 95% { transform: none; opacity: 1; }
  to { opacity: 0; }
}

@keyframes reveal {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes trace {
  from { stroke-dashoffset: 1; opacity: 0; }
  20% { opacity: 1; }
  65% { stroke-dashoffset: 0; opacity: .85; }
  to { stroke-dashoffset: 0; opacity: 0; }
}

@keyframes ripple {
  from { transform: scale(.6); opacity: 0; }
  22% { opacity: .8; }
  to { transform: scale(2.4); opacity: 0; }
}

@keyframes spark {
  from { transform: rotate(var(--angle)) translateX(40px); opacity: 0; }
  25% { opacity: .95; }
  to { transform: rotate(var(--angle)) translateX(145px); opacity: 0; }
}

@keyframes rise {
  from { transform: translateY(10px); opacity: 0; }
  to { transform: none; opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .success * { animation: none !important; }
}
</style>
