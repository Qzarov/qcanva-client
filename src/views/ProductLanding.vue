<script setup lang="ts">
import { planetEnabled } from '../brand/planet';
import QSpaceMark from '../components/QSpaceMark.vue';
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ArrowDown, ArrowRight, Camera, FolderOpen, PanelsTopLeft } from '@lucide/vue'
import { isAuthenticated } from '../api/client'
import { type Intent, authLink, destination } from '../landing/intent'
import ThemeMenu from '../components/ThemeMenu.vue'
import { useTheme } from '../composables/useTheme'
import LandingScene from '../landing/LandingScene.vue'

const props = defineProps<{ intent: Intent }>()
const pages = {
  photos: {
    label: 'Фото', icon: Camera, title: 'Фото и альбомы',
    first: 'Все ваши фото.', second: 'Одна', emphasis: 'история.',
    lead: 'Смотрите снимки из QSpace и Яндекс Диска в одной галерее. Собирайте альбомы и делитесь ими по ссылке.',
    action: 'Создать альбом', photo: 'lake', story: 'Горы глазами друзей',
    steps: [
      ['Соберите кадры поездки', 'Создайте альбом «Август в горах» и добавьте туда снимки с перевала, с берега озера и из лагеря.'],
      ['Выберите любимые', 'Если доступен поиск по смыслу, введите «озеро в горах». Добавьте в избранное кадры, к которым хочется возвращаться.'],
      ['Покажите альбом', 'Отправьте друзьям одну ссылку на всю поездку. Так фотографии останутся вместе даже спустя год.'],
    ],
    closing: 'С чего начнётся ваш альбом?',
  },
  drive: {
    label: 'Диск', icon: FolderOpen, title: 'Облачный диск',
    first: 'Ваши файлы.', second: 'Всё под', emphasis: 'рукой.',
    lead: 'Работайте с файлами QSpace и Яндекс Диска в одном окне. Синхронизируйте папки на подключённых компьютерах.',
    action: 'Открыть диск', photo: 'road', story: 'Всё для поездки в горы',
    steps: [
      ['Сложите документы в папку', 'Загрузите билеты, карту и подтверждение бронирования в одну папку «Август в горах».'],
      ['Найдите нужный файл', 'На вокзале введите часть названия билета в поиск и откройте его прямо из результатов.'],
      ['Поделитесь маршрутом', 'Передайте друзьям ссылку на файл с маршрутом. Остальные документы останутся в вашей папке.'],
    ],
    closing: 'Что возьмёте в дорогу?',
  },
  workspace: {
    label: 'Пространство', icon: PanelsTopLeft, title: 'Рабочее пространство',
    first: 'Общие идеи.', second: 'Один', emphasis: 'план.',
    lead: 'Развивайте идеи на канвасе, пишите документы вместе и распределяйте задачи на канбан-доске.',
    action: 'Открыть QSpace', photo: 'hike', story: 'Как спланировать поход в горы',
    steps: [
      ['Набросайте маршрут', 'Разместите на канвасе фотографии мест и заметки. Соедините точки маршрута стрелками.'],
      ['Согласуйте детали', 'Импортируйте заметки из Markdown в общий документ. Вместе запишите даты, места ночёвок и список снаряжения.'],
      ['Разделите подготовку', 'Подключите ИИ-помощника через MCP и дайте ему доступ на чтение плана. Попросите составить список задач для доски.'],
    ],
    closing: 'Какую идею обсудим первой?',
  },
}
const themeEnabled = import.meta.env.VITE_QSPACE_LANDING_THEME_ENABLED === '1'
const { effectiveTheme } = useTheme()
const dark = computed(() => themeEnabled && effectiveTheme.value === 'dark')
const route = useRoute()
const product = ref<HTMLElement>()
const story = ref<HTMLElement>()
watch(() => route.path, () => {
  if (product.value) product.value.scrollTop = 0
})
const page = computed(() => pages[props.intent])
const signedIn = isAuthenticated()
const target = computed(() => signedIn ? destination(props.intent) : authLink(props.intent, 'register'))
const originalTitle = document.title
const existing = document.querySelector<HTMLMetaElement>('meta[name="description"]')
const description = existing ?? document.createElement('meta')
const previous = description.content
description.name = 'description'
if (!existing) document.head.append(description)
watch([page, () => route.fullPath], ([next]) => {
  document.title = next.title + ' — QSpace'
  description.content = next.lead
}, { immediate: true })
onUnmounted(() => {
  if (existing) description.content = previous
  else description.remove()
  if (document.title === page.value.title + ' — QSpace') document.title = originalTitle
})
</script>

