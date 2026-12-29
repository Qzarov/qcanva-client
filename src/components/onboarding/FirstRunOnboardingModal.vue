<template>
  <UiModal
    class="ob-modal"
    backdrop-class="ob-modal-backdrop"
    :aria-labelledby="titleId"
    :body-scroll="false"
    :winter-decor="true"
    teleport
    data-first-run-onboarding
    @close="onModalClose"
  >
    <header class="ob-head">
      <div class="ob-head-left">
        <QSpaceMark class="ob-brand-mark" />
        <nav class="ob-steps-nav" :aria-label="t('obStepsNav')">
          <button
            v-for="item in steps"
            :key="item.num"
            type="button"
            class="ob-step-pill"
            :class="{ active: step === item.num, done: step > item.num }"
            :aria-current="step === item.num ? 'step' : undefined"
            :data-onboarding-step="item.num"
            @click="setOnboardingStep(item.num)"
          >
            <span class="ob-step-chip">
              <span class="ob-step-num">
                <Check v-if="step > item.num" :size="11" aria-hidden="true" />
                <template v-else>{{ item.num }}</template>
              </span>
              <span class="ob-step-label">{{ item.label }}</span>
            </span>
          </button>
        </nav>
      </div>

      <div class="ob-head-right">
        <div class="ob-lang-pill" role="radiogroup" :aria-label="t('language')">
          <button
            type="button"
            role="radio"
            class="ob-lang-btn"
            :class="{ active: locale === 'ru' }"
            :aria-checked="locale === 'ru'"
            data-onboarding-lang="ru"
            @click="setLocale('ru')"
          ><span class="ob-lang-chip">RU</span></button>
          <button
            type="button"
            role="radio"
            class="ob-lang-btn"
            :class="{ active: locale === 'en' }"
            :aria-checked="locale === 'en'"
            data-onboarding-lang="en"
            @click="setLocale('en')"
          ><span class="ob-lang-chip">EN</span></button>
        </div>
        <button
          type="button"
          class="ob-skip-btn"
          data-onboarding-skip
          @click="onSkip"
        >{{ t('obSkip') }}</button>
      </div>
    </header>

    <div class="ob-split" :class="{ 'is-mobile-sheet': isMobile }">
      <div class="ob-controls-pane">
        <Transition :name="stepDirection === 'prev' ? 'ob-step-prev' : 'ob-step-next'" mode="out-in">
          <!-- Step 1: Style (strictly neutral Graphite, platform-specific Desktop OR Mobile styles) -->
          <div v-if="step === 1" key="step-1" class="ob-step-body">
            <h2 :id="titleId" class="ob-heading">{{ isMobile ? t('obMobileStep1Title') : t('obStep1Title') }}</h2>
            <p class="ob-lead">{{ isMobile ? t('obMobileStep1Lead') : t('obStep1Lead') }}</p>

            <div class="ob-preset-list" role="radiogroup" :aria-labelledby="titleId">
              <button
                v-for="preset in visiblePresets"
                :key="preset.id"
                type="button"
                role="radio"
                class="ob-preset-card"
                :class="{ active: activePresetId === preset.id }"
                :aria-checked="activePresetId === preset.id"
                :data-onboarding-preset="preset.id"
                @click="applyStylePreset(preset.id)"
              >
                <span class="ob-preset-icon" aria-hidden="true">
                  <component :is="presetIcon(preset.icon)" :size="18" />
                </span>
                <span class="ob-preset-copy">
                  <span class="ob-preset-title-row">
                    <span class="ob-preset-title">{{ t(preset.titleKey) }}</span>
                    <span v-if="preset.isDefault" class="ob-default-chip">{{ t('obDefaultBadge') }}</span>
                  </span>
                  <span class="ob-preset-desc">{{ t(preset.descKey) }}</span>
                </span>
                <span class="ob-preset-radio" aria-hidden="true" />
              </button>
            </div>
          </div>

          <!-- Step 2: Theme & Palette (real ThemeSelector + real ThemePalettePicker) -->
          <div v-else key="step-2" class="ob-step-body">
            <h2 :id="titleId" class="ob-heading">{{ t('obStep2Title') }}</h2>
            <p class="ob-lead">{{ t('obStep2Lead') }}</p>

            <div class="ob-field-group">
              <span class="ob-field-label">{{ t('theme') }}</span>
              <ThemeSelector class="ob-theme-selector" :persist="false" />
            </div>

            <div v-if="multiThemesEnabled" class="ob-field-group">
              <span class="ob-field-label">{{ t('themePalette') }}</span>
              <ThemePalettePicker variant="cards" class="ob-palette-picker" :persist="false" />
            </div>
          </div>
        </Transition>
      </div>

      <aside class="ob-preview-pane" :aria-label="t('obPreviewRegion')">
        <OnboardingPreviewStage :is-mobile="isMobile" :preset-id="activePresetId" :step="step" />
      </aside>
    </div>

    <footer class="ob-foot">
      <div>
        <button
          v-if="step === 2"
          type="button"
          class="ob-btn ob-btn-ghost"
          data-onboarding-back
          @click="setOnboardingStep(1)"
        >
          <ArrowLeft :size="15" aria-hidden="true" />
          <span>{{ t('back') }}</span>
        </button>
      </div>

      <div class="ob-foot-right">
        <button
          v-if="step === 1"
          type="button"
          class="ob-btn ob-btn-primary"
          data-onboarding-next
          @click="setOnboardingStep(2)"
        >
          <span>{{ t('obNext') }}</span>
          <ChevronRight :size="15" aria-hidden="true" />
        </button>
        <button
          v-else
          type="button"
          class="ob-btn ob-btn-primary"
          data-onboarding-finish
          @click="onFinish"
        >
          <Check :size="15" aria-hidden="true" />
          <span>{{ t('obFinish') }}</span>
        </button>
      </div>
    </footer>
  </UiModal>
