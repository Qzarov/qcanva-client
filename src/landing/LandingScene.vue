<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowLeft, ArrowRight, Check, FileText, Folder, Heart, MousePointer2 } from '@lucide/vue'

defineProps<{ intent: 'photos' | 'drive' | 'workspace' }>()

const shots = [
  { id: 'lake', title: 'Август в горах', alt: 'Горное озеро' },
  { id: 'hike', title: 'На тропе', alt: 'Поход в горах' },
  { id: 'road', title: 'В пути', alt: 'Фургон в путешествии' },
  { id: 'camp', title: 'Вечер в лагере', alt: 'Палатка в лагере' },
]
const current = ref(0)
const favorites = ref(new Set<string>())
const stack = computed(() => [1, -1, 0].map(offset => shots[(current.value + offset + shots.length) % shots.length]!))
function step(delta: number) {
  current.value = (current.value + shots.length + delta) % shots.length
}
function like(id: string) {
  if (favorites.value.has(id)) favorites.value.delete(id)
  else favorites.value.add(id)
}

const files = [
  { name: 'Билеты', type: 'folder' }, { name: 'Снимки', type: 'folder' },
  { name: 'Маршрут.pdf', type: 'pdf' },
  ...shots.slice(0, 3).map(shot => ({ name: shot.id + '.jpg', type: shot.id })),
]
const selection = ref(new Set(['lake.jpg']))
function select(name: string) {
  if (selection.value.has(name)) selection.value.delete(name)
  else selection.value.add(name)
}
const checklist = ref([
  { label: 'Купить билеты', done: true },
  { label: 'Собрать рюкзак', done: false },
  { label: 'Скачать карту', done: false },
])
</script>

<template>
  <div class="scene">
    <div v-if="intent === 'photos'" class="album" role="group" aria-label="Пример фотоальбома">
      <div v-for="(shot, i) in stack" :key="shot.id" :class="['print', 'layer-' + i]" :aria-hidden="i !== 2">
        <img :src="'/landing/' + shot.id + '.webp'" :alt="i === 2 ? shot.alt : ''" draggable="false">
        <div v-if="i === 2" class="caption">
          <span aria-live="polite">{{ shot.title }}</span>
          <button aria-label="Избранное" :aria-pressed="favorites.has(shot.id)" @click="like(shot.id)">
            <Heart :fill="favorites.has(shot.id) ? 'currentColor' : 'none'" />
          </button>
        </div>
      </div>
      <svg class="sun" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="50" fill="#d4fa63" />
        <g fill="none" stroke="currentColor" stroke-width="3.8" stroke-linecap="round">
          <path d="M51 34C30 33 27 64 48 66S72 35 51 34Z"/>
          <path d="M49 24l1-12M64 27l7-10M74 36l10-5M77 49l12 1M73 63l10 6M63 73l6 10M50 77l-1 12M36 73l-6 10M27 63l-11 6M23 49l-12-1M27 36l-10-6M36 27l-6-10"/>
        </g>
      </svg>
      <div class="arrows">
        <button aria-label="Предыдущее фото" @click="step(-1)"><ArrowLeft /></button>
        <button aria-label="Следующее фото" @click="step(1)"><ArrowRight /></button>
      </div>
    </div>
    <div v-else-if="intent === 'drive'" class="panel drive" role="group" aria-label="Пример выбора файлов">
      <div class="heading"><Folder /> В горах <small aria-live="polite">Выбрано {{ selection.size }} из {{ files.length }}</small></div>
      <div class="files">
        <button v-for="item in files" :key="item.name" :aria-pressed="selection.has(item.name)" @click="select(item.name)">
          <span class="preview">
            <Folder v-if="item.type === 'folder'" class="folder-icon" fill="#d4fa63" stroke-width="1.2" />
            <FileText v-else-if="item.type === 'pdf'" class="pdf-icon" color="#bb5744" stroke-width="1.4" />
            <img v-else :src="'/landing/' + item.type + '.webp'" alt="">
          </span>
          {{ item.name }}
          <Check v-if="selection.has(item.name)" class="tick" />
        </button>
      </div>
    </div>
    <div v-else class="panel board" role="group" aria-label="Пример холста с интерактивным списком">
      <svg class="links" viewBox="0 0 100 80" preserveAspectRatio="none" aria-hidden="true">
        <path d="M26 20C26 45 68 15 68 40M26 20C26 31 24 41 24 52M28 63C54 63 43 54 65 54" />
      </svg>
      <div class="node">Август в горах</div>
      <div class="note">
        <strong>До поездки</strong>
        <label v-for="task in checklist" :key="task.label">
          <input v-model="task.done" type="checkbox">
          <span>{{ task.label }}</span>
        </label>
      </div>
      <div class="snapshot"><img src="/landing/lake.webp" alt="Озеро в горах"></div>
      <div class="pointer" aria-hidden="true"><MousePointer2 fill="currentColor" stroke="white" /> Маша</div>
    </div>
  </div>
