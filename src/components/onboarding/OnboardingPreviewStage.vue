<template>
  <div class="ob-preview" :class="{ 'is-mobile-preview': isMobile }">
    <!-- ===== MOBILE PREVIEW (<= 768px / 390px): real mobile Q Space shell, zero desktop sidebar ===== -->
    <template v-if="isMobile">
      <div class="ob-mini-phone" data-onboarding-mobile-preview>
        <!-- Mobile headroom bar with Q Space .m-capsule [Menu | Search] -->
        <div class="ob-mp-top">
          <div class="ob-mp-capsule" aria-hidden="true">
            <Menu :size="12" />
            <Search :size="12" />
          </div>
          <span class="ob-mp-title">{{ isMediaPreview ? t('obPreviewMedia') : t('recents') }}</span>
          <span class="ob-mp-mode-chip">
            <Table2 v-if="viewMode === 'table'" :size="11" />
            <LayoutGrid v-else :size="11" />
            <span>{{ viewMode === 'table' ? t('obTable') : `${mobileTileCols}×` }}</span>
          </span>
        </div>

        <!-- Morphing mobile content (list OR 2-col large cards OR 3-col compact grid) -->
        <div class="ob-mp-body">
          <TransitionGroup
            tag="div"
            name="ob-morph"
            class="ob-mp-items"
            :class="[
              viewMode === 'table' ? 'is-list' : 'is-grid',
              viewMode === 'grid' ? `cols-${mobileTileCols}` : '',
            ]"
          >
            <div
              v-for="item in visibleMobileItems"
              :key="item.id"
              class="ob-mp-item"
              :class="[item.art ? 'is-photo' : 'is-doc', item.art || '']"
            >
              <template v-if="viewMode === 'table'">
                <span class="ob-mp-row-ic" :style="{ color: `var(${item.colorVar})` }">
                  <component :is="item.icon" :size="12" aria-hidden="true" />
                </span>
                <span class="ob-mp-row-name">{{ item.name }}</span>
                <span class="ob-mp-row-meta">{{ item.meta }}</span>
              </template>
              <template v-else>
                <div v-if="!item.art" class="ob-mp-card-ic" :style="{ color: `var(${item.colorVar})` }">
                  <component :is="item.icon" :size="mobileTileCols >= 3 ? 14 : 18" aria-hidden="true" />
                </div>
                <span class="ob-mp-card-cap">{{ item.shortName }}</span>
              </template>
            </div>
          </TransitionGroup>
        </div>

        <!-- Real 3-tab mobile bottom bar (Главная | Файлы | Медиа — section tabs only) -->
        <div class="ob-mp-tabbar" aria-hidden="true">
          <span class="ob-mp-tab active"><House :size="11" /><span>{{ t('home') }}</span></span>
          <span class="ob-mp-tab"><FolderTree :size="11" /><span>{{ t('obPreviewFiles') }}</span></span>
          <span class="ob-mp-tab"><Images :size="11" /><span>{{ t('obPreviewMedia') }}</span></span>
        </div>
      </div>

      <div class="ob-summary-strip">
        <span class="ob-summary-text">{{ summaryLine }}</span>
        <span class="ob-live-badge"><span class="ob-live-dot" aria-hidden="true" />{{ t('obLive') }}</span>
      </div>
    </template>

    <!-- ===== DESKTOP PREVIEW (> 768px): live Q Space desktop frame with FLIP morphing ===== -->
    <template v-else>
      <div class="ob-mini-desk" data-onboarding-desktop-preview>
        <div
          class="ob-md-sidebar"
          :class="{ 'is-collapsed': sidebarCollapsed, 'is-wide': sidebarWidth > 270 }"
        >
          <div class="ob-md-sb-head">
            <QSpaceMark class="ob-md-mark" />
            <span class="ob-md-eye" :class="{ active: showFilesInTree }" aria-hidden="true">
              <Eye v-if="showFilesInTree" :size="11" />
              <EyeOff v-else :size="11" />
            </span>
          </div>

          <div class="ob-md-tree">
            <div class="ob-md-row" :class="{ active: !isMediaPreview }">
              <House :size="11" aria-hidden="true" />
              <span>{{ t('home') }}</span>
            </div>
            <div class="ob-md-row">
              <Folder :size="11" aria-hidden="true" />
              <span>{{ t('qStorage') }}</span>
            </div>
            <div class="ob-md-row ob-md-sub">
              <Folder :size="10" aria-hidden="true" />
              <span>{{ t('obSampleFolder') }}</span>
            </div>
            <div class="ob-md-tree-files" :class="{ 'is-open': showFilesInTree }">
              <div class="ob-md-tree-file">
                <span class="ob-md-dot" style="background: var(--resource-icon-canvas)" />
                <span>{{ t('obSampleCanvas') }}</span>
              </div>
              <div class="ob-md-tree-file">
                <span class="ob-md-dot" style="background: var(--resource-icon-text)" />
                <span>{{ t('obSampleDoc') }}</span>
              </div>
            </div>
            <div class="ob-md-row">
              <Layers :size="11" aria-hidden="true" />
              <span>Spaces</span>
            </div>
          </div>

          <div class="ob-md-mode-switch" role="tablist" :aria-label="t('obPreviewSwitchLabel')">
            <button
              type="button"
              role="tab"
              class="ob-md-mode-btn"
              :class="{ active: !isMediaPreview }"
              :aria-selected="!isMediaPreview"
              data-ob-preview-lens="files"
              @click="manualLens = 'files'"
            >{{ t('obPreviewFiles') }}</button>
            <button
              type="button"
              role="tab"
              class="ob-md-mode-btn"
              :class="{ active: isMediaPreview }"
              :aria-selected="isMediaPreview"
              data-ob-preview-lens="media"
              @click="manualLens = 'media'"
            >{{ t('obPreviewMedia') }}</button>
          </div>
        </div>

        <div class="ob-md-main">
          <div class="ob-md-topbar">
            <span v-if="sidebarCollapsed" class="ob-md-expand" aria-hidden="true">
              <PanelLeft :size="11" />
            </span>
            <span class="ob-md-search">{{ t('obSearchPlaceholder') }}</span>
            <span class="ob-md-chip neutral">{{ spacesLayout === 'tree' ? t('feedLayoutTree') : t('feedLayoutFeed') }}</span>
            <span class="ob-md-chip">{{ isMediaPreview ? t('obPreviewMedia') : (viewMode === 'table' ? t('obTable') : t('obTiles')) }}</span>
          </div>

          <div class="ob-md-section-head">
            <span>{{ isMediaPreview ? (photoPeriod === 'day' ? t('obSampleDay') : t('obSampleMonth')) : t('recents') }}</span>
            <span class="ob-md-section-sub">
              {{ isMediaPreview ? (galleryAspectMode === 'ratio' ? 'Ratio' : '1:1') : (viewMode === 'table' ? t('obTable') : `${desktopTileCols ?? 4}×`) }}
            </span>
          </div>

          <!-- Media photo wall -->
          <TransitionGroup
            v-if="isMediaPreview"
            tag="div"
            name="ob-morph"
            class="ob-md-media"
            :class="{ 'is-square': galleryAspectMode === 'square' }"
            :style="{ '--ob-photo-h': `${photoTileH >= 180 ? 74 : 56}px` }"
          >
            <div
              v-for="frame in MEDIA_FRAMES"
              :key="frame.id"
              class="ob-md-photo"
              :class="frame.art"
              :style="galleryAspectMode === 'ratio' ? { flexBasis: `${Math.round(58 * frame.ratio)}px` } : undefined"
            />
          </TransitionGroup>

          <!-- Explorer items (smooth FLIP morph between Tiles and Table!) -->
          <TransitionGroup
            v-else
            tag="div"
            name="ob-morph"
            class="ob-md-items"
            :class="[
              viewMode === 'table' ? 'is-table' : 'is-grid',
              viewMode === 'grid' ? `cols-${previewDesktopCols}` : '',
            ]"
          >
            <div
              v-for="item in visibleDesktopItems"
              :key="item.id"
              class="ob-md-item"
              :class="[item.art ? 'is-photo' : 'is-doc', viewMode === 'grid' && item.art ? item.art : '']"
            >
              <template v-if="viewMode === 'table'">
                <span class="ob-md-t-name">
                  <span class="ob-md-t-ic" :style="{ color: `var(${item.colorVar})` }">
                    <component :is="item.icon" :size="11" aria-hidden="true" />
                  </span>
                  <span>{{ item.name }}</span>
                </span>
                <span class="ob-md-t-muted">{{ item.folder }}</span>
                <span class="ob-md-t-muted ob-md-t-size">{{ item.meta }}</span>
              </template>
              <template v-else>
                <div v-if="!item.art" class="ob-md-card-ic" :style="{ color: `var(${item.colorVar})` }">
                  <component :is="item.icon" :size="20" aria-hidden="true" />
                </div>
                <span class="ob-md-card-cap">{{ item.shortName }}</span>
              </template>
            </div>
          </TransitionGroup>
        </div>
      </div>

      <div class="ob-summary-strip">
        <span class="ob-summary-text">{{ summaryLine }}</span>
        <span class="ob-live-badge"><span class="ob-live-dot" aria-hidden="true" />{{ t('obLive') }}</span>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch, type Component } from 'vue';
