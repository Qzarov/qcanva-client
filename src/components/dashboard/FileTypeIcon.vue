<!--
  A file's inline icon on tiles (`.q-tile-kind`), table rows (`ExplorerTableView`),
  and tree rows (`FeedTreeView`): crisp contour vector family icon (15..16px,
  stroke-width 1.65) on theme tokens with visually-hidden extension text for
  accessibility. No extension falls back to a plain file icon.
-->
<template>
  <span
    v-if="label"
    class="file-type"
    :class="'is-' + family"
    :style="{
      '--tone': tone,
      '--ft-size': `${size}px`,
      fontSize: `${size * 0.6}px`,
    }"
    :data-file-type="label.toLowerCase()"
  >
    <svg class="file-type-glyph" viewBox="0 0 24 24" aria-hidden="true">
      <path :d="glyphPath" />
    </svg>
    <span class="file-type-text">{{ label }}</span>
  </span>
  <FileIcon v-else :size="size" aria-hidden="true" />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { File as FileIcon } from '@lucide/vue';
import { familyOfExtension, toneOfFamily } from '../../dashboard/file-family';

const FAMILY_GLYPHS: Record<string, string> = {
  pdf: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M8 13h8 M8 17h5',
  document: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M8 13h8 M8 17h6',
  sheet: 'M4 5h16v14H4z M4 10h16 M4 15h16 M10 5v14 M15 5v14',
  slides: 'M3 4h18 M4 4v12h16V4 M12 16v4 M8.5 20h7 M8.5 12l2.5-2.5 2 2 2.5-3',
  archive: 'M5 4h14v16H5z M12 4v11 M10 7h2 M12 10h2 M10 13h2 M10 15h4v3h-4z',
  audio: 'M4 10v4 M8 7v10 M12 4v16 M16 7v10 M20 10v4',
  video: 'M4 6h16v12H4z M10 9.5l5 2.5-5 2.5z',
  picture: 'M4 5h16v14H4z M4 16l4.5-4.5 3.5 3.5 3-3 5 5 M15.5 9.5h.01',
  book: 'M5 4h13a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z M8 4v16 M14 4v6l2-1.5L18 10V4',
  code: 'M8 8l-4 4 4 4 M16 8l4 4-4 4 M13.5 6l-3 12',
  font: 'M4 19L9.5 6L15 19 M6.2 14.8h6.6 M16 14c1.3-1.2 4-1.2 4.5.8V19 M20.5 16c-3.5-.3-5 1-4.5 2.6.5 1.3 3.2 1.3 4.5-.2',
  app: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z M4 7.5L12 12l8-4.5 M12 12v9',
  text: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M8 14h8',
};

const props = withDefaults(defineProps<{ name: string; size?: number }>(), { size: 15 });

const extension = computed(() => /[^.]\.([\p{L}\p{N}]{1,8})$/u.exec(props.name)?.[1]?.toLowerCase() ?? '');
/** Five letters fit; a longer extension keeps its beginning. */
const label = computed(() => extension.value.slice(0, 5).toUpperCase());
const family = computed(() => familyOfExtension(extension.value));
const tone = computed(() => toneOfFamily(family.value));
const glyphPath = computed(() => FAMILY_GLYPHS[family.value] ?? FAMILY_GLYPHS.text!);
</script>

<style>
.file-type {
  position: relative;
  display: inline-grid;
  place-items: center;
  box-sizing: border-box;
  width: var(--ft-size, 15px);
  height: var(--ft-size, 15px);
  color: color-mix(in srgb, var(--tone) 34%, var(--ui-text-secondary));
  vertical-align: middle;
  transition: color 160ms ease;
}

:root[data-theme='light'] .file-type {
  color: color-mix(in srgb, var(--tone) 54%, var(--ui-text-secondary));
}

.file-type-glyph {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}

.file-type-glyph path {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* Extension text stays accessible to screen readers while calm contour icons show. */
.file-type-text {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}

@media (prefers-reduced-motion: reduce) {
  .file-type {
    transition: none;
  }
}
</style>
