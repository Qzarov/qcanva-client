<template>
  <div
    class="palette-picker"
    :class="[`palette-picker--${variant}`, `palette-picker--${effectiveTheme}`]"
    data-theme-palette-picker
  >
    <div v-if="variant === 'compact'" class="palette-picker-heading">
      <span>{{ t('themePalette') }}</span>
    </div>

    <div
      class="palette-picker-grid"
      role="group"
      :aria-label="t('themePalette')"
      data-palette-group
    >
      <button
        v-for="item in paletteItems"
        :key="item.value"
        type="button"
        class="palette-option"
        :class="{ active: palette === item.value }"
        :aria-pressed="palette === item.value"
        :data-palette-choice="item.value"
        @click="setPalette(item.value)"
      >
        <template v-if="variant === 'cards'">
          <span
            class="palette-preview"
            :class="`palette-preview--${item.value}`"
            aria-hidden="true"
          >
            <span class="palette-preview-card">
              <span class="palette-preview-bar"></span>
              <span class="palette-preview-chips">
                <span
                  class="palette-preview-chip"
                  :style="item.value === 'graphite' ? { background: activeGraphiteSwatch } : undefined"
                ></span>
                <span class="palette-preview-pill"></span>
              </span>
            </span>
          </span>
          <span class="palette-card-title">{{ item.label }}</span>
          <span class="palette-card-desc">{{ item.description }}</span>
        </template>

        <template v-else>
          <span
            class="palette-swatch"
            :class="`palette-swatch--${item.value}`"
            aria-hidden="true"
          ></span>
          <span class="palette-option-label">{{ item.label }}</span>
        </template>
      </button>
    </div>

    <Transition name="palette-accents-reveal">
      <div
        v-if="palette === 'graphite'"
        class="palette-accents"
        data-graphite-accents
      >
        <div class="palette-picker-heading">
          <span>{{ t('themeAccent') }}</span>
          <span v-if="variant === 'cards'" class="palette-accent-current">{{ activeAccentLabel }}</span>
        </div>
        <div
          class="palette-accents-row"
          role="group"
          :aria-label="t('themeAccent')"
        >
          <button
            v-for="item in accentItems"
            :key="item.value"
            type="button"
            class="palette-accent-btn"
            :class="{ active: accent === item.value }"
            :aria-pressed="accent === item.value"
            :aria-label="item.label"
            :title="item.label"
            :data-accent-choice="item.value"
            @click="setAccent(item.value)"
          >
            <span
              class="palette-accent-dot"
              :style="{ backgroundColor: item.swatch }"
              aria-hidden="true"
            ></span>
          </button>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import {
  GRAPHITE_ACCENTS,
  GRAPHITE_ACCENT_SWATCHES,
  THEME_PALETTES,
  type GraphiteAccent,
  type ThemePalette,
} from '../theme/palettes';
import { useTheme } from '../composables/useTheme';
import { useI18n } from '../composables/useI18n';

const props = withDefaults(defineProps<{
  variant?: 'compact' | 'cards';
}>(), {
  variant: 'compact',
});

const variant = computed(() => props.variant);
const { t } = useI18n();
const { palette, accent, effectiveTheme, setPalette, setAccent } = useTheme();

type MessageKey = Parameters<typeof t>[0];

const PALETTE_KEYS: Record<ThemePalette, { label: MessageKey; desc: MessageKey }> = {
  emerald: { label: 'paletteEmerald', desc: 'paletteEmeraldDesc' },
  twilight: { label: 'paletteTwilight', desc: 'paletteTwilightDesc' },
  graphite: { label: 'paletteGraphite', desc: 'paletteGraphiteDesc' },
  pulsar: { label: 'palettePulsar', desc: 'palettePulsarDesc' },
  hearth: { label: 'paletteHearth', desc: 'paletteHearthDesc' },
};

const ACCENT_KEYS: Record<GraphiteAccent, MessageKey> = {
  sapphire: 'accentSapphire',
  emerald: 'accentEmerald',
  lavender: 'accentLavender',
  amber: 'accentAmber',
  coral: 'accentCoral',
  teal: 'accentTeal',
};

const paletteItems = computed(() =>
  THEME_PALETTES.map((value) => ({
    value,
    label: t(PALETTE_KEYS[value].label),
    description: t(PALETTE_KEYS[value].desc),
  })),
);

