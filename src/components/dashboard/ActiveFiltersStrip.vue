<template>
  <div
    v-if="isStripVisible"
    class="active-filters-strip"
    role="region"
    :aria-label="stripAriaLabel"
    data-testid="active-filters-strip"
  >
    <div
      v-if="showScopeSwitcher"
      class="afs-scope-seg"
      role="group"
      :aria-label="scopeSectionLabel"
      data-testid="afs-scope-toggle"
    >
      <button
        type="button"
        class="afs-scope-btn"
        :class="{ active: scopeMode !== 'global' }"
        :aria-pressed="scopeMode !== 'global'"
        data-s2-inline-scope="current"
        @click="selectScope('current')"
      >
        <Folder :size="15" aria-hidden="true" />
        <span>{{ currentScopeButtonLabel }}</span>
      </button>
      <button
        type="button"
        class="afs-scope-btn"
        :class="{ active: scopeMode === 'global' }"
        :aria-pressed="scopeMode === 'global'"
        data-s2-inline-scope="global"
        @click="selectScope('global')"
      >
        <Globe2 :size="15" aria-hidden="true" />
        <span>{{ resolvedGlobalScopeLabel }}</span>
      </button>
    </div>

    <span
      v-if="showResultsCount"
      class="afs-results-count"
      data-testid="afs-results-count"
    >
      {{ resultsCountText }}
    </span>

    <div v-if="resolvedChips.length > 0" class="afs-chips" role="list">
      <span
        v-for="chip in resolvedChips"
        :key="`${chip.kind}:${chip.id}`"
        class="afs-chip"
        :class="`is-${chip.kind}`"
        role="listitem"
        :data-testid="`active-filter-chip-${chip.kind}-${chip.id}`"
        :data-filter-chip-kind="chip.kind"
        :data-filter-chip-id="chip.id"
      >
        <img
          v-if="chip.avatarUrl"
          class="afs-chip-ava"
          :src="chip.avatarUrl"
          alt=""
        />
        <span v-else class="afs-chip-icon" aria-hidden="true">
          <Folder v-if="chip.icon === 'folder'" :size="15" />
          <ImageIcon v-else-if="chip.icon === 'photo' || chip.icon === 'media'" :size="15" />
          <Video v-else-if="chip.icon === 'video'" :size="15" />
          <FileText v-else-if="chip.icon === 'doc' || chip.icon === 'pdf'" :size="15" />
          <PenTool v-else-if="chip.icon === 'canvas'" :size="15" />
          <Kanban v-else-if="chip.icon === 'board'" :size="15" />
          <Code2 v-else-if="chip.icon === 'html'" :size="15" />
          <TagIcon v-else-if="chip.kind === 'tag'" :size="15" />
          <Calendar v-else-if="chip.kind === 'date'" :size="15" />
          <Heart v-else-if="chip.kind === 'favorites'" :size="15" />
          <MapPin v-else-if="chip.kind === 'scope'" :size="15" />
          <FileIcon v-else :size="15" />
        </span>
        <span class="afs-chip-label">{{ chip.label }}</span>
        <button
          v-if="chip.removable !== false"
          type="button"
          class="afs-chip-remove"
          :aria-label="removeChipLabel(chip.label)"
          :title="removeChipLabel(chip.label)"
          :data-testid="`active-filter-remove-${chip.kind}-${chip.id}`"
          @click="onRemoveChip(chip)"
        >
          <X :size="15" aria-hidden="true" />
        </button>
      </span>
    </div>

    <button
      v-if="showResetButton"
      type="button"
      class="afs-reset-btn"
      data-testid="active-filters-reset"
      @click="emit('reset-all')"
    >
      <RotateCcw :size="15" aria-hidden="true" />
      <span>{{ resetAllLabel }}</span>
    </button>
  </div>
</template>

<script lang="ts">
export type ActiveFilterChipKind = 'scope' | 'type' | 'tag' | 'person' | 'date' | 'favorites' | 'custom';

