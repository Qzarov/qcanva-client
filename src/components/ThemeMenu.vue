<template>
  <div class="theme-menu" @keydown.esc.stop="close(true)">
    <button
      ref="triggerRef"
      type="button"
      class="theme-menu-trigger"
      aria-haspopup="dialog"
      :aria-expanded="open"
      :aria-label="t('theme')"
      :title="t('theme')"
      :aria-controls="open ? popoverId : undefined"
      data-theme-menu-trigger
      @click.stop="toggleFromClick"
      @keydown.down.prevent.stop="openFromKeyboard"
    >
      <span aria-hidden="true">{{ triggerIcon }}</span>
    </button>
    <div
      v-if="open"
      class="theme-menu-backdrop"
      data-theme-menu-backdrop
      aria-hidden="true"
      @click="close(false)"
    ></div>
    <div
      v-if="open"
      :id="popoverId"
      ref="popoverRef"
      class="theme-menu-popover"
      :class="{ 'theme-menu-popover--multi': multiThemesEnabled }"
      role="dialog"
      :aria-label="t('theme')"
      data-theme-menu
      @click.stop
    >
      <ThemeSelector ref="selectorRef" />
      <ThemePalettePicker v-if="multiThemesEnabled" variant="compact" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from '../composables/useI18n';
import { useTheme } from '../composables/useTheme';
import { useViewActivity } from '../composables/useViewActivity';
import { isMultiThemesEnabled } from '../theme/flag';
import ThemePalettePicker from './ThemePalettePicker.vue';
import ThemeSelector from './ThemeSelector.vue';

const { t } = useI18n();
const { effectiveTheme } = useTheme();
const multiThemesEnabled = computed(() => isMultiThemesEnabled());
const triggerIcon = computed(() => effectiveTheme.value === 'light' ? '☀' : '☾');
const open = ref(false);
const triggerRef = ref<HTMLButtonElement | null>(null);
const popoverRef = ref<HTMLDivElement | null>(null);
const selectorRef = ref<InstanceType<typeof ThemeSelector> | null>(null);
const popoverId = 'theme-menu-popover';

const focusTrigger = () => {
  triggerRef.value?.focus();
};

const focusFirstChoice = () => {
  selectorRef.value?.focusFirstChoice();
};

const openMenu = async (focusFirst = false) => {
  open.value = true;
  if (!focusFirst) return;
  await nextTick();
  focusFirstChoice();
};

const close = (restoreFocus = false) => {
  open.value = false;
  if (restoreFocus) {
    void nextTick(() => focusTrigger());
  }
};

// Outside-click close for headers with backdrop-filter (e.g. SharedView, DownloadsView),
// where `position: fixed` on .theme-menu-backdrop is contained by the topbar strip.
const onDocumentPointerDown = (event: PointerEvent) => {
  if (!open.value) return;
  const target = event.target as Node | null;
  if (!target) return;
  if (triggerRef.value?.contains(target) || popoverRef.value?.contains(target)) return;
  close(false);
};

watch(open, (isOpen) => {
  if (isOpen) document.addEventListener('pointerdown', onDocumentPointerDown, true);
  else document.removeEventListener('pointerdown', onDocumentPointerDown, true);
});
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocumentPointerDown, true));
useViewActivity({ onHide: () => { open.value = false; } });

const toggleFromClick = () => {
  if (open.value) {
    close(false);
    return;
  }
  void openMenu(false);
};

const openFromKeyboard = () => {
  void openMenu(true);
};
</script>

<style scoped>
.theme-menu {
  position: relative;
  display: inline-flex;
}
.theme-menu-trigger {
  position: relative;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 1px solid var(--ui-border);
  border-radius: var(--radius-sm);
  color: var(--ui-text-secondary);
  background: var(--ui-surface-subtle);
  font-size: 18px;
  cursor: pointer;
  transition: border-color var(--transition-fast), background var(--transition-fast), color var(--transition-fast);
}
.theme-menu-trigger:hover,
.theme-menu-trigger:focus-visible {
  border-color: color-mix(in srgb, var(--color-brands) 55%, var(--ui-border));
  color: var(--ui-text);
  background: var(--ui-brand-soft);
}
.theme-menu-trigger[aria-expanded="true"] {
  z-index: calc(var(--z-popover, 600) - 1);
}
.theme-menu-backdrop {
  position: fixed;
  z-index: calc(var(--z-popover, 600) - 2);
  inset: 0;
}
.theme-menu-popover {
  position: absolute;
  z-index: var(--z-popover, 600);
  top: calc(100% + 8px);
  right: 0;
  display: grid;
  gap: 8px;
  min-width: 220px;
  max-width: calc(100vw - 24px);
  padding: 10px;
  border: 1px solid var(--ui-border);
  border-radius: var(--radius-md);
  color: var(--ui-text);
  background: var(--ui-surface-elevated);
  box-shadow: var(--ui-shadow);
  backdrop-filter: blur(12px);
  transition: opacity var(--transition-fast), transform var(--transition-fast);
}
.theme-menu-popover--multi {
  min-width: 320px;
}

@media (prefers-reduced-motion: reduce) {
  .theme-menu-popover {
    transition: none;
  }
}
</style>