<template>
  <div ref="product" class="product" :class="{ themed: themeEnabled, dark }">
    <header class="wrap mast">
      <RouterLink class="brand" to="/">
        <QSpaceMark v-if="planetEnabled()" width="34" height="34" />
        <svg v-else width="34" height="34" viewBox="0 0 36 36" aria-hidden="true">
          <path fill="#178656" fill-rule="evenodd" d="M15 4Q18 -1 21 4L35 29Q37 33 32 33H4Q-1 33 1 29ZM18 13L11 26H25Z"/>
        </svg>QSpace
      </RouterLink>
      <nav aria-label="Продукты">
        <RouterLink v-for="(item, key) in pages" :key="key"
          :to="signedIn && key === 'drive' ? '/for/drive' : '/' + key"
          :class="{ selected: key === intent }">{{ item.label }}</RouterLink>
        <RouterLink to="/downloads">Приложения</RouterLink>
      </nav>
      <div class="account">
        <RouterLink v-if="!signedIn" :to="authLink(intent, 'login')">Войти</RouterLink>
        <RouterLink class="pill" :to="target">{{ signedIn ? 'Открыть QSpace' : 'Регистрация' }}</RouterLink>
        <ThemeMenu v-if="themeEnabled" />
      </div>
    </header>
    <main>
      <section class="wrap hero">
        <div class="copy">
          <div class="eyebrow"><component :is="page.icon" :size="18" />{{ page.title }}</div>
          <h1>{{ page.first }}<br>{{ page.second }} <em>{{ page.emphasis }}</em></h1>
          <p>{{ page.lead }}</p>
          <div class="actions">
            <RouterLink class="pill" :to="target">{{ page.action }} <ArrowRight :size="20" /></RouterLink>
            <button type="button" class="learn" @click="story?.scrollIntoView()">Как это работает <ArrowDown :size="16" /></button>
          </div>
        </div>
        <div class="scene"><LandingScene :class="{ 'landing-dark': dark }" :intent="intent" /></div>
      </section>
      <section ref="story" id="story" class="wrap story">
        <img :src="'/landing/' + page.photo + '.webp'" alt="" loading="lazy">
        <div>
          <span class="caption">QSpace в путешествии</span>
          <h2>{{ page.story }}</h2>
          <ol>
            <li v-for="([heading, text], i) in page.steps" :key="heading">
              <span>0{{ i + 1 }}</span><div><h3>{{ heading }}</h3><p>{{ text }}</p></div>
            </li>
          </ol>
        </div>
      </section>
      <section class="closing">
        <h2>{{ page.closing }}</h2>
        <RouterLink class="pill" :to="target">{{ page.action }} <ArrowRight :size="20" /></RouterLink>
      </section>
    </main>
    <footer class="wrap"><strong>QSpace</strong><RouterLink to="/downloads">Скачать приложения <ArrowRight :size="16" /></RouterLink></footer>
  </div>
</template>

