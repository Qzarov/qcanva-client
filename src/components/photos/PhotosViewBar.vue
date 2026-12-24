<script setup lang="ts">
import { ArrowUpDown } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n, type MessageKey } from '../../composables/useI18n';
import type { DateSubKey, SortKey, SortSpec, SubKey } from '../../api/photos';
import PrioritySortBar from '../explorer/PrioritySortBar.vue';
import { usePhotosView, type CaptionKey } from './usePhotosView';

const props = withDefaults(defineProps<{
  hidden?: boolean;
  forceVisible?: boolean;
  insideAlbum?: boolean;
  iconOnly?: boolean;
}>(), {
  hidden: false,
  forceVisible: false,
  insideAlbum: false,
  iconOnly: false,
});

const emit = defineEmits<{
  (e: 'menu-open', open: boolean): void;
}>();

const { t, locale } = useI18n();
const {
  state,
  globalDesc,
  setSort,
  toggleSortKey,
  toggleGlobalDir,
  cycleSub,
  setSub,
  toggleCaption,
  reset,
} = usePhotosView();

const ALL_KEYS: SortKey[] = ['date', 'folder', 'album', 'size', 'owner'];
const KEY_LABEL: Record<SortKey, MessageKey> = {
  date: 'photosKeyDate',
  folder: 'photosKeyFolder',
  album: 'photosKeyAlbum',
  size: 'photosKeySize',
  owner: 'photosKeyOwner',
};
const SUB_LABEL: Record<SubKey, MessageKey> = {
  name: 'photosSubName',
  size: 'photosSubSize',
  created: 'photosSubCreated',
  added: 'photosSubAdded',
  taken: 'photosSubTaken',
  uploaded: 'photosSubUploaded',
  modified: 'photosSubModified',
};
const DATE_SUBS: { v: DateSubKey; label: MessageKey }[] = [
  { v: 'taken', label: 'photosDateSubTaken' },
  { v: 'uploaded', label: 'photosDateSubUploaded' },
  { v: 'modified', label: 'photosDateSubModified' },
];
const CAPTIONS: { v: CaptionKey; label: MessageKey }[] = [
  { v: 'folder', label: 'photosCaptionFolder' },
  { v: 'album', label: 'photosCaptionAlbums' },
  { v: 'size', label: 'photosCaptionSize' },
  { v: 'access', label: 'galleryCaptionAccess' },
];

const isSubKey = (k: string): k is 'folder' | 'album' => k === 'folder' || k === 'album';

const captionsHeading = computed(() =>
  locale.value === 'ru' ? 'Подписи на плитках' : 'Tile captions',
);

const albumDisabledTitle = computed(() =>
  locale.value === 'ru'
    ? 'Внутри Space сортировка по Spaces недоступна'
    : 'Sorting by album is unavailable inside an album',
);

const globalDirLabel = computed(() => {
  if (locale.value === 'ru') {
    return globalDesc.value ? '↓ По убыванию' : '↑ По возрастанию';
  }
  return globalDesc.value ? '↓ Descending' : '↑ Ascending';
});

const effectiveSort = computed(() =>
  props.insideAlbum
    ? state.value.sort.filter((s) => s.key !== 'album')
    : state.value.sort,
);

const sortKeys = computed(() => effectiveSort.value.map((s) => s.key as string));

const barKeys = computed(() =>
  ALL_KEYS.map((key) => {
    const blocked = props.insideAlbum && key === 'album';
    return {
      key,
      label: t(KEY_LABEL[key]),
      disabled: blocked,
      disabledTitle: blocked ? albumDisabledTitle.value : undefined,
    };
  }),
);

const barBadges = computed(() =>
  CAPTIONS.map((c) => {
    const blocked = props.insideAlbum && c.v === 'album';
    return {
      key: c.v as string,
      label: t(c.label),
      disabled: blocked,
      disabledTitle: blocked ? albumDisabledTitle.value : undefined,
    };
  }),
);

const activeBadges = computed(() =>
  state.value.captions.filter((c) => !(props.insideAlbum && c === 'album')) as string[],
);

/** Pill text: active keys in priority order, non-default sub in brackets. */
const pillValue = computed(() => {
  const parts = effectiveSort.value.map((s) => {
    const name = t(KEY_LABEL[s.key]).toLocaleLowerCase();
    const defaultSub = s.key === 'date' ? 'taken' : 'name';
    return s.sub && s.sub !== defaultSub ? `${name} (${t(SUB_LABEL[s.sub])})` : name;
  });
  return parts.length ? parts.join(`, ${t('photosSortThen')} `) : t('photosSortDefault');
});

function buildSortSpecs(keys: SortKey[]): SortSpec[] {
  const desc = globalDesc.value;
  return keys.map((key) => {
    if (key === 'date') return { key: 'date', desc, sub: state.value.subs.date };
    if (isSubKey(key)) return { key, desc, sub: state.value.subs[key] };
    return { key, desc };
  });
}

/** The bar reports the whole next key list; map it to a toggle or a reorder. */
function onUpdateSort(next: string[]): void {
  const cur = sortKeys.value;
  if (next.length !== cur.length) {
    const changed = next.length > cur.length
      ? next.find((k) => !cur.includes(k))
      : cur.find((k) => !next.includes(k));
    if (changed) toggleSortKey(changed as SortKey);
    return;
  }
  setSort(buildSortSpecs(next as SortKey[]));
}

