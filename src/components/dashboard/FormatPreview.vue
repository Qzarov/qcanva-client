<!-- A file without a picture: a page in the colour of its kind with the extension written large. -->
<template>
  <span class="format-preview" :class="'is-' + family" :style="{ '--tone': toneOfFamily(family) }" data-format-preview data-file-placeholder aria-hidden="true">
    <!-- One drawing for every size of tile: the page, its corner, the mark and the name scale together. -->
    <svg class="format-page" viewBox="0 0 60 76">
      <path class="format-sheet" d="M8 0h33l19 19v49a8 8 0 0 1-8 8H8a8 8 0 0 1-8-8V8a8 8 0 0 1 8-8z" />
      <path class="format-fold" d="M41 0l19 19H47a6 6 0 0 1-6-6z" />
      <path class="format-mark" :d="mark" transform="translate(9 13) scale(0.75)" />
      <text x="30" y="60" text-anchor="middle" :style="{ fontSize: fontSize + 'px' }" data-file-placeholder-text>{{ label }}</text>
    </svg>
    <!-- The list's 32px square holds only the mark. -->
    <svg class="format-list-mark" viewBox="0 0 32 32"><path :d="mark" /></svg>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from '../../composables/useI18n';
import { familyOfExtension, toneOfFamily } from '../../dashboard/file-family';

const props = defineProps<{ name: string }>();
const { t } = useI18n();

const LINES = 'M6 8h13M6 16h20M6 24h20';
const MARKS: Record<string, string> = {
  sheet: 'M4 6h24v20H4z M4 13h24M4 20h24M12 6v20M20 6v20',
  slides: 'M3 5h26M5 5v17h22V5M16 22v4l-5 3M16 26l5 3M10 17l5-5 4 3 4-5',
  archive: 'M16 2v14M11 3h5M16 7h5M11 11h5M16 15h5M13 17h6l2 11H11zM15 24h2',
  font: 'M2 26l9-21 9 21M6 18h10M21 15q7-4 7 3v8M28 19q-9-1-7 5 2 4 7 0',
  picture: 'M4 6h24v20H4zM4 23l8-9 6 6 4-4 6 7M21 11h.5',
  video: 'M4 6h24v20H4zM13 11l8 5-8 5z',
  audio: 'M13 24V8l13-3v16M13 24a4 3.5 0 1 1-8 0 4 3.5 0 1 1 8 0M26 21a4 3.5 0 1 1-8 0 4 3.5 0 1 1 8 0',
  code: 'M11 9l-7 7 7 7M21 9l7 7-7 7M18 6l-4 20',
  app: 'M16 3l12 7v12l-12 7-12-7V10zM4 10l12 7 12-7M16 17v12',
};

const extension = computed(() => /^.+?\.(tar\.(?:gz|bz2|xz|zst)|[\p{L}\p{N}_+-]+)$/iu.exec(props.name)?.[1]?.toUpperCase() ?? '');
const label = computed(() => extension.value || t('addFile').toUpperCase());
/** The page is 60 wide: large up to four letters, smaller for a longer name. */
const fontSize = computed(() => Math.min(18, 80 / Math.max(label.value.length, 1)).toFixed(2));
const family = computed(() => (extension.value.startsWith('TAR.') ? 'archive' : familyOfExtension(extension.value)));
const mark = computed(() => MARKS[family.value] ?? LINES);
</script>

<style scoped>
.format-preview {
  --tint: 13%;
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  container-type: size;
  isolation: isolate;
  overflow: hidden;
  pointer-events: none;
  background: color-mix(in srgb, var(--tone) var(--tint), var(--ui-surface-solid, #fff));
}
:root[data-theme='dark'] .format-preview { --tint: 22%; }
.format-page {
  height: min(76cqh, 80cqw, 132px);
  aspect-ratio: 60 / 76;
  overflow: visible;
  filter: drop-shadow(0 2px 5px rgba(0, 0, 0, 0.22));
}
.format-sheet { fill: var(--tone); }
.format-fold { fill: color-mix(in srgb, var(--tone) 45%, #fff); }
.format-mark,
.format-list-mark path {
  fill: none;
  stroke: #fff;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.format-mark { opacity: 0.72; }
.format-page text {
  fill: #fff;
  font-family: 'Noto Sans', system-ui, sans-serif;
  font-weight: 800;
  letter-spacing: -0.02em;
}
.format-list-mark { display: none; }
.dashboard-list-view .format-page { display: none; }
.dashboard-list-view .format-list-mark { display: block; width: 18px; height: 18px; }
.dashboard-list-view .format-list-mark path { stroke: var(--tone); }
</style>