<style scoped>
.product {
  --forest: #103f35;
  --lime: #d4fa63;
  background: #f7f7f2;
  color: var(--forest);
  color-scheme: light;
  font: 500 16px/1.4 Arial, sans-serif;
  height: 100dvh;
  overflow-x: hidden;
  overflow-y: auto;
}
.product.dark {
  --forest: #eff8ef;
  color-scheme: dark;
  background: #091e19;
}
.dark .brand path { fill: #73d59f; }
.dark .mast, .dark .story, .dark li { border-color: #d3f9df30; }
.dark p { color: #bdd1c8; }
.dark em, .dark li span, .dark a:not(.pill):hover, .dark .learn:hover { color: var(--lime); }
.dark .selected::after { background: var(--lime); }
.dark .eyebrow { background: #203d2f; color: var(--lime); }
.dark .closing { background: #133a2e; }
.dark .pill { background: var(--lime); color: #103f35; }
.dark .pill:hover { background: #e2ff96; }
.themed :deep(.theme-menu-trigger) { border-radius: 50%; color: inherit; }
.themed :deep(.theme-menu-popover) {
  min-width: 178px;
  padding: 6px;
  border-radius: 18px;
  color: var(--forest);
  background: #fff;
}
.dark :deep(.theme-menu-popover) { background: #14352c; }
.themed :deep(.theme-selector) { grid-template-columns: 1fr; }
.themed :deep(.theme-selector-option) {
  justify-content: flex-start;
  min-height: 40px;
  font-size: 14px;
  gap: 10px;
  color: inherit;
  border-radius: 12px;
}
.themed :deep(.theme-selector-option span:first-child) { width: 20px; font-size: 17px; }
.themed :deep(.theme-selector-option:hover) { background: color-mix(in srgb, var(--forest) 8%, transparent); }
.themed :deep(.theme-selector-option.active) { background: var(--lime); color: #103f35; border-color: transparent; }
.wrap { width: min(90%, 1400px); margin-inline: auto; }
.mast, nav, .account, .actions, footer, a, .eyebrow { display: flex; align-items: center; }
.mast, footer { justify-content: space-between; padding-block: 26px; }
.mast { border-bottom: 1px solid #103f3521; font-size: 15px; }
a { gap: 8px; color: inherit; text-decoration: none; white-space: nowrap; }
.brand { font-size: 26px; font-weight: 700; letter-spacing: -.065em; }
nav { gap: clamp(18px, 2.4vw, 40px); }
nav a { position: relative; padding-block: 9px; }
.selected { font-weight: bold; }
.selected::after { content: ''; position: absolute; inset: auto 0 1px; height: 3px; background: #70b44c; border-radius: 4px; }
.account, .actions { gap: clamp(16px, 2vw, 32px); }
.pill { background: var(--forest); color: white; padding: 17px 26px; border-radius: 100px; gap: 18px; font-weight: 600; }
.account .pill { padding: 12px 22px; }
a:not(.pill):hover { color: #267456; }
.pill:hover { background: #21604d; }
.hero { display: grid; grid-template-columns: 46% 54%; align-items: center; padding-block: clamp(42px, 5vw, 84px) clamp(64px, 7vw, 112px); }
.scene { aspect-ratio: 1.1; min-width: 0; }
.copy { position: relative; z-index: 1; }
.eyebrow { width: fit-content; gap: 9px; background: var(--lime); padding: 8px 15px; border-radius: 32px; font-size: 14px; font-weight: 600; }
h1, h2, h3, p, ol { margin: 0; padding: 0; color: inherit; }
h1 { margin: .36em 0 .32em; font-size: min(5.86vw, 91px); line-height: 1.02; letter-spacing: -.073em; font-weight: 600; }
em { font: italic 1.09em/1 'Times New Roman', serif; letter-spacing: -.064em; }
p { line-height: 1.55; color: #465e56; }
.copy p { width: 88%; max-width: 455px; font-size: clamp(17px, 1.4vw, 21px); }
.actions { margin-top: 36px; flex-wrap: wrap; }
.learn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  font-size: 15px;
  cursor: pointer;
}
.learn:hover { color: #267456; }
.story { display: grid; grid-template-columns: 46% 46%; justify-content: space-between; border-top: 1px solid #103f3521; padding-block: clamp(60px, 7vw, 112px); }
.story img { width: 100%; height: 100%; min-height: 0; object-fit: cover; border-radius: 28px; }
.caption { text-transform: uppercase; font-size: 12px; letter-spacing: .12em; font-weight: bold; }
h2 { font-size: clamp(38px, 4vw, 64px); line-height: 1.04; letter-spacing: -.055em; margin: 20px 0 36px; text-wrap: balance; }
ol { list-style: none; }
li { display: flex; gap: 24px; border-top: 1px solid #103f3521; padding: 21px 0; }
li span { font: italic 24px Georgia, serif; }
h3 { font-size: 21px; letter-spacing: -.03em; margin-bottom: 5px; }
.closing { background: var(--forest); color: #f7f7f2; text-align: center; padding: 80px 5%; }
.closing .pill { display: inline-flex; background: var(--lime); color: #103f35; }
.closing .pill:hover { background: #e2ff96; }
footer { padding-block: 38px; }
footer strong { font-size: 23px; letter-spacing: -.06em; }
@media (prefers-reduced-motion: no-preference) {
  .pill { transition: transform .2s, background .2s; }
  .pill:hover { transform: translateY(-2px); }
}
@media (max-width: 1000px) {
  .mast { flex-wrap: wrap; row-gap: 14px; padding-block: 16px 10px; }
  nav { order: 3; width: 100%; justify-content: center; gap: 6vw; }
  .actions .pill { padding: 15px 20px; gap: 10px; }
  .actions { margin-top: 24px; }
}
@media (max-width: 760px) {
  .hero, .story { grid-template-columns: 100%; gap: 28px; }
  .hero { padding-block: 40px; }
  .copy p { width: 100%; }
  h1 { font-size: min(12.8vw, 78px); }
  .scene { width: 100%; max-width: 530px; margin-inline: auto; }
  .story img { aspect-ratio: 1.55; height: auto; }
  nav { justify-content: space-between; gap: 0; font-size: clamp(12px, 3.35vw, 15px); }
  .brand { font-size: 21px; gap: 5px; }
  .brand :is(svg, .q-mark) { width: 26px; }
  .account { font-size: 13px; gap: 12px; }
  .account .pill { padding: 10px 14px; }
  .actions, .learn, footer { font-size: 14px; }
  .actions { gap: 14px; }
  .actions .pill { padding: 14px 16px; }
  .closing { padding-block: 52px; }
}
@media (max-width: 400px) {
  .themed .account { gap: 8px; }
  .themed .account .pill { padding-inline: 10px; }
}
@media (max-width: 350px) {
  .themed .brand { font-size: 18px; gap: 3px; }
  .themed .brand :is(svg, .q-mark) { width: 21px; }
  .themed .account { font-size: 12px; gap: 6px; }
}
</style>