const accentItems = computed(() =>
  GRAPHITE_ACCENTS.map((value) => ({
    value,
    label: t(ACCENT_KEYS[value]),
    swatch: GRAPHITE_ACCENT_SWATCHES[value][effectiveTheme.value],
  })),
);

const activeGraphiteSwatch = computed(
  () => GRAPHITE_ACCENT_SWATCHES[accent.value][effectiveTheme.value],
);

const activeAccentLabel = computed(() => t(ACCENT_KEYS[accent.value]));
</script>

<style scoped>
.palette-picker {
  display: grid;
  gap: 6px;
  min-width: 0;
}

.palette-picker--cards {
  gap: 12px;
}

.palette-picker-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-inline: 2px;
  color: var(--ui-text-secondary);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.palette-accent-current {
  color: var(--ui-text-muted);
  font-weight: 500;
  letter-spacing: 0;
  text-transform: none;
}

.palette-picker-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.palette-picker--cards .palette-picker-grid {
  gap: 10px;
}

.palette-option {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  min-height: 36px;
  padding: 6px 8px;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  border-radius: 12px;
  background: var(--ui-glass-btn-bg, var(--ui-surface-subtle));
  color: var(--ui-text);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
  transition:
    border-color var(--transition-fast),
    background var(--transition-fast),
    color var(--transition-fast),
    box-shadow var(--transition-fast);
}

.palette-option:hover:not(.active) {
  border-color: var(--ui-glass-border, var(--ui-border));
  background: var(--ui-glass-btn-hover, var(--ui-surface-subtle));
}

.palette-option.active {
  border-color: var(--ui-glass-accent-border, var(--ui-focus));
  background: var(--ui-glass-accent-bg, var(--ui-brand-soft));
  color: var(--ui-glass-accent-text, var(--ui-text));
  box-shadow: var(--ui-glass-accent-glow, none);
}

.palette-option:focus-visible,
.palette-accent-btn:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

.palette-option-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.palette-swatch {
  flex: none;
  width: 20px;
  height: 20px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.34);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.32);
}

.palette-picker--light .palette-swatch {
  border-color: rgba(15, 23, 42, 0.16);
}

