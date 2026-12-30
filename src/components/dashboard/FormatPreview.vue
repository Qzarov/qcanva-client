<!--
  Unified full-bleed vector tile preview (T-045 + T-065 UnifiedEntityRef).
  Renders every file without a raster preview, Q Space `text-document` without a render,
  `.md` note, and unprocessed Gallery media item in one architectural vector frame
  built strictly on `--ui-*` theme tokens.
-->
<template>
  <span
    class="format-preview"
    :class="[
      'is-' + descriptor.family,
      'is-visual-' + descriptor.visualKind,
      {
        'is-compact': compact,
        'is-unified-doc': descriptor.isDocumentUnified,
        'has-snippet': snippetLines.length > 0 && !compact,
      },
    ]"
    :style="{ '--tone': descriptor.tone }"
    :data-entity-visual="descriptor.visualKind"
    data-format-preview
    data-file-placeholder
    aria-hidden="true"
  >
    <span class="format-blueprint-grid" />
    <span v-if="!compact" class="format-chip-top">
      <span class="format-chip-dot" />
      <span class="format-chip-label" data-file-placeholder-text>{{ displayLabel }}</span>
    </span>
    <svg class="format-blueprint-art" viewBox="0 0 40 40">
      <g v-if="art.fill" class="format-art-fill"><path :d="art.fill" /></g>
      <path class="format-art-stroke" :d="art.stroke" />
      <path v-if="art.accent" class="format-art-accent" :d="art.accent" />
    </svg>
    <span v-if="compact" class="format-chip-compact" data-file-placeholder-text>{{ displayLabel }}</span>
    <span v-if="snippetLines.length && !compact" class="format-blueprint-snippet">
      <span v-for="(line, i) in snippetLines" :key="i" class="format-snippet-line">{{ line }}</span>
    </span>

    <!-- Compact 32px list mark used inside .dashboard-list-view -->
    <svg class="format-list-mark" viewBox="0 0 40 40">
      <path :d="art.stroke" />
    </svg>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from '../../composables/useI18n';
import {
  resolveEntityPreview,
  type EntityVisualKind,
  type UnifiedEntityRef,
} from '../../dashboard/entity-preview';

interface VectorArtwork {
  stroke: string;
  accent?: string;
  fill?: string;
}