export interface ActiveFilterChip {
  id: string;
  kind: ActiveFilterChipKind;
  label: string;
  removable?: boolean;
  icon?: string;
  avatarUrl?: string | null;
}

export function stripTagHash(raw: string): string {
  return raw.trim().replace(/^#+/, '').trim();
}

export function formatScopeDisplayLabel(raw: string | null | undefined): string {
  if (!raw) return '';
  let text = raw.trim();
  // Strip verbose prefixes like "Область: «Поездки»" or "Scope: “Trips”"
  text = text.replace(/^(?:Область|Scope)\s*:\s*/i, '').trim();
  text = text.replace(/^[«“"'`]+|[»”"'`]+$/g, '').trim();
  // Never surface legacy "Q Disk" / "Q disk" as a scoped folder label
  if (/^q\s*disk$/i.test(text)) return '';
  return text;
}
</script>

<script setup lang="ts">
import { computed } from 'vue';
import {
  Calendar,
  Code2,
  File as FileIcon,
  FileText,
  Folder,
  Globe2,
  Heart,
  Image as ImageIcon,
  Kanban,
  MapPin,
  PenTool,
  RotateCcw,
  Tag as TagIcon,
  Video,
  X,
} from '@lucide/vue';
import { LAYOUT, useMediaQuery } from '../../composables/layoutMedia';
import { useI18n } from '../../composables/useI18n';

const props = withDefaults(defineProps<{
  chips?: readonly ActiveFilterChip[];
  types?: readonly string[];
  typeLabels?: Readonly<Record<string, string>>;
  tags?: readonly string[];
  scopeLabel?: string | null;
  scopeMode?: 'current' | 'global';
  canScopeCurrent?: boolean;
  globalScopeLabel?: string;
  resultsCount?: number | null;
  searchActive?: boolean;
  dateLabel?: string | null;
  favorites?: boolean;
}>(), {
  chips: () => [],
  types: () => [],
  typeLabels: () => ({}),
  tags: () => [],
  scopeLabel: null,
  scopeMode: 'current',
  canScopeCurrent: undefined,
  globalScopeLabel: undefined,
  resultsCount: null,
  searchActive: false,
  dateLabel: null,
  favorites: false,
});

const emit = defineEmits<{
  'remove-type': [type: string];
  'remove-tag': [tag: string];
  'remove-scope': [];
  'update:scopeMode': [mode: 'current' | 'global'];
  'remove-date': [];
  'remove-favorites': [];
  'remove-chip': [chip: ActiveFilterChip];
  'reset-all': [];
}>();

const { locale, t } = useI18n();
const isMobileViewport = useMediaQuery(LAYOUT.dashboardDrawer);
const isRu = computed(() => locale.value === 'ru');

const stripAriaLabel = computed(() => (isRu.value ? 'Активные фильтры' : 'Active filters'));
const resetAllLabel = computed(() => t('searchResetAll'));
const favoritesLabel = computed(() => (isRu.value ? 'Избранное' : 'Favorites'));
const scopeSectionLabel = computed(() => t('searchScopeSection'));
const resolvedGlobalScopeLabel = computed(() => props.globalScopeLabel || t('searchAllQSpace'));

const cleanScopeLabel = computed(() => formatScopeDisplayLabel(props.scopeLabel));
const effectiveCanScopeCurrent = computed(() => (
  Boolean(cleanScopeLabel.value)
  && (props.canScopeCurrent !== undefined ? props.canScopeCurrent : true)
));

const currentScopeButtonLabel = computed(() => (
  isRu.value
    ? `В «${cleanScopeLabel.value}»`
    : `In "${cleanScopeLabel.value}"`
));

const hasResultsCount = computed(() => (
  props.resultsCount !== null && props.resultsCount !== undefined
));

// On mobile (<= 768px), scope switcher lives inside the Filters sheet and count label is omitted (#9)
const showScopeSwitcher = computed(() => effectiveCanScopeCurrent.value && !isMobileViewport.value);
const showResultsCount = computed(() => hasResultsCount.value && !isMobileViewport.value);

const resultsCountText = computed(() => (
  `${t('searchFoundCount')}: ${props.resultsCount ?? 0}`
));

function selectScope(mode: 'current' | 'global') {
  emit('update:scopeMode', mode);
  if (mode === 'global' && props.scopeMode !== 'global') {
    emit('remove-scope');
  }
}

function removeChipLabel(label: string): string {
  return isRu.value ? `Убрать фильтр «${label}»` : `Remove filter "${label}"`;
}

function defaultTypeLabel(typeId: string): string {
  const custom = props.typeLabels?.[typeId];
  if (custom) return custom;
  const ru = isRu.value;
  switch (typeId) {
    case 'photo':
    case 'image':
      return ru ? 'Фото' : 'Photos';
    case 'video':
      return ru ? 'Видео' : 'Videos';
    case 'media':
      return ru ? 'Медиа' : 'Media';
    case 'doc':
    case 'document':
    case 'text-document':
      return ru ? 'Документы' : 'Documents';
    case 'pdf':
      return 'PDF';
    case 'canvas':
      return ru ? 'Канвасы' : 'Canvases';
    case 'board':
    case 'interactive-template':
      return ru ? 'Доски' : 'Boards';
    case 'html':
    case 'html-document':
      return 'HTML';
    case 'folder':
      return ru ? 'Папки' : 'Folders';
    case 'file':
      return ru ? 'Файлы' : 'Files';
    default:
      return typeId;
  }
}

function iconForType(typeId: string): string {
  switch (typeId) {
    case 'photo':
    case 'image':
      return 'photo';
    case 'video':
      return 'video';
    case 'media':
      return 'media';
    case 'doc':
    case 'document':
    case 'text-document':
      return 'doc';
    case 'pdf':
      return 'pdf';
    case 'canvas':
      return 'canvas';
    case 'board':
    case 'interactive-template':
      return 'board';
    case 'html':
    case 'html-document':
      return 'html';
    case 'folder':
      return 'folder';
    default:
      return 'file';
  }
}

const resolvedChips = computed<ActiveFilterChip[]>(() => {
  const out: ActiveFilterChip[] = [];

  for (const rawType of props.types) {
    const typeId = rawType.trim();
    if (!typeId || typeId === 'all') continue;
    out.push({
      id: typeId,
      kind: 'type',
      label: defaultTypeLabel(typeId),
      icon: iconForType(typeId),
      removable: true,
    });
  }

  const seenTags = new Set<string>();
  for (const rawTag of props.tags) {
    const clean = stripTagHash(rawTag);
    if (!clean) continue;
    const key = clean.toLocaleLowerCase();
    if (seenTags.has(key)) continue;
    seenTags.add(key);
    out.push({
      id: clean,
      kind: 'tag',
      label: clean,
      removable: true,
    });
  }

  if (props.dateLabel && props.dateLabel.trim()) {
    out.push({
      id: 'date',
      kind: 'date',
      label: props.dateLabel.trim(),
      removable: true,
    });
  }

  if (props.favorites) {
    out.push({
      id: 'favorites',
      kind: 'favorites',
      label: favoritesLabel.value,
      removable: true,
    });
  }

  for (const chip of props.chips) {
    if (chip.kind === 'scope' && effectiveCanScopeCurrent.value) continue;
    const label = chip.kind === 'tag'
      ? stripTagHash(chip.label)
      : chip.kind === 'scope'
        ? formatScopeDisplayLabel(chip.label)
        : chip.label.trim();
    if (!label) continue;
    out.push({
      ...chip,
      label,
    });
  }

  return out;
});

const hasNonScopeFilters = computed(() => resolvedChips.value.length > 0);

const isStripVisible = computed(() => (
  hasNonScopeFilters.value
  || (showScopeSwitcher.value && (Boolean(props.searchActive) || props.scopeMode === 'global'))
  || (Boolean(props.searchActive) && showResultsCount.value)
));

const showResetButton = computed(() => (
  hasNonScopeFilters.value
  || (showScopeSwitcher.value && props.scopeMode === 'global')
));

function onRemoveChip(chip: ActiveFilterChip) {
  if (chip.kind === 'type') {
    emit('remove-type', chip.id);
  } else if (chip.kind === 'tag') {
    emit('remove-tag', chip.id);
  } else if (chip.kind === 'scope') {
    emit('remove-scope');
    emit('update:scopeMode', 'global');
  } else if (chip.kind === 'date') {
    emit('remove-date');
  } else if (chip.kind === 'favorites') {
    emit('remove-favorites');
  }
  emit('remove-chip', chip);
}
</script>

<style scoped>
.active-filters-strip {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 6px 14px;
  border-top: 1px solid var(--ui-glass-border);
  background: color-mix(in srgb, var(--ui-surface-solid) 64%, transparent);
  color: var(--ui-text);
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
}

.afs-scope-seg {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border-radius: 9px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-btn-bg);
  flex: none;
  gap: 2px;
}

.afs-scope-btn {
  height: 30px;
  padding: 0 11px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  max-width: 210px;
  transition: background 0.13s ease, color 0.13s ease, border-color 0.13s ease;
}

.afs-scope-btn > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.afs-scope-btn:hover {
  color: var(--ui-text);
}

.afs-scope-btn.active {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
  font-weight: 600;
}

.afs-scope-btn:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 1px;
}

.afs-results-count {
  font-size: 14px;
  color: var(--ui-text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex: none;
}

.afs-chips {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: 1 1 auto;
  min-width: 0;
  flex-wrap: wrap;
}

.afs-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  max-width: 240px;
  padding: 0 6px 0 11px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-accent-border);
  background: var(--ui-glass-accent-tint), var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  font-size: 14px;
  font-weight: 500;
  line-height: 1.2;
  white-space: nowrap;
  flex: 0 0 auto;
}