</template>

<style scoped>
.scene {
  width: 100%;
  aspect-ratio: 1.1;
  container-type: inline-size;
  position: relative;
  color: #103f35;
  isolation: isolate;
}
.scene * { box-sizing: border-box; }
.scene button {
  appearance: none;
  margin: 0;
  border: 0;
  padding: 0;
  cursor: pointer;
  background: transparent;
  color: inherit;
  font: inherit;
  display: grid;
  place-items: center;
  transition: background .2s, color .2s, transform .2s;
}
.scene button:focus-visible, .scene input:focus-visible { outline: 3px solid #227d62; outline-offset: 3px; }
.scene img { width: 100%; height: 100%; object-fit: cover; display: block; }
.print, .panel, .snapshot {
  position: absolute;
  background: #fff;
  box-shadow: 0 2px 5px #20372a12, 0 1.6cqw 3cqw #1b312420, 0 4cqw 7cqw -3cqw #1b312435;
}
.print {
  width: 61%;
  height: 70%;
  padding: 1.8cqw;
  border-radius: .65cqw;
  transition: transform .6s cubic-bezier(.2,.75,.2,1);
}
.print img { height: 85%; }
.layer-0 { left: 19%; top: 10%; transform: translate(-16%, 0) rotate(-14deg); }
.layer-1 { left: 19%; top: 10%; transform: translate(17%, 3%) rotate(14deg); }
.layer-2 { left: 19%; top: 10%; transform: translateY(2%) rotate(-4deg) scale(1.09); }
.caption {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 17%;
  padding-left: 2cqw;
  font: italic 4.6cqw/1 Georgia, serif;
}
.caption button, .arrows button {
  width: max(8cqw, 38px);
  aspect-ratio: 1;
  border-radius: 50%;
}
.caption button[aria-pressed=true], .caption button:hover { color: #ce513c; transform: scale(1.12); }
.caption svg, .arrows svg { width: max(4cqw, 19px); height: auto; }
.sun {
  width: 17%;
  position: absolute;
  right: 12%;
  top: 6%;
  filter: drop-shadow(0 .75cqw 1cqw #21341c29);
  animation: sway 7s ease-in-out infinite alternate;
}
@keyframes sway { from { transform: rotate(-9deg); } to { transform: rotate(19deg); } }
.arrows { position: absolute; bottom: 0; right: 10%; display: flex; gap: 1.6cqw; }
.arrows button { background: #fff; border: 1px solid #103f352b; box-shadow: 0 3px 8px #103f3510; }
.arrows button:hover { background: #d4fa63; transform: translateY(-2px); }
.panel { inset: 9% 3%; border-radius: 4cqw; border: 1px solid #103f3518; }
.drive { padding: 4cqw; display: flex; flex-direction: column; gap: 3cqw; }
.heading { display: flex; gap: 1.5cqw; align-items: center; font-size: 4cqw; font-weight: 650; }
.heading svg { width: 4cqw; height: auto; }
.heading small { margin-left: auto; font-size: 2.4cqw; font-weight: 500; }
.files { flex: 1; display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: repeat(2, 1fr); gap: 2cqw; }
.files button {
  position: relative;
  background: #f6f7f4;
  border-radius: 2cqw;
  border: 1.5px solid transparent;
  font-size: 2.5cqw;
  grid-template-rows: 1fr auto;
  padding: 1cqw 1cqw 1.5cqw;
  gap: 1cqw;
}
.files button:hover { background: #eef4e5; }
.files button[aria-pressed=true] { border-color: #16745e; background: #e6f3e9; }
.preview { display: grid; width: 100%; height: 17cqw; place-items: center; }
.preview svg { width: 11cqw; height: 11cqw; }
.preview img { height: 17cqw; border-radius: 1.3cqw; }
.tick { position: absolute; width: 4cqw; height: 4cqw; top: 2cqw; right: 2cqw; background: #d4fa63; border-radius: 50%; padding: .6cqw; }
.board { background: radial-gradient(#103f3533 1px, transparent 1.2px) 0 0 / 3cqw 3cqw, #fff; }
.links { width: 100%; height: 100%; fill: none; stroke: #517666; stroke-width: .38; }
.node, .note, .pointer { position: absolute; box-shadow: 0 1cqw 2cqw #16342918; }
.node { top: 10%; left: 7%; background: #103f35; color: white; padding: 2.2cqw 4cqw; font-size: 4cqw; border-radius: 2cqw; }
.note { top: 44%; left: 6%; transform: rotate(-4deg); background: #d4fa63; padding: 3cqw; font-size: 2.9cqw; }
.note strong { display: block; font-size: 3.5cqw; margin-bottom: 1.6cqw; }
.note label { display: flex; align-items: center; gap: 1.5cqw; cursor: pointer; min-height: 5.6cqw; }
.note input { width: 3.3cqw; height: 3.3cqw; accent-color: #103f35; margin: 0; cursor: pointer; }
.note input:checked + span { text-decoration: line-through; opacity: .7; }
.snapshot { right: 6%; width: 43%; top: 32%; height: 55%; padding: 1.5cqw; transform: rotate(6deg); }
.pointer { right: 11%; top: 15%; padding: .7cqw 2cqw; background: #fa977a; color: #372317; border-radius: 2cqw; font-size: 2.6cqw; }
.pointer svg { width: 5cqw; height: auto; color: #fa977a; position: absolute; top: -3.6cqw; left: -4.3cqw; }
.scene.landing-dark .print, .scene.landing-dark .snapshot {
  background: #f6f5ed;
  box-shadow: 0 2px 6px #0003, 0 2cqw 5cqw #0004;
}
.scene.landing-dark .panel {
  border-color: #476158;
  background-color: #1b312b;
  box-shadow: 0 2cqw 6cqw #0003;
}
.scene.landing-dark .arrows button {
  border-color: #72958a;
  background: #253f37;
  color: #f3f8ef;
}
.scene.landing-dark .arrows button:hover { background: #d4fa63; color: #103f35; }
.scene.landing-dark .drive { color: #f3f8ef; }
.scene.landing-dark .files button { background: #29433a; }
.scene.landing-dark .files button:hover { background: #38574d; }
.scene.landing-dark .files button[aria-pressed=true] { background: #335546; border-color: #d4fa63; }
.scene.landing-dark .tick, .scene.landing-dark .folder-icon { color: #103f35; }
.scene.landing-dark .pdf-icon { stroke: #ff9e88; }
.scene.landing-dark .files button:focus-visible, .scene.landing-dark .arrows button:focus-visible {
  outline-color: #d4fa63;
}
.scene.landing-dark .board { background-image: radial-gradient(#a4cbbd55 1px, transparent 1.2px); }
.scene.landing-dark .links { stroke: #95b8ac; }
.scene.landing-dark .node { background: #325e50; }
.scene.landing-dark .note { color-scheme: light; }

@media (prefers-reduced-motion: reduce) {
  .scene *, .scene button { animation: none; transition: none; }
}
</style>