const ARTWORK: Record<EntityVisualKind, VectorArtwork> = {
  markdown: {
    fill: 'M7 8h15v3.5H7z',
    stroke: 'M7 16.5h26M7 22h21M7 27.5h14',
    accent: 'M7 9.5h14M28.5 26l3 3 3-3M31.5 21v8',
  },
  document: {
    fill: 'M7 8h16v3.5H7z',
    stroke: 'M7 16.5h26M7 22h26M7 27.5h19M7 32.5h12',
    accent: 'M7 9.5h15',
  },
  pdf: {
    fill: 'M6 7h28v7H6z M6 18h12v14H6z',
    stroke: 'M6 7h28v7H6z M6 18h12v14H6z M22 19h12M22 24.5h12M22 30h8',
    accent: 'M10 10.5h14',
  },
  sheet: {
    fill: 'M5 7h30v7H5z',
    stroke: 'M5 7h30v26H5z M5 14h30M5 20.5h30M5 27h30M15 7v26M25 7v26',
    accent: 'M8 10.5h4M18 10.5h4M28 10.5h4',
  },
  slides: {
    fill: 'M5 7h30v20H5z',
    stroke: 'M4 7h32M5 7v20h30V7M20 27v5M14 32h12',
    accent: 'M11 22.5v-4M17 22.5v-8M23 22.5v-6M29 22.5v-10.5',
  },
  code: {
    stroke: 'M13 12.5l-7 7.5 7 7.5M27 12.5l7 7.5-7 7.5',
    accent: 'M22.5 9.5l-5 21',
  },
  archive: {
    fill: 'M15.5 22h9l1.5 11.5a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2z',
    stroke: 'M20 4.5v17.5M15.5 7.5h4.5M20 11.5h4.5M15.5 15.5h4.5M20 19.5h4.5M15.5 22h9l1.5 11.5a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2z',
    accent: 'M18.5 29h3',
  },
  audio: {
    stroke: 'M6 17v6M10.5 13v14M15.5 9v22M20 6v28M24.5 11v18M29.5 14v12M34 17v6',
    accent: 'M15.5 9v22M20 6v28M24.5 11v18',
  },
  video: {
    fill: 'M5 8h30v24H5z',
    stroke: 'M5 8h30v24H5z',
    accent: 'M16.5 14l10.5 6-10.5 6z',
  },
  picture: {
    fill: 'M5 28l8-9 6 6 5-5 11 11H5z',
    stroke: 'M5 8h30v24H5zM5 28l8-9 6 6 5-5 11 11',
    accent: 'M26 14.5a2.2 2.2 0 1 0 .01 0z',
  },
  book: {
    fill: 'M22 6v10l2.8-2.2L27.5 16V6z',
    stroke: 'M9 6h21a2.5 2.5 0 0 1 2.5 2.5v23a2.5 2.5 0 0 1-2.5 2.5H9a2.5 2.5 0 0 1-2.5-2.5v-23A2.5 2.5 0 0 1 9 6zM12 6v28M16 22h11M16 27h7',
    accent: 'M22 6v10l2.8-2.2L27.5 16V6',
  },
  font: {
    stroke: 'M5 29.5L13 10.5L21 29.5M8.2 23.2h9.6M4.5 33.5h31',
    accent: 'M24.5 20.5c1.8-1.8 6.4-1.8 7.5 1v8M32 23.5c-5.4-.5-8.2 1.8-7.2 4.6c.8 2.2 5 2.2 7.2-.4',
  },
  app: {
    fill: 'M20 5.5l13 7.2L20 20 7 12.7z',
    stroke: 'M20 5.5l13 7.2v14.6L20 34.5 7 27.3V12.7zM7 12.7L20 20l13-7.3M20 20v14.5',
    accent: 'M20 5.5l13 7.2L20 20 7 12.7z',
  },
  canvas: {
    fill: 'M5 8h12v9H5z M23 23h12v9H23z',
    stroke: 'M5 8h12v9H5z M23 23h12v9H23z',
    accent: 'M17 12.5c4.5 0 1.5 15 6 15',
  },
  html: {
    fill: 'M5 8h30v5.5H5z',
    stroke: 'M5 8h30v24H5zM5 13.5h30',
    accent: 'M15 19.5l-4 3.5 4 3.5M25 19.5l4 3.5-4 3.5M21.5 18l-3 10',
  },
  board: {
    fill: 'M5 8h8v22H5z M16 8h8v15H16z M27 8h8v25H27z',
    stroke: 'M5 8h8v22H5z M16 8h8v15H16z M27 8h8v25H27z',
    accent: 'M7 13h4M18 13h4M29 13h4',
  },
  wishlist: {
    fill: 'M6 15h28v18H6z',
    stroke: 'M6 15h28v18H6zM4.5 11h31v4h-31zM20 11v22',
    accent: 'M20 11c-2-4.2-7-4-7-1s4 1 7 1c3 0 7 2 7-1s-5-3.2-7 1',
  },
  character: {
    fill: 'M20 6l12 4.5v9.5c0 7.2-5 11.6-12 14.5-7-2.9-12-7.3-12-14.5v-9.5z',
    stroke: 'M20 6l12 4.5v9.5c0 7.2-5 11.6-12 14.5-7-2.9-12-7.3-12-14.5v-9.5z',
    accent: 'M20 13v13M14 19.5h12',
  },
  generic: {
    stroke: 'M8 12h14M8 20h24M8 28h18',
  },
};

const props = withDefaults(defineProps<{
  name?: string;
  kind?: string;
  mime?: string | null;
  templateType?: string | null;
  snippet?: string | null;
  entity?: UnifiedEntityRef | null;
  compact?: boolean;
}>(), {
  name: '',
  kind: 'file',
  mime: null,
  templateType: null,
  snippet: null,
  entity: null,
  compact: false,
});

const { t } = useI18n();

const descriptor = computed(() => {
  const fallback = t('addFile').toUpperCase();
  if (props.entity) {
    return resolveEntityPreview(props.entity, fallback);
  }
  return resolveEntityPreview(
    {
      title: props.name,
      kind: props.kind,
      mime: props.mime,
      templateType: props.templateType,
      snippet: props.snippet,
    },
    fallback,
  );
});

const displayLabel = computed(() => descriptor.value.badgeLabel);
const art = computed(() => ARTWORK[descriptor.value.visualKind] ?? ARTWORK.generic);