import {
  Eye,
  EyeOff,
  FileText,
  Folder,
  FolderTree,
  House,
  Images,
  Layers,
  LayoutGrid,
  Menu,
  Network,
  PanelLeft,
  Search,
  Table2,
} from '@lucide/vue';
import QSpaceMark from '../QSpaceMark.vue';
import { usePhotosView } from '../photos/usePhotosView';
import { useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { useI18n, type MessageKey } from '../../composables/useI18n';
import { useTheme } from '../../composables/useTheme';
import type { GraphiteAccent, ThemePalette } from '../../theme/palettes';
import { findOnboardingPreset, type OnboardingPresetId } from '../../onboarding/presets';

const props = defineProps<{
  isMobile: boolean;
  presetId: OnboardingPresetId;
  step: 1 | 2;
}>();

const { t } = useI18n();
const layout = useExplorerLayoutPrefs();
const photos = usePhotosView();
const { palette, accent } = useTheme();

const manualLens = ref<'files' | 'media' | null>(null);
watch(() => props.presetId, () => {
  manualLens.value = null;
});

const presetLens = computed<'files' | 'media'>(() => findOnboardingPreset(props.presetId)?.previewLens ?? 'files');
const isMediaPreview = computed(() => (manualLens.value ?? presetLens.value) === 'media');

const viewMode = layout.viewMode;
const spacesLayout = layout.spacesLayout;
const showFilesInTree = layout.showFilesInTree;
const sidebarCollapsed = layout.sidebarCollapsed;
const sidebarWidth = layout.sidebarWidth;
const desktopTileCols = layout.desktopTileCols;
const mobileTileCols = layout.mobileTileCols;
const galleryAspectMode = layout.galleryAspectMode;
const photoTileH = layout.photoTileH;
const photoPeriod = computed(() => photos.state.value.period);

const previewDesktopCols = computed(() => {
  const cols = desktopTileCols.value ?? 4;
  if (cols >= 5) return 4;
  if (cols <= 3) return 2;
  return 3;
});

interface SamplePreviewItem {
  id: string;
  name: string;
  shortName: string;
  folder: string;
  meta: string;
  icon: Component;
  colorVar: string;
  art?: string;
}

const SAMPLE_ITEMS = computed<SamplePreviewItem[]>(() => {
  const kb = t('obUnitKb');
  const mb = t('obUnitMb');
  return [
    { id: 'c1', name: t('obSampleCanvas'), shortName: t('obSampleCanvasShort'), folder: t('obSampleFolder'), meta: `48 ${kb}`, icon: Network, colorVar: '--resource-icon-canvas' },
    { id: 'd1', name: t('obSampleDoc'), shortName: t('obSampleDocShort'), folder: t('obSampleDocsFolder'), meta: `18 ${kb}`, icon: FileText, colorVar: '--resource-icon-text' },
    { id: 'p1', name: t('obSamplePhoto1'), shortName: t('obSamplePhoto1Short'), folder: t('obSamplePhotosFolder'), meta: `4.2 ${mb}`, icon: Images, colorVar: '--resource-icon-board', art: 'ob-art-lake' },
    { id: 'p2', name: t('obSamplePhoto2'), shortName: t('obSamplePhoto2Short'), folder: t('obSamplePhotosFolder'), meta: `3.8 ${mb}`, icon: Images, colorVar: '--resource-icon-template', art: 'ob-art-pine' },
    { id: 'd2', name: t('obSampleNotes'), shortName: t('obSampleNotesShort'), folder: t('obSampleFolder'), meta: `12 ${kb}`, icon: FileText, colorVar: '--resource-icon-text' },
    { id: 'p3', name: t('obSamplePhoto3'), shortName: t('obSamplePhoto3Short'), folder: 'Spaces', meta: `5.1 ${mb}`, icon: Images, colorVar: '--resource-icon-sheet', art: 'ob-art-dusk' },
  ];
});

const visibleDesktopItems = computed(() => {
  if (viewMode.value === 'table') return SAMPLE_ITEMS.value.slice(0, 5);
  return SAMPLE_ITEMS.value.slice(0, previewDesktopCols.value === 2 ? 4 : 6);
});

const visibleMobileItems = computed(() => {
  if (viewMode.value === 'table') return SAMPLE_ITEMS.value.slice(0, 3);
  return SAMPLE_ITEMS.value.slice(0, mobileTileCols.value >= 3 ? 3 : 2);
});

const MEDIA_FRAMES = [
  { id: 'm1', art: 'ob-art-lake', ratio: 1.55 },
  { id: 'm2', art: 'ob-art-pine', ratio: 0.78 },
  { id: 'm3', art: 'ob-art-dusk', ratio: 1.32 },
  { id: 'm4', art: 'ob-art-sand', ratio: 1.0 },
  { id: 'm5', art: 'ob-art-snow', ratio: 1.48 },
  { id: 'm6', art: 'ob-art-cafe', ratio: 0.85 },
];

const PALETTE_KEYS: Record<ThemePalette, MessageKey> = {
  emerald: 'paletteEmerald',
  twilight: 'paletteTwilight',
  graphite: 'paletteGraphite',
  hearth: 'paletteHearth',
};

const ACCENT_KEYS: Record<GraphiteAccent, MessageKey> = {
  sapphire: 'accentSapphire',
  emerald: 'accentEmerald',
  lavender: 'accentLavender',
  amber: 'accentAmber',
  coral: 'accentCoral',
  teal: 'accentTeal',
};

const summaryLine = computed(() => {
  const paletteText = palette.value === 'graphite'
    ? `${t(PALETTE_KEYS[palette.value])} · ${t(ACCENT_KEYS[accent.value])}`
    : t(PALETTE_KEYS[palette.value]);

  if (props.isMobile) {
    const viewText = viewMode.value === 'table'
      ? t('obMobileListTitle')
      : `${t('obTiles')} ${mobileTileCols.value}×`;
    const parts = [viewText, spacesLayout.value === 'tree' ? t('feedLayoutTree') : t('feedLayoutFeed')];
    if (props.step === 2) parts.push(paletteText);
    return parts.join(' · ');
  }

  const leftText = isMediaPreview.value
    ? `${t('obPreviewMedia')} (${galleryAspectMode.value === 'ratio' ? 'ratio' : '1:1'})`
    : (viewMode.value === 'table' ? t('obTable') : t('obTiles'));
  const treeText = sidebarCollapsed.value
    ? t('obSummaryCollapsed')
    : (showFilesInTree.value ? t('obSummaryTreeFiles') : t('obSummaryTreeFolders'));
  const parts = [leftText, treeText];
  if (props.step === 2) parts.push(paletteText);
  return parts.join(' · ');
});
</script>

<style scoped>
.ob-preview {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  height: 100%;
}

/* ===== Shared FLIP & Morph Transitions ===== */
.ob-morph-move {
  transition: transform 240ms cubic-bezier(0.23, 1, 0.32, 1);
}
.ob-morph-enter-active {
  transition: opacity 200ms cubic-bezier(0.23, 1, 0.32, 1), transform 220ms cubic-bezier(0.23, 1, 0.32, 1);
}
.ob-morph-leave-active {
  position: absolute;
  opacity: 0;
  pointer-events: none;
  transition: opacity 140ms ease;
}
.ob-morph-enter-from {
  opacity: 0;
  transform: scale(0.95);
}

/* ===== Desktop Miniature Window ===== */
.ob-mini-desk {
  position: relative;
  flex: 1 1 auto;
  min-height: 290px;
  border-radius: 16px;
  border: 1px solid var(--ui-glass-border);
  background-color: var(--ui-page);
  background-image: var(--ui-glass-ambient);
  box-shadow: var(--ui-glass-surface-shadow);
  overflow: hidden;
  display: flex;
  transition: background-color 220ms ease, border-color 220ms ease;
}

.ob-md-sidebar {
  width: 122px;
  flex: none;
  background: var(--ui-glass-tint), var(--ui-glass-bg);
  border-right: 1px solid var(--ui-glass-border);
  padding: 10px 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  overflow: hidden;
  transition: width 240ms cubic-bezier(0.23, 1, 0.32, 1), padding 240ms cubic-bezier(0.23, 1, 0.32, 1), opacity 180ms ease;
}
.ob-md-sidebar.is-wide { width: 136px; }
.ob-md-sidebar.is-collapsed {
  width: 0;
  padding-inline: 0;
  border-right-color: transparent;
  opacity: 0;
}

.ob-md-sb-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 3px 6px;
}
.ob-md-mark {
  width: 16px;
  height: 16px;
}
.ob-md-eye {
  display: inline-flex;
  color: var(--ui-text-muted);
  transition: color 160ms ease;
}
.ob-md-eye.active { color: var(--ui-glass-accent-text); }