</template>

<script setup lang="ts">
import { computed, watch, type Component } from 'vue';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronRight,
  Grid3x3,
  Images,
  LayoutGrid,
  List,
  Table2,
} from '@lucide/vue';
import UiModal from '../ui/UiModal.vue';
import QSpaceMark from '../QSpaceMark.vue';
import ThemePalettePicker from '../ThemePalettePicker.vue';
import ThemeSelector from '../ThemeSelector.vue';
import OnboardingPreviewStage from './OnboardingPreviewStage.vue';
import { LAYOUT, useMediaQuery } from '../../composables/layoutMedia';
import { useI18n } from '../../composables/useI18n';
import { useToast } from '../../composables/useToast';
import { isMultiThemesEnabled } from '../../theme/flag';
import {
  DESKTOP_ONBOARDING_PRESETS,
  MOBILE_ONBOARDING_PRESETS,
  type OnboardingStylePreset,
} from '../../onboarding/presets';
import { useFirstRunOnboarding } from '../../onboarding/useFirstRunOnboarding';

const titleId = 'first-run-onboarding-title';

const { t, locale, setLocale } = useI18n();
const toast = useToast();
const multiThemesEnabled = computed(() => isMultiThemesEnabled());

const isMobile = useMediaQuery(LAYOUT.dashboardDrawer);

const {
  step,
  stepDirection,
  activePresetId,
  applyStylePreset,
  setOnboardingStep,
  completeFirstRunOnboarding,
  skipFirstRunOnboarding,
} = useFirstRunOnboarding();

const visiblePresets = computed(() => (
  isMobile.value ? MOBILE_ONBOARDING_PRESETS : DESKTOP_ONBOARDING_PRESETS
));

// Keep selected preset aligned if viewport switches between desktop & mobile during inspection.
watch(isMobile, (mobile) => {
  const valid = visiblePresets.value.some((p) => p.id === activePresetId.value);
  if (!valid) {
    applyStylePreset(mobile ? 'mobile-cards' : 'classic');
  }
});

const steps = computed(() => [
  { num: 1 as const, label: t('obStepStyle') },
  { num: 2 as const, label: t('obStepTheme') },
]);

function presetIcon(kind: OnboardingStylePreset['icon']): Component {
  switch (kind) {
    case 'table': return Table2;
    case 'images': return Images;
    case 'focus': return BookOpen;
    case 'compact-grid': return Grid3x3;
    case 'list': return List;
    default: return LayoutGrid;
  }
}