const snippetLines = computed(() => {
  const raw = descriptor.value.snippet;
  if (!raw) return [];
  return raw
    .split(/\r?\n/)
    .map((line) => line.replace(/^#+\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 3);
});
</script>

<style>
.format-preview {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  container-type: size;
  isolation: isolate;
  overflow: hidden;
  pointer-events: none;
  font-family: 'Noto Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  background:
    radial-gradient(120% 95% at 15% 10%, color-mix(in srgb, var(--tone) 12%, transparent), transparent 64%),
    color-mix(in srgb, var(--ui-surface-solid) 60%, transparent);
  transition: background-color 180ms ease;
}

:root[data-theme='light'] .format-preview {
  background:
    radial-gradient(120% 95% at 15% 10%, color-mix(in srgb, var(--tone) 10%, transparent), transparent 64%),
    color-mix(in srgb, var(--ui-surface-subtle) 84%, var(--ui-surface-solid));
}

.format-preview.is-compact {
  align-content: center;
  justify-items: center;
  gap: 5px;
}

.format-list-mark {
  display: none;
}

.dashboard-list-view .format-blueprint-grid,
.dashboard-list-view .format-blueprint-art,
.dashboard-list-view .format-chip-top,
.dashboard-list-view .format-chip-compact,
.dashboard-list-view .format-blueprint-snippet {
  display: none;
}

.dashboard-list-view .format-list-mark {
  display: block;
  width: 18px;
  height: 18px;
}

.dashboard-list-view .format-list-mark path {
  fill: none;
  stroke: color-mix(in srgb, var(--tone) 55%, var(--ui-text-secondary));
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.format-blueprint-grid {
  position: absolute;
  inset: 0;
  background-image: radial-gradient(
    circle,
    color-mix(in srgb, var(--ui-text-muted) 22%, transparent) 1px,
    transparent 1px
  );
  background-size: 14px 14px;
  background-position: 7px 7px;
  mask-image: radial-gradient(ellipse 88% 82% at 50% 50%, #000 45%, transparent 100%);
  -webkit-mask-image: radial-gradient(ellipse 88% 82% at 50% 50%, #000 45%, transparent 100%);
}

.format-blueprint-art {
  position: relative;
  z-index: 1;
  width: min(56cqh, 54cqw, 96px);
  height: min(56cqh, 54cqw, 96px);
  margin-top: 8cqh;
  overflow: visible;
  transition: transform 220ms cubic-bezier(0.23, 1, 0.32, 1);
}

.format-preview.is-compact .format-blueprint-art {
  width: min(46cqh, 46cqw, 64px);
  height: min(46cqh, 46cqw, 64px);
  margin-top: 0;
}

.format-preview.has-snippet .format-blueprint-art {
  width: min(42cqh, 42cqw, 68px);
  height: min(42cqh, 42cqw, 68px);
  margin-top: 0;
  margin-bottom: 20cqh;
}

.format-art-fill path {
  fill: color-mix(in srgb, var(--tone) 14%, transparent);
  stroke: none;
  transition: fill 180ms ease;
}

.format-art-stroke,
.format-art-accent {
  fill: none;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: stroke 180ms ease;
}

.format-art-stroke {
  stroke: color-mix(in srgb, var(--tone) 42%, var(--ui-text-secondary));
  stroke-width: 1.65;
}

.format-art-accent {
  stroke: color-mix(in srgb, var(--tone) 62%, var(--ui-text));
  stroke-width: 1.85;
}

:root[data-theme='light'] .format-art-stroke {
  stroke: color-mix(in srgb, var(--tone) 64%, var(--ui-text-secondary));
}

:root[data-theme='light'] .format-art-accent {
  stroke: var(--tone);
}

.format-chip-top {
  position: absolute;
  top: clamp(7px, 7cqh, 11px);
  left: clamp(7px, 6cqw, 11px);
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: calc(100% - 48px);
  padding: 3px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ui-surface-solid) 88%, transparent);
  border: 1px solid var(--ui-glass-border);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.14);
}

:root[data-theme='light'] .format-chip-top {
  background: color-mix(in srgb, var(--ui-surface-solid) 92%, transparent);
  box-shadow: 0 2px 8px rgba(23, 32, 25, 0.08);
}

.format-chip-dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--tone) 78%, var(--ui-text));
}

:root[data-theme='light'] .format-chip-dot {
  background: var(--tone);
}

.format-chip-label,
.format-chip-compact {
  font-size: clamp(9px, 8cqh, 11.5px);
  font-weight: 750;
  line-height: 1.1;
  letter-spacing: 0.04em;
  color: var(--ui-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.format-chip-compact {
  position: relative;
  z-index: 2;
  max-width: calc(100% - 16px);
  padding: 2px 7px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--ui-surface-solid) 88%, transparent);
  border: 1px solid var(--ui-glass-border);
}

:root[data-theme='light'] .format-chip-compact {
  background: color-mix(in srgb, var(--ui-surface-solid) 92%, transparent);
}

.format-blueprint-snippet {
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: 8px;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 5px 8px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--ui-surface-solid) 82%, transparent);
  border: 1px solid var(--ui-glass-border);
}

.format-snippet-line {
  display: block;
  font-size: clamp(7px, 7.2cqh, 10px);
  line-height: 1.25;
  color: var(--ui-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.format-snippet-line:first-child {
  font-weight: 650;
  color: var(--ui-text-secondary);
}

/* Subtle hover response gated to fine pointer + reduced motion preference */
@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {
  .q-tile:hover .format-blueprint-art {
    transform: scale(1.03);
  }
}

@container (max-width: 112px) {
  .format-chip-top {
    top: 5px;
    left: 5px;
    padding: 2px 6px;
    gap: 4px;
  }
  .format-blueprint-art {
    margin-top: 12cqh;
  }
  .format-preview.is-compact .format-blueprint-art {
    margin-top: 0;
  }
  .format-blueprint-snippet {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .format-preview,
  .format-blueprint-art {
    transition: none;
  }
}
</style>