.ob-md-tree {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ob-md-row {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 4px 6px;
  border-radius: 7px;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--ui-text-secondary);
  white-space: nowrap;
  overflow: hidden;
}
.ob-md-row span {
  overflow: hidden;
  text-overflow: ellipsis;
}
.ob-md-row.active {
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  font-weight: 700;
}
.ob-md-sub {
  padding-left: 16px;
  font-size: 9.8px;
  color: var(--ui-text-muted);
}

.ob-md-tree-files {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 0;
  opacity: 0;
  overflow: hidden;
  transition: max-height 220ms cubic-bezier(0.23, 1, 0.32, 1), opacity 180ms ease;
}
.ob-md-tree-files.is-open {
  max-height: 64px;
  opacity: 1;
}
.ob-md-tree-file {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 2px 6px 2px 22px;
  font-size: 9.5px;
  color: var(--ui-text-muted);
  white-space: nowrap;
  overflow: hidden;
}
.ob-md-tree-file span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
}
.ob-md-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex: none;
}

.ob-md-mode-switch {
  margin-top: auto;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  padding: 2px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-surface-subtle);
}
.ob-md-mode-btn {
  padding: 4px 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ui-text-muted);
  font: inherit;
  font-size: 9.2px;
  font-weight: 700;
  cursor: pointer;
  transition: background 150ms ease, color 150ms ease;
}
.ob-md-mode-btn.active {
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
}