function onSkip(): void {
  skipFirstRunOnboarding();
  toast.show(t('obToastSkipped'), 'info', 2800);
}

function onFinish(): void {
  completeFirstRunOnboarding();
  toast.show(t('obToastSaved'), 'success', 2800);
}

function onModalClose(): void {
  onSkip();
}
</script>

<style scoped>
.ob-head {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 20px;
  border-bottom: 1px solid var(--ui-modal-divider);
  flex: none;
}

.ob-head-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.ob-brand-mark {
  width: 22px;
  height: 22px;
  flex: none;
}

.ob-steps-nav {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.ob-step-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ui-text-muted);
  font: inherit;
  cursor: pointer;
  white-space: nowrap;
  transition: transform 110ms cubic-bezier(0.23, 1, 0.32, 1), color 150ms ease;
}
.ob-step-pill:active { transform: scale(0.97); }
.ob-step-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 11px 0 8px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: transparent;
  font-size: 12.5px;
  font-weight: 600;
  transition: background 150ms ease, border-color 150ms ease, color 150ms ease;
}
.ob-step-pill.active .ob-step-chip {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
}
.ob-step-pill.done { color: var(--ui-text-secondary); }

.ob-step-num {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  display: inline-grid;
  place-items: center;
  font-size: 11px;
  font-weight: 700;
  background: var(--ui-surface-subtle);
  border: 1px solid var(--ui-border);
  flex: none;
}
.ob-step-pill.active .ob-step-num {
  background: var(--ui-brand);
  border-color: transparent;
  color: var(--ui-brand-on);
}
.ob-step-pill.done .ob-step-num {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
}

.ob-head-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.ob-lang-pill {
  position: relative;
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border-radius: 999px;
  border: 1px solid var(--ui-border);
  background: var(--ui-surface-subtle);
}
.ob-lang-btn {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border-radius: 999px;
  border: 0;
  background: transparent;
  color: var(--ui-text-muted);
  font: inherit;
  cursor: pointer;
  transition: transform 110ms cubic-bezier(0.23, 1, 0.32, 1), color 150ms ease;
}
.ob-lang-btn:active { transform: scale(0.96); }
.ob-lang-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 34px;
  height: 28px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 700;
  transition: background 150ms ease, color 150ms ease;
}
.ob-lang-btn.active .ob-lang-chip {
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
}

.ob-skip-btn {
  min-height: 34px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ui-text-muted);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: transform 110ms cubic-bezier(0.23, 1, 0.32, 1), background 150ms ease, color 150ms ease;
}
.ob-skip-btn:active { transform: scale(0.97); }
@media (hover: hover) and (pointer: fine) {
  .ob-skip-btn:hover {
    background: var(--ui-glass-btn-bg);
    color: var(--ui-text);
  }
}

/* ===== Split Desktop Body (stable height prevents jump between Step 1 & Step 2) ===== */
.ob-split {
  position: relative;
  z-index: 2;
  flex: 1 1 auto;
  min-height: 440px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.12fr);
  overflow: hidden;
}

.ob-controls-pane {
  padding: 20px 20px 16px;
  overflow-y: auto;
  overflow-x: hidden;
  border-right: 1px solid var(--ui-modal-divider);
}

.ob-preview-pane {
  padding: 18px 20px;
  background: color-mix(in srgb, var(--ui-page) 56%, transparent);
  min-width: 0;
  overflow: hidden;
}

.ob-step-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* Directional step transitions (choreograph + emil-design-eng) */
.ob-step-next-enter-active,
.ob-step-next-leave-active,
.ob-step-prev-enter-active,
.ob-step-prev-leave-active {
  transition:
    opacity 180ms cubic-bezier(0.23, 1, 0.32, 1),
    transform 200ms cubic-bezier(0.23, 1, 0.32, 1),
    filter 180ms ease;
}
.ob-step-next-enter-from {
  opacity: 0;
  transform: translateX(16px);
  filter: blur(2px);
}
.ob-step-next-leave-to {
  opacity: 0;
  transform: translateX(-12px);
  filter: blur(2px);
}
.ob-step-prev-enter-from {
  opacity: 0;
  transform: translateX(-16px);
  filter: blur(2px);
}
.ob-step-prev-leave-to {
  opacity: 0;
  transform: translateX(12px);
  filter: blur(2px);
}

