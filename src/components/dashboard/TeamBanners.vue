<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ChevronLeft, ChevronRight, X } from '@lucide/vue';

const props = defineProps<{ locale: string }>();
const labels = {
  ru: { news: 'Новости', promo: 'Акция', update: 'Обновление', message: 'От команды', heading: 'Сообщения команды', prev: 'Назад', next: 'Вперёд', close: 'Закрыть' },
  en: { news: 'News', promo: 'Offer', update: 'Update', message: 'From the team', heading: 'Team messages', prev: 'Previous', next: 'Next', close: 'Close' },
};
const lang = computed(() => props.locale === 'ru' ? 'ru' : 'en');
const copy = computed(() => labels[lang.value]);
interface Message {
  kind: 'news' | 'promo' | 'update' | 'message';
  art: 'orbit' | 'pages' | 'keys' | 'folder';
  ru: { title: string; body: string };
  en: { title: string; body: string };
}
function valid(item: Message) {
  return item && ['news','promo','update','message'].includes(item.kind)
    && ['orbit','pages','keys','folder'].includes(item.art)
    && [item.ru,item.en].every(text => typeof text?.title === 'string' && text.title.trim()
      && typeof text.body === 'string' && text.body.trim());
}
const messages = ref<Message[]>([]);
const active = ref<Message>();
const dialog = ref<HTMLDialogElement>();
const rail = ref<HTMLElement>();
const canPrev = ref(false);
const canNext = ref(false);
const controller = new AbortController();
let resize: ResizeObserver | undefined;
function sync() {
  const el = rail.value;
  if (!el) return;
  canPrev.value = el.scrollLeft > 1;
  canNext.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
}
function move(direction: number) {
  const el = rail.value;
  if (!el?.firstElementChild) return;
  const step = el.firstElementChild.getBoundingClientRect().width + parseFloat(getComputedStyle(el).columnGap);
  el.scrollBy({ left: direction * step });
}
function focusAdjacent(event: KeyboardEvent, direction: number) {
  const button = event.target;
  if (!(button instanceof HTMLButtonElement)) return;
  const adjacent = direction > 0 ? button.nextElementSibling : button.previousElementSibling;
  if (adjacent instanceof HTMLButtonElement) {
    adjacent.focus({ preventScroll: true });
    adjacent.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}
async function open(item: Message) {
  active.value = item;
  await nextTick();
  dialog.value?.showModal();
}
watch(rail, el => {
  if (!el) return;
  sync();
  if (typeof ResizeObserver !== 'undefined') {
    resize = new ResizeObserver(sync);
    resize.observe(el);
  }
});
onMounted(async () => {
  try {
    const response = await fetch('/team-messages.json', { cache: 'no-store', signal: controller.signal, mode: 'same-origin' });
    if (!response.ok) return;
    const items = await response.json();
    if (Array.isArray(items)) messages.value = items.filter(valid);
  } catch { /* Optional content, including on offline clients. */ }
});
onBeforeUnmount(() => { controller.abort(); resize?.disconnect(); });
</script>

<template>
  <section v-if="messages.length" class="messages" :aria-label="copy.heading">
    <div ref="rail" class="rail" @scroll.passive="sync"
      @keydown.left.stop.prevent="focusAdjacent($event, -1)" @keydown.right.stop.prevent="focusAdjacent($event, 1)">
      <button v-for="(item,index) in messages" :key="index" type="button"
        class="banner" :class="item.art" aria-haspopup="dialog" @click="open(item)">
        <span class="label">{{ copy[item.kind] }}</span>
        <span class="title">{{ item[lang].title }}</span>
        <svg viewBox="0 0 120 110" aria-hidden="true" fill="none">
          <g stroke="currentColor" stroke-width="1.3" opacity=".65">
            <path d="M16 22v10m-5-5h10M95 81v14m-7-7h14M96 12v8m-4-4h8"/>
            <circle cx="30" cy="92" r="2"/>
          </g>
          <g v-if="item.art === 'orbit'" transform="rotate(-24 60 55)" stroke="currentColor">
            <circle cx="60" cy="55" r="33" fill="currentColor" fill-opacity=".18"/>
            <ellipse cx="60" cy="55" rx="17" ry="33"/>
            <path d="M31 40Q60 51 89 40M31 70Q60 59 89 70M27 55h66M60 22v66"/>
            <ellipse cx="60" cy="55" rx="55" ry="12" transform="rotate(-13 60 55)" stroke-width="2"/>
            <circle cx="103" cy="37" r="5" fill="currentColor"/>
          </g>
          <g v-else-if="item.art === 'pages'" transform="rotate(13 62 55)" stroke="currentColor" stroke-width="1.6">
            <rect x="34" y="26" width="51" height="66" rx="6" transform="rotate(-28 60 55)" fill="currentColor" fill-opacity=".16"/>
            <path d="M42 17h34l15 15v45q0 7-7 7H42q-7 0-7-7V24q0-7 7-7Z" fill="currentColor" fill-opacity=".4"/>
            <path d="M76 17v15h15M46 41h33M46 50h33M46 59h21M46 68h15" stroke-width="3"/>
          </g>
          <g v-else-if="item.art === 'keys'" transform="rotate(-14 60 55)" stroke="currentColor" stroke-width="1.5">
            <rect x="18" y="39" width="45" height="44" rx="10" fill="currentColor" fill-opacity=".16"/>
            <rect x="18" y="33" width="45" height="44" rx="10"/>
            <rect x="65" y="31" width="39" height="43" rx="9" fill="currentColor" fill-opacity=".3"/>
            <rect x="65" y="25" width="39" height="43" rx="9"/>
            <path d="M35 61h11V50a4 4 0 1 1 4 4H31a4 4 0 1 1 4-4v15a4 4 0 1 1-4-4h19a4 4 0 1 1-4 4v-8M79 37v19m12-19L79 48l12 8" stroke-width="2.5"/>
          </g>
          <g v-else transform="rotate(-12 60 55)" stroke="currentColor" stroke-width="1.6">
            <path d="M23 32q0-6 6-6h23l8 9h30q6 0 6 6v40H23Z" fill="currentColor" fill-opacity=".23"/>
            <rect x="35" y="34" width="50" height="36" rx="4" transform="rotate(-9 60 55)" fill="currentColor" fill-opacity=".6"/>
            <path d="M23 81l10-34h71L94 81Z" fill="currentColor" fill-opacity=".6"/>
          </g>
        </svg>
      </button>
    </div>
    <button v-if="canPrev" type="button" class="nav prev" :aria-label="copy.prev" @click="move(-1)"><ChevronLeft :size="16"/></button>
    <button v-if="canNext" type="button" class="nav next" :aria-label="copy.next" @click="move(1)"><ChevronRight :size="16"/></button>
    <dialog ref="dialog" aria-labelledby="team-title" @close="active = undefined" @keydown.stop>
      <template v-if="active">
        <button type="button" class="close" :aria-label="copy.close" @click="dialog?.close()"><X :size="18"/></button>
        <span class="label">{{ copy[active.kind] }}</span>
        <h3 id="team-title">{{ active[lang].title }}</h3>
        <p>{{ active[lang].body }}</p>
      </template>
    </dialog>
  </section>
</template>

<style scoped>
.messages { container-type: inline-size; position: relative; min-width: 0; margin: 0 0 24px; }
.rail { display: grid; grid-auto-flow: column; grid-auto-columns: 100%; gap: 12px; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; overscroll-behavior-x: contain; }
.rail::-webkit-scrollbar { display: none; }
@container (min-width: 600px) { .rail { grid-auto-columns: calc((100% - 12px) / 2); } }
@container (min-width: 940px) { .rail { grid-auto-columns: calc((100% - 24px) / 3); } }
.banner {
  --h: 170; position: relative; overflow: hidden; scroll-snap-align: start;
  display: flex; flex-direction: column; justify-content: center; gap: 7px; height: 112px;
  padding: 12px 32% 12px 22px; text-align: left; cursor: pointer; font: inherit;
  background: radial-gradient(ellipse at 90% 85%, hsl(var(--h) 48% 34%), transparent 65%),
    linear-gradient(120deg,hsl(var(--h) 35% 14%),hsl(var(--h) 46% 21%));
  color: hsl(var(--h) 80% 97%); border-radius: 16px; border: 1px solid hsl(var(--h) 55% 70% / .28);
}
.pages { --h: 220; }
.keys { --h: 276; }
.folder { --h: 30; }
.banner svg { position: absolute; width: 32%; max-height: 100%; right: 1%; top: 50%; transform: translateY(-50%); }
.banner svg, .banner .label { color: hsl(var(--h) 82% 80%); }
.label { text-transform: uppercase; font: 650 10px/1.3 system-ui; letter-spacing: .11em; }
.title { font-size: 16px; line-height: 1.2; font-weight: 650; text-wrap: balance; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; }
.nav, .close { position: absolute; display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border-radius: 50%; cursor: pointer; border: 1px solid #ffffff36; background: #151d26ed; color: white; }
.nav { top: calc(50% - 14px); box-shadow: 0 2px 9px #12182c40; }
.prev { left: -10px; }
.next { right: -10px; }
.close { right: 16px; top: 16px; }
.messages button:focus-visible { outline: 2px solid currentColor; outline-offset: -4px; }
dialog { width: min(410px, 88vw); padding: 24px; margin: auto; box-sizing: border-box; border-radius: 18px; background: #202529; color: #f4faf6; border: 1px solid #80808056; overflow-wrap: anywhere; }
dialog::backdrop { background: #090d14a1; backdrop-filter: blur(5px); }
dialog h3 { margin: 14px 0 10px; font-size: 21px; }
dialog p { line-height: 1.55; margin: 0; }
:root[data-theme='light'] .banner { color: hsl(var(--h) 54% 17%); background: linear-gradient(110deg,hsl(var(--h) 72% 96%),hsl(var(--h) 70% 85%)); }
:root[data-theme='light'] .banner svg, :root[data-theme='light'] .banner .label { color: hsl(var(--h) 65% 33%); }
:root[data-theme='light'] dialog { color: #16211c; background: white; }
@media (prefers-reduced-motion: no-preference) {
  .rail { scroll-behavior: smooth; }
  .banner svg { transition: transform .24s; }
  .banner:hover svg { transform: translateY(-50%) rotate(5deg) scale(1.06); }
}
</style>