.ob-md-main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding: 10px 12px;
  gap: 9px;
  overflow: hidden;
}
.ob-md-topbar {
  display: flex;
  align-items: center;
  gap: 6px;
}
.ob-md-expand {
  width: 22px;
  height: 22px;
  border-radius: 7px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-btn-bg);
  display: inline-grid;
  place-items: center;
  color: var(--ui-text-secondary);
  flex: none;
}
.ob-md-search {
  flex: 1;
  min-width: 0;
  height: 22px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-bg);
  padding: 0 9px;
  display: flex;
  align-items: center;
  font-size: 9.5px;
  color: var(--ui-text-muted);
  white-space: nowrap;
  overflow: hidden;
}
.ob-md-chip {
  height: 22px;
  padding: 0 7px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-accent-border);
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  font-size: 9px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
}
.ob-md-chip.neutral {
  border-color: var(--ui-glass-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text-secondary);
}

.ob-md-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  font-weight: 700;
  color: var(--ui-text);
}
.ob-md-section-sub {
  font-size: 9.5px;
  font-weight: 500;
  color: var(--ui-text-muted);
}

.ob-md-items {
  position: relative;
  display: grid;
  gap: 8px;
}
.ob-md-items.is-grid.cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.ob-md-items.is-grid.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.ob-md-items.is-grid.cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.ob-md-items.is-table {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ob-md-items.is-grid .ob-md-item {
  position: relative;
  aspect-ratio: 1 / 1;
  border-radius: 10px;
  border: 1px solid var(--ui-glass-border);
  background-color: var(--ui-glass-card-bg);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
}
.ob-md-card-ic {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding-bottom: 18px;
}
.ob-md-card-cap {
  position: relative;
  z-index: 2;
  padding: 4px 6px;
  font-size: 9.2px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  background: var(--ui-glass-bg);
  border-top: 1px solid var(--ui-border);
  color: var(--ui-text);
}
.ob-md-items.is-grid .ob-md-item.is-photo .ob-md-card-cap {
  background: linear-gradient(to top, rgba(0, 0, 0, 0.62), transparent);
  border-top: 0;
  color: #f8fff8;
}

.ob-md-items.is-table .ob-md-item {
  display: grid;
  grid-template-columns: minmax(0, 1.85fr) minmax(0, 0.95fr) minmax(0, 0.65fr);
  gap: 8px;
  align-items: center;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-card-bg);
  font-size: 10px;
  color: var(--ui-text);
}
.ob-md-t-name {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  min-width: 0;
  overflow: hidden;
}
.ob-md-t-name > span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ob-md-t-ic { display: inline-flex; flex: none; }
.ob-md-t-muted {
  font-size: 9.5px;
  color: var(--ui-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ob-md-t-size {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.ob-md-media {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.ob-md-media.is-square {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.ob-md-photo {
  height: var(--ob-photo-h, 64px);
  flex: 1 1 auto;
  border-radius: 8px;
  border: 1px solid var(--ui-border);
}
.ob-md-media.is-square .ob-md-photo {
  height: auto;
  aspect-ratio: 1 / 1;
}

/* ===== Mobile Miniature Frame (phone chrome with .m-capsule + bottom tabbar) ===== */
.ob-mini-phone {
  position: relative;
  border-radius: 16px;
  border: 1px solid var(--ui-glass-border);
  background-color: var(--ui-page);
  background-image: var(--ui-glass-ambient);
  box-shadow: var(--ui-glass-card-shadow);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  padding: 8px 10px 7px;
  gap: 7px;
  pointer-events: none;
  transition: background-color 220ms ease, border-color 220ms ease;
}
.ob-mp-top {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ob-mp-capsule {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-tint), var(--ui-glass-bg);
  color: var(--ui-text-secondary);
}
.ob-mp-title {
  flex: 1;
  font-size: 11px;
  font-weight: 700;
  color: var(--ui-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ob-mp-mode-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-accent-border);
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  font-size: 9.5px;
  font-weight: 700;
}

.ob-mp-body {
  min-height: 74px;
  display: flex;
  align-items: stretch;
}
.ob-mp-items {
  position: relative;
  width: 100%;
  display: grid;
  gap: 6px;
}
.ob-mp-items.is-grid.cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.ob-mp-items.is-grid.cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.ob-mp-items.is-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ob-mp-items.is-grid .ob-mp-item {
  position: relative;
  height: 72px;
  border-radius: 10px;
  border: 1px solid var(--ui-glass-border);
  background-color: var(--ui-glass-card-bg);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
}
.ob-mp-card-ic {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding-bottom: 16px;
}
.ob-mp-card-cap {
  position: relative;
  z-index: 2;
  padding: 3px 6px;
  font-size: 9px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  background: var(--ui-glass-bg);
  border-top: 1px solid var(--ui-border);
  color: var(--ui-text);
}
.ob-mp-items.is-grid .ob-mp-item.is-photo .ob-mp-card-cap {
  background: linear-gradient(to top, rgba(0, 0, 0, 0.62), transparent);
  border-top: 0;
  color: #f8fff8;
}

.ob-mp-items.is-list .ob-mp-item {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 22px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-card-bg);
  font-size: 9.8px;
  color: var(--ui-text);
}
.ob-mp-row-ic { display: inline-flex; flex: none; }
.ob-mp-row-name {
  flex: 1;
  min-width: 0;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ob-mp-row-meta {
  font-size: 9px;
  color: var(--ui-text-muted);
  font-variant-numeric: tabular-nums;
}

.ob-mp-tabbar {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  padding: 2px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-tint), var(--ui-glass-bg);
}
.ob-mp-tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 20px;
  border-radius: 999px;
  font-size: 8.8px;
  font-weight: 600;
  color: var(--ui-text-muted);
}
.ob-mp-tab.active {
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
}

/* ===== Summary Strip ===== */
.ob-summary-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 11px;
  border-radius: 12px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-card-bg);
  font-size: 11.5px;
  color: var(--ui-text-secondary);
}
.ob-summary-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ob-live-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 600;
  color: var(--ui-glass-accent-text);
  flex: none;
}
.ob-live-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ui-brand);
}

/* ===== Calm studio photographic gradients ===== */
.ob-art-lake { background: linear-gradient(155deg, #274863 0%, #4b7998 46%, #d9c7ad 100%); }
.ob-art-pine { background: linear-gradient(160deg, #1d362d 0%, #3d6b57 52%, #9eb9a8 100%); }
.ob-art-dusk { background: linear-gradient(150deg, #2a2c4f 0%, #655988 50%, #cfa39a 100%); }
.ob-art-sand { background: linear-gradient(160deg, #5c4b3c 0%, #a58768 50%, #e4d4be 100%); }
.ob-art-snow { background: linear-gradient(155deg, #33485c 0%, #7d9ab3 50%, #dbe8f4 100%); }
.ob-art-cafe { background: linear-gradient(155deg, #382a24 0%, #7c5947 52%, #c9a78d 100%); }

@media (prefers-reduced-motion: reduce) {
  .ob-morph-move,
  .ob-morph-enter-active,
  .ob-morph-leave-active,
  .ob-md-sidebar,
  .ob-md-tree-files,
  .ob-mini-desk,
  .ob-mini-phone {
    transition: none;
  }
}
</style>