.ob-heading {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
  line-height: 1.24;
  letter-spacing: -0.02em;
  color: var(--ui-text);
}

.ob-lead {
  margin: -8px 0 0;
  font-size: 13px;
  line-height: 1.45;
  color: var(--ui-text-muted);
}

.ob-preset-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ob-preset-card {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  width: 100%;
  padding: 12px 13px;
  border-radius: 14px;
  border: 1px solid var(--ui-border);
  background: var(--ui-surface-subtle);
  color: var(--ui-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: transform 110ms cubic-bezier(0.23, 1, 0.32, 1), background 150ms ease, border-color 150ms ease, box-shadow 150ms ease;
}
.ob-preset-card:active { transform: scale(0.97); }
@media (hover: hover) and (pointer: fine) {
  .ob-preset-card:hover:not(.active) {
    background: var(--ui-glass-btn-hover);
    border-color: var(--ui-glass-border);
  }
}
.ob-preset-card.active {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  box-shadow: inset 0 1px 0 var(--ui-glass-highlight);
}

.ob-preset-icon {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  display: inline-grid;
  place-items: center;
  flex: none;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-card-bg);
  color: var(--ui-text-secondary);
}
.ob-preset-card.active .ob-preset-icon {
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
}

.ob-preset-copy {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.ob-preset-title-row {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}
.ob-preset-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--ui-text);
}
.ob-preset-card.active .ob-preset-title { color: var(--ui-glass-accent-text); }
.ob-default-chip {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--ui-border);
  background: var(--ui-surface-subtle);
  color: var(--ui-text-muted);
}
.ob-preset-desc {
  font-size: 12.5px;
  line-height: 1.38;
  color: var(--ui-text-muted);
}

.ob-preset-radio {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 1.5px solid var(--ui-text-muted);
  flex: none;
  margin-top: 2px;
  display: inline-grid;
  place-items: center;
}
.ob-preset-card.active .ob-preset-radio { border-color: var(--ui-brand); }
.ob-preset-radio::after {
  content: '';
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--ui-brand);
  transform: scale(0);
  transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1);
}
.ob-preset-card.active .ob-preset-radio::after { transform: scale(1); }

/* Step 2: real ThemeSelector & ThemePalettePicker framing */
.ob-field-group {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.ob-field-label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ui-text-secondary);
}
.ob-theme-selector {
  padding: 3px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-surface-subtle);
}
.ob-theme-selector :deep(.theme-selector-option) {
  border-radius: 999px;
  min-height: 34px;
  font-weight: 600;
}
.ob-theme-selector :deep(.theme-selector-option.active) {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
}
.ob-palette-picker :deep(.palette-preview) {
  height: 44px;
}
.ob-palette-picker :deep(.palette-card-desc) {
  display: none;
}

/* Footer */
.ob-foot {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 13px 20px;
  border-top: 1px solid var(--ui-modal-divider);
  background: var(--ui-modal-surface);
  flex: none;
}
.ob-foot-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.ob-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 38px;
  padding: 0 16px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font: inherit;
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: transform 110ms cubic-bezier(0.23, 1, 0.32, 1), background 150ms ease, border-color 150ms ease;
}
.ob-btn:active { transform: scale(0.97); }
.ob-btn-primary {
  background: var(--ui-glass-accent-tint), var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
  box-shadow: var(--ui-glass-accent-shadow);
}
.ob-btn-ghost {
  border-color: transparent;
  background: transparent;
  color: var(--ui-text-secondary);
}
@media (hover: hover) and (pointer: fine) {
  .ob-btn-ghost:hover {
    background: var(--ui-glass-btn-bg);
    color: var(--ui-text);
  }
}

.ob-step-pill:focus-visible,
.ob-lang-btn:focus-visible,
.ob-skip-btn:focus-visible,
.ob-preset-card:focus-visible,
.ob-btn:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