function onCycleSub(k: 'folder' | 'album'): void {
  if (props.insideAlbum && k === 'album') return;
  cycleSub(k);
}

function onSelectDateSub(sub: DateSubKey): void {
  if (!state.value.sort.some((s) => s.key === 'date')) {
    toggleSortKey('date');
  }
  setSub('date', sub);
}

function onToggleCaption(c: string): void {
  if (props.insideAlbum && c === 'album') return;
  toggleCaption(c as CaptionKey);
}
</script>

<template>
  <PrioritySortBar
    :keys="barKeys"
    :sort="sortKeys"
    :badges="barBadges"
    :active-badges="activeBadges"
    :pill-prefix="t('photosSortPill')"
    :pill-value="pillValue"
    :default-label="t('photosSortDefault')"
    :badges-heading="captionsHeading"
    badge-testid-prefix="caption-"
    :menu-label="t('photosSortMenuLabel')"
    :group-label="t('photosViewBarLabel')"
    :hidden="hidden"
    :force-visible="forceVisible"
    :icon-only="iconOnly"
    @update:sort="onUpdateSort"
    @toggle-badge="onToggleCaption"
    @reset="reset()"
    @menu-open="emit('menu-open', $event)"
  >
    <template #head-extra>
      <button
        type="button"
        class="pvb-dir-toggle"
        data-testid="sort-dir-toggle"
        :aria-label="`${t('photosSortOrder')}: ${globalDirLabel}`"
        :title="globalDirLabel"
        @click="toggleGlobalDir()"
      >
        <ArrowUpDown :size="14" aria-hidden="true" />
        <span>{{ globalDirLabel }}</span>
      </button>
    </template>
    <template #row-extra="{ key, on }">
      <div
        v-if="key === 'date' && (on || effectiveSort.length === 0)"
        class="pvb-date-subs"
        role="group"
        :aria-label="t('photosSubTitle')"
        @click.stop
      >
        <button
          v-for="ds in DATE_SUBS"
          :key="ds.v"
          type="button"
          class="pvb-date-sub"
          :class="{ active: state.subs.date === ds.v }"
          :aria-pressed="state.subs.date === ds.v"
          :data-testid="`sort-sub-date-${ds.v}`"
          @click="onSelectDateSub(ds.v)"
        >
          {{ t(ds.label) }}
        </button>
      </div>
      <button
        v-else-if="isSubKey(key)"
        type="button"
        class="pvb-subbtn"
        :data-testid="`sort-sub-${key}`"
        :disabled="insideAlbum && key === 'album'"
        :aria-disabled="insideAlbum && key === 'album' ? 'true' : undefined"
        :title="insideAlbum && key === 'album' ? albumDisabledTitle : t('photosSubTitle')"
        @click="onCycleSub(key as 'folder' | 'album')"
      >
        {{ t(SUB_LABEL[state.subs[key as 'folder' | 'album']]) }}
      </button>
    </template>
  </PrioritySortBar>
</template>

<!--
  Photos-specific popover pieces rendered through PrioritySortBar's slots.
  Unscoped on purpose: slot content is scoped to this component, and the
  viewport-containment rules below are asserted against this file.
-->
<style>
.pvb.is-hidden {
  transform: translateY(calc(-1 * (var(--dp-top-h, 50px) + 18px)));
}
.pvb-pop {
  max-width: calc(100vw - 16px);
}
.pvb-st {
  display: flex;
  flex-direction: column;
}
.pvb-dir-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 7px;
  background: var(--ui-glass-btn-bg);
  color: var(--ui-glass-accent-text);
  font: inherit;
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  border: 0;
  cursor: pointer;
  transition: background 0.12s ease, transform 120ms cubic-bezier(0.23, 1, 0.32, 1);
}
.pvb-dir-toggle:hover {
  background: var(--ui-glass-btn-hover);
}
.pvb-dir-toggle:active {
  transform: scale(0.97);
}
.pvb-subbtn {
  padding: 3px 8px;
  border-radius: 6px;
  border: 0;
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 11.5px;
  white-space: nowrap;
  cursor: pointer;
  flex: none;
}
.pvb-subbtn:hover:not(:disabled) {
  background: var(--ui-glass-btn-hover);
}
.pvb-subbtn:disabled {
  cursor: not-allowed;
}
.pvb-date-subs {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 7px;
  background: var(--ui-glass-btn-bg);
  flex: none;
}
.pvb-date-sub {
  padding: 2px 7px;
  border: 0;
  border-radius: 5px;
  background: none;
  font: inherit;
  font-size: 11.5px;
  line-height: 1.3;
  color: var(--ui-text-secondary);
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}
.pvb-date-sub:hover:not(.active) {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}
.pvb-date-sub.active {
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  font-weight: 600;
}
@media (prefers-reduced-motion: reduce) {
  .pvb-date-sub,
  .pvb-dir-toggle {
    transition: none;
  }
}
@media (max-width: 480px) {
  .pvb-pop:not(.is-sheet) {
    position: fixed;
    left: 8px;
    right: 8px;
    top: var(--pvb-pop-top, auto);
    max-width: none;
  }
  .pvb-st {
    min-width: 0;
    width: 100%;
  }
}
</style>