.palette-swatch--emerald {
  background: linear-gradient(145deg, #11261a, #1f9c4e, #7df29e);
}

.palette-swatch--twilight {
  background: linear-gradient(145deg, #132450, #4e5cb8, #b6caf8);
}

.palette-swatch--graphite {
  background: linear-gradient(145deg, #191b22, #4f5769, #dfe4ec);
}

.palette-swatch--pulsar {
  background: linear-gradient(130deg, #39276c, #be93ff 58%, #84e4ff);
}

.palette-option[data-palette-choice="pulsar"] {
  grid-column: 1 / -1;
}

.palette-picker--cards .palette-option[data-palette-choice="pulsar"] {
  display: grid;
  grid-template-columns: minmax(82px, 30%) minmax(0, 1fr);
  align-items: end;
  gap: 4px 12px;
}

.palette-preview--pulsar {
  grid-row: 1 / 3;
  background: radial-gradient(ellipse at top right, #523188, transparent 75%), #120e24;
}

.palette-option[data-palette-choice="pulsar"] .palette-card-desc { align-self: start; }
.palette-preview--pulsar .palette-preview-card { min-width: 0; background: #2c214b; border-color: #7662a6; }
.palette-preview--pulsar .palette-preview-chips { min-width: 0; }
.palette-preview--pulsar .palette-preview-chip { max-width: 33%; }
.palette-preview--pulsar .palette-preview-pill { max-width: 49%; }
.palette-preview--pulsar .palette-preview-bar { background: #f7efff; }
.palette-preview--pulsar .palette-preview-chip { background: #bc98ff; }
.palette-preview--pulsar .palette-preview-pill { background: #89e5ff; }

.palette-picker--light .palette-preview--pulsar {
  background: linear-gradient(135deg, #e2d3ff, #f7f3ff 56%, #c9ecff);
}
.palette-picker--light .palette-preview--pulsar .palette-preview-card { background: #fff; border-color: #c1ace5; }
.palette-picker--light .palette-preview--pulsar .palette-preview-bar { background: #271641; }
.palette-picker--light .palette-preview--pulsar .palette-preview-chip { background: #6931bd; }
.palette-picker--light .palette-preview--pulsar .palette-preview-pill { background: #3388bd; }

.palette-swatch--hearth {
  background: linear-gradient(145deg, #241b16, #ba7228, #f5e7d2);
}

/* ===== Cards variant (SettingsView) ===== */
.palette-picker--cards .palette-option {
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  min-height: auto;
  padding: 10px;
  border-radius: 14px;
}

.palette-picker--cards .palette-option.active {
  box-shadow:
    inset 0 1px 0 var(--ui-glass-highlight, transparent),
    0 0 0 1px var(--ui-glass-accent-border, var(--ui-focus));
}

.palette-preview {
  position: relative;
  display: flex;
  align-items: stretch;
  height: 58px;
  padding: 7px;
  border-radius: 9px;
  border: 1px solid var(--ui-border);
  overflow: hidden;
}

.palette-preview-card {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.11);
}

.palette-picker--light .palette-preview-card {
  border-color: rgba(15, 23, 42, 0.12);
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.08);
}

.palette-preview-bar {
  width: 54%;
  height: 7px;
  border-radius: 4px;
}

.palette-preview-chips {
  display: flex;
  align-items: center;
  gap: 5px;
}

.palette-preview-chip {
  width: 26px;
  height: 9px;
  border-radius: 999px;
}

.palette-preview-pill {
  width: 38px;
  height: 9px;
  border-radius: 999px;
}

/* Dark mini-previews with atmospheric corner glow */
.palette-preview--emerald {
  background:
    radial-gradient(85% 95% at 90% 0%, rgba(0, 255, 0, 0.22), transparent 72%),
    linear-gradient(180deg, #1b1d23, #1f2128);
}
.palette-preview--emerald .palette-preview-card { background: #262932; }
.palette-preview--emerald .palette-preview-bar { background: #f8fff8; }
.palette-preview--emerald .palette-preview-chip { background: #00ff00; }
.palette-preview--emerald .palette-preview-pill { background: rgba(255, 255, 255, 0.16); }

.palette-preview--twilight {
  background:
    radial-gradient(85% 95% at 90% 0%, rgba(158, 174, 255, 0.26), transparent 72%),
    linear-gradient(180deg, #0c1021, #131a35, #181c3a);
}
.palette-preview--twilight .palette-preview-card { background: #212432; }
.palette-preview--twilight .palette-preview-bar { background: #f1f3fa; }
.palette-preview--twilight .palette-preview-chip { background: #7f8cff; }
.palette-preview--twilight .palette-preview-pill { background: rgba(255, 255, 255, 0.14); }

.palette-preview--graphite {
  background:
    radial-gradient(85% 95% at 90% 0%, rgba(160, 170, 190, 0.16), transparent 72%),
    linear-gradient(180deg, #121316, #141519);
}
.palette-preview--graphite .palette-preview-card { background: #212329; }
.palette-preview--graphite .palette-preview-bar { background: #f4f5f7; }
.palette-preview--graphite .palette-preview-chip { background: #4f8bff; }
.palette-preview--graphite .palette-preview-pill { background: rgba(255, 255, 255, 0.14); }

.palette-preview--hearth {
  background:
    radial-gradient(85% 95% at 90% 0%, rgba(227, 152, 54, 0.28), transparent 72%),
    linear-gradient(180deg, #141211, #171513);
}
.palette-preview--hearth .palette-preview-card { background: #24211f; }
.palette-preview--hearth .palette-preview-bar { background: #f7f3ee; }
.palette-preview--hearth .palette-preview-chip { background: #e39836; }
.palette-preview--hearth .palette-preview-pill { background: rgba(255, 245, 235, 0.14); }

/* Light mini-previews with atmospheric corner glow */
.palette-picker--light .palette-preview--emerald {
  background:
    radial-gradient(85% 95% at 90% 0%, rgba(32, 207, 69, 0.28), transparent 72%),
    #e4eae5;
}
.palette-picker--light .palette-preview--emerald .palette-preview-card { background: rgba(255, 255, 255, 0.92); }
.palette-picker--light .palette-preview--emerald .palette-preview-bar { background: #172019; }
.palette-picker--light .palette-preview--emerald .palette-preview-chip { background: #145b25; }
.palette-picker--light .palette-preview--emerald .palette-preview-pill { background: rgba(23, 32, 25, 0.12); }

.palette-picker--light .palette-preview--twilight {
  background:
    radial-gradient(85% 95% at 90% 0%, rgba(92, 106, 224, 0.30), transparent 72%),
    #e4e6ee;
}
.palette-picker--light .palette-preview--twilight .palette-preview-card { background: rgba(255, 255, 255, 0.92); }
.palette-picker--light .palette-preview--twilight .palette-preview-bar { background: #141724; }
.palette-picker--light .palette-preview--twilight .palette-preview-chip { background: #4652c8; }
.palette-picker--light .palette-preview--twilight .palette-preview-pill { background: rgba(15, 23, 42, 0.12); }

.palette-picker--light .palette-preview--graphite {
  background:
    radial-gradient(85% 95% at 90% 0%, rgba(120, 130, 150, 0.20), transparent 72%),
    #e4e5e9;
}
.palette-picker--light .palette-preview--graphite .palette-preview-card { background: rgba(255, 255, 255, 0.92); }
.palette-picker--light .palette-preview--graphite .palette-preview-bar { background: #15171c; }
.palette-picker--light .palette-preview--graphite .palette-preview-chip { background: #234fb0; }
.palette-picker--light .palette-preview--graphite .palette-preview-pill { background: rgba(15, 23, 42, 0.12); }

.palette-picker--light .palette-preview--hearth {
  background:
    radial-gradient(85% 95% at 90% 0%, rgba(214, 134, 46, 0.30), transparent 72%),
    #e8e4dd;
}
.palette-picker--light .palette-preview--hearth .palette-preview-card { background: rgba(255, 254, 251, 0.92); }
.palette-picker--light .palette-preview--hearth .palette-preview-bar { background: #1e1915; }
.palette-picker--light .palette-preview--hearth .palette-preview-chip { background: #9c520d; }
.palette-picker--light .palette-preview--hearth .palette-preview-pill { background: rgba(42, 32, 22, 0.12); }

.palette-card-title {
  color: var(--ui-text);
  font-size: 13px;
  font-weight: 700;
  line-height: 1.25;
}

.palette-picker--cards .palette-option.active .palette-card-title {
  color: var(--ui-glass-accent-text, var(--ui-text));
}

.palette-card-desc {
  color: var(--ui-text-muted);
  font-size: 11.5px;
  font-weight: 400;
  line-height: 1.3;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* ===== Graphite 6-accent dots ===== */
.palette-accents {
  display: grid;
  gap: 6px;
  padding-top: 2px;
}

.palette-accents-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}

.palette-accent-btn {
  display: inline-grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  cursor: pointer;
  transition: transform var(--transition-fast);
}

.palette-accent-btn:hover {
  transform: scale(1.1);
}

.palette-accent-dot {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.28);
  transition: box-shadow var(--transition-fast), transform var(--transition-fast);
}

.palette-picker--light .palette-accent-dot {
  border-color: rgba(15, 23, 42, 0.18);
}

.palette-accent-btn.active .palette-accent-dot {
  box-shadow:
    0 0 0 2px var(--ui-surface-solid),
    0 0 0 4px var(--ui-focus);
}

.palette-picker--cards .palette-accent-btn {
  width: 38px;
  height: 38px;
}

.palette-picker--cards .palette-accent-dot {
  width: 24px;
  height: 24px;
}

/* Smooth reveal for Graphite accents */
.palette-accents-reveal-enter-active,
.palette-accents-reveal-leave-active {
  transition: opacity 180ms ease, transform 180ms ease;
}

.palette-accents-reveal-enter-from,
.palette-accents-reveal-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

@media (max-width: 720px), (pointer: coarse) {
  .palette-option {
    min-height: 44px;
  }

  .palette-accent-btn {
    width: 44px;
    height: 44px;
  }

  .palette-accent-dot {
    width: 22px;
    height: 22px;
  }
}

@media (max-width: 370px) {
  .palette-picker--compact .palette-option {
    gap: 5px;
    padding-inline: 6px;
    font-size: 11px;
  }

  .palette-picker--compact .palette-swatch {
    width: 16px;
    height: 16px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .palette-option,
  .palette-accent-btn,
  .palette-accent-dot,
  .palette-accents-reveal-enter-active,
  .palette-accents-reveal-leave-active {
    transition: none;
  }
}
</style>