/* ===== Mobile Sheet Layout (<= 768px) ===== */
@media (max-width: 768px) {
  .ob-head {
    padding: 0 12px 4px;
    gap: 6px;
  }
  .ob-head-left { gap: 6px; }
  .ob-head-right { gap: 4px; }
  .ob-brand-mark { width: 20px; height: 20px; }
  .ob-steps-nav { gap: 4px; }
  /* Compact 30px equal-height visual pills inside genuine 44px touch targets (qspace-mobile-ux §1.4) */
  .ob-step-pill {
    min-width: 44px;
    min-height: 44px;
    padding: 7px 0;
  }
  .ob-step-chip {
    height: 30px;
    padding: 0 9px 0 6px;
    gap: 5px;
    font-size: 11.5px;
    border-color: var(--ui-border);
    background: var(--ui-surface-subtle);
  }
  .ob-step-num {
    width: 17px;
    height: 17px;
    font-size: 10.5px;
  }
  /* Sleek 32px visual RU/EN capsule with genuine 44×44px touch targets */
  .ob-lang-pill {
    height: 44px;
    padding: 0;
    border: 0;
    background: transparent;
  }
  .ob-lang-pill::before {
    content: '';
    position: absolute;
    left: 4px;
    right: 4px;
    top: 6px;
    bottom: 6px;
    border-radius: 999px;
    border: 1px solid var(--ui-border);
    background: var(--ui-surface-subtle);
    pointer-events: none;
  }
  .ob-lang-btn {
    min-width: 44px;
    min-height: 44px;
    padding: 8px 0;
  }
  .ob-lang-chip {
    min-width: 34px;
    height: 28px;
    padding: 0 8px;
    font-size: 11px;
  }
  .ob-skip-btn {
    min-width: 44px;
    min-height: 44px;
    padding: 0 6px;
    font-size: 12px;
  }

  .ob-split {
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;
  }
  .ob-preview-pane {
    order: -1;
    flex: none;
    padding: 6px 12px;
    border-bottom: 1px solid var(--ui-modal-divider);
  }
  .ob-controls-pane {
    flex: none;
    border-right: 0;
    padding: 10px 14px 12px;
    overflow: visible;
  }
  .ob-step-body { gap: 8px; }
  .ob-heading { font-size: 18px; }
  .ob-lead { font-size: 12.5px; margin-top: -5px; }
  .ob-preset-card { min-height: 54px; padding: 11px 12px; }
  .ob-theme-selector :deep(.theme-selector-option) { min-height: 44px; padding: 0 6px; }
  .ob-palette-picker :deep(.palette-picker-grid) { gap: 7px; }
  .ob-palette-picker :deep(.palette-option) { padding: 7px 8px; gap: 5px; }
  .ob-palette-picker :deep(.palette-preview) { height: 28px; padding: 4px; }
  .ob-palette-picker :deep(.palette-accent-btn) { width: 44px; height: 44px; }
  .ob-palette-picker.palette-picker--cards { gap: 8px; }
  .ob-foot {
    padding: 10px 14px max(14px, env(safe-area-inset-bottom, 0px));
  }
  .ob-btn { min-height: 44px; padding: 0 18px; }
}

@media (max-width: 374px) {
  .ob-step-label { display: none; }
  .ob-step-pill { min-width: 44px; }
  .ob-step-chip {
    width: 30px;
    height: 30px;
    padding: 0;
    justify-content: center;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ob-step-next-enter-active,
  .ob-step-next-leave-active,
  .ob-step-prev-enter-active,
  .ob-step-prev-leave-active,
  .ob-step-pill,
  .ob-lang-btn,
  .ob-skip-btn,
  .ob-preset-card,
  .ob-preset-radio::after,
  .ob-btn {
    transition: opacity 140ms ease;
    transform: none !important;
    filter: none !important;
  }
}
</style>

<style>
/* Unscoped because UiModal teleports <section class="ui-modal ob-modal"> to body with inheritAttrs: false. */
.ui-modal.ob-modal {
  --ui-modal-width: min(880px, calc(100vw - 36px));
  --ui-modal-max-height: min(670px, calc(100dvh - 36px));
  --ui-modal-radius: 22px;
  --ui-modal-winter-padding-top: 18px;
  --ui-modal-winter-padding-top-mobile: 12px;
}
</style>