.afs-chip.is-scope {
  border-color: var(--ui-glass-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
}

.afs-chip-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  opacity: 0.85;
}

.afs-chip-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.afs-chip-remove {
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: inherit;
  display: inline-grid;
  place-items: center;
  flex: none;
  cursor: pointer;
  opacity: 0.84;
  transition: background 0.12s ease, opacity 0.12s ease;
}

.afs-chip-remove:hover {
  background: var(--ui-glass-btn-hover);
  opacity: 1;
}

.afs-chip-remove:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 1px;
  opacity: 1;
}

.afs-reset-btn {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--ui-glass-border);
  border-radius: 999px;
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  flex: none;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}

.afs-reset-btn:hover {
  background: var(--ui-glass-btn-hover);
  border-color: var(--ui-border-strong, var(--ui-glass-border));
  color: var(--ui-text);
}

.afs-reset-btn:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

@media (max-width: 768px), (pointer: coarse) {
  .active-filters-strip {
    min-height: 52px;
    padding: 6px 10px;
    gap: 8px;
    overflow-x: auto;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }

  .active-filters-strip::-webkit-scrollbar {
    display: none;
  }

  .afs-chips {
    flex-wrap: nowrap;
    flex: 0 0 auto;
    gap: 8px;
  }

  .afs-chip {
    min-height: 44px;
    height: 44px;
    padding: 0 2px 0 14px;
    border-radius: 999px;
    font-size: 15px;
    gap: 4px;
  }

  .afs-chip-remove {
    width: 44px;
    min-width: 44px;
    height: 44px;
    min-height: 44px;
    border-radius: 999px;
  }

  .afs-reset-btn {
    min-height: 44px;
    height: 44px;
    padding: 0 16px;
    border-radius: 999px;
    font-size: 15px;
  }
}

.afs-chip-ava {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  object-fit: cover;
  margin-left: -3px;
  flex: none;
  border: 1px solid var(--ui-glass-accent-border);
}

@media (prefers-reduced-motion: reduce) {
  .afs-scope-btn,
  .afs-chip-remove,
  .afs-reset-btn {
    transition: none;
  }
}
</style>
