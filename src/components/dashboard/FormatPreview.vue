<template>
  <span class="format-preview" :class="'is-' + family" data-format-preview data-file-placeholder aria-hidden="true">
    <span class="paper">
      <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
        <path :d="marks[family]" />
      </svg>
      <span class="extension" data-file-placeholder-text :style="{ fontSize: 'min(' + fontSize + 'cqw, ' + fontSize + 'cqh)' }">{{ label }}</span>
    </span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from '../../composables/useI18n';

const props = defineProps<{ name: string }>();
const { t } = useI18n();

const marks = {
  sheet: 'M4 6h24v20H4z M4 13h24M4 20h24M12 6v20M20 6v20',
  document: 'M5 7h13M5 14h22M5 20h22M5 26h15',
  slides: 'M3 5h26M5 5v17h22V5M16 22v4l-5 3M16 26l5 3M10 17l5-5 4 3 4-5',
  archive: 'M16 2v14M11 3h5M16 7h5M11 11h5M16 15h5M13 17h6l2 11H11zM15 24h2',
  font: 'M2 26l9-21 9 21M6 18h10M21 15q7-4 7 3v8M28 19q-9-1-7 5 2 4 7 0',
  file: 'M7 3h12l6 6v20H7zM18 3v7h7M12 17h8M12 22h5',
};

const extension = computed(() => /^.+?\.(tar\.(?:gz|bz2|xz|zst)|[\p{L}\p{N}_+-]+)$/iu.exec(props.name)?.[1]?.toUpperCase() ?? '');
const label = computed(() => extension.value || t('addFile').toUpperCase());
const fontSize = computed(() => Math.min(18, 68 / Math.max(label.value.length, 1)));
const family = computed(() => {
  const ext = extension.value;
  if (/^(XLS[XMB]?|ODS|CSV|TSV|NUMBERS)$/.test(ext)) return 'sheet';
  if (/^(DOC[XM]?|ODT|RTF|PAGES|PDF|MD|TXT|EPUB|FB2)$/.test(ext)) return 'document';
  if (/^(PPT[XM]?|PPSX?|ODP|KEY)$/.test(ext)) return 'slides';
  if (/^(ZIP|7Z|RAR|TAR|TGZ|TBZ2?|TXZ|GZ|BZ2|XZ|ZST|TAR\..+)$/.test(ext)) return 'archive';
  if (/^(TTF|OTF|TTC|WOFF2?|EOT)$/.test(ext)) return 'font';
  return 'file';
});
</script>

<style scoped>
.format-preview {
  --accent: #63758f;
  --base: #f9fbff;
  --ink: #09192e;
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  container-type: size;
  isolation: isolate;
  overflow: hidden;
  pointer-events: none;
  color: color-mix(in srgb, var(--accent) 64%, var(--ink));
  background: linear-gradient(145deg, color-mix(in srgb, var(--accent) 10%, var(--base)), color-mix(in srgb, var(--accent) 28%, var(--base)));
}
:root[data-theme='dark'] .format-preview {
  --base: #151a24;
  --ink: #fff;
}
.is-sheet { --accent: #149568; }
.is-document { --accent: #3e84eb; }
.is-slides { --accent: #ec683b; }
.is-archive { --accent: #df9514; }
.is-font { --accent: #9962e6; }
.paper {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: min(66cqw, 73cqh);
  height: 80cqh;
  gap: 5cqh;
  border-radius: 7cqh;
  background: color-mix(in srgb, var(--accent) 5%, var(--base));
  clip-path: polygon(0 0, calc(100% - 18cqh) 0, 100% 18cqh, 100% 100%, 0 100%);
}
.paper::after {
  content: '';
  position: absolute;
  inset: 0 0 auto auto;
  width: 18cqh;
  height: 18cqh;
  border-bottom-left-radius: 4cqh;
  background: color-mix(in srgb, var(--accent) 65%, var(--base));
}
.paper svg { width: 24cqh; height: 24cqh; color: var(--accent); }
.extension {
  max-width: 92%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font: 800 14px/1.15 system-ui, sans-serif;
  letter-spacing: -.035em;
  color: color-mix(in srgb, var(--accent) 55%, var(--ink));
}
.dashboard-list-view .paper { background: none; clip-path: none; width: 100%; }
.dashboard-list-view .paper::after, .dashboard-list-view .extension { display: none; }
.dashboard-list-view .paper svg { width: 18px; height: 18px; color: inherit; }
</style>
