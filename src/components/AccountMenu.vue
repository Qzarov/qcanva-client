<template>
  <div
    class="account-menu"
    :class="[`account-menu--${placement}`, { 'account-menu--compact': compact, 'account-menu--glass': glass }]"
    @keydown.esc.stop="close(true)"
  >
    <button
      ref="triggerRef"
      type="button"
      class="account-menu-trigger current-user-badge"
      aria-haspopup="dialog"
      :aria-expanded="open"
      :aria-label="userLabel"
      :aria-controls="open ? popoverId : undefined"
      :title="userTitle"
      data-account-menu-trigger
      @click.stop="toggleFromClick"
      @keydown.down.prevent.stop="openFromKeyboard"
    >
      <span class="current-user-icon" aria-hidden="true">{{ avatarLabel }}</span>
      <span v-if="!compact">{{ userLabel }}</span>
    </button>
    <div
      v-if="open"
      class="account-menu-backdrop"
      data-account-menu-backdrop
      aria-hidden="true"
      @click="close(false)"
    ></div>
    <div
      v-if="open"
      :id="popoverId"
      ref="popoverRef"
      class="account-menu-popover"
      role="dialog"
      :aria-label="userLabel"
      data-account-menu
      @click.stop
    >
      <div class="account-menu-identity">
        <strong>{{ userLabel }}</strong>
        <span v-if="currentUser?.email && currentUser.email !== userLabel">{{ currentUser.email }}</span>
      </div>
      <div class="account-menu-theme">
        <div class="account-theme-heading">
          <span>{{ t('theme') }}</span>
          <button
            type="button"
            class="account-winter-toggle"
            :aria-pressed="winterEnabled"
            :aria-label="t('winterTheme')"
            :title="t('winterTheme')"
            @click="toggleWinter"
          >
            <Snowflake :size="17" aria-hidden="true" />
          </button>
        </div>
        <ThemeSelector ref="selectorRef" />
        <ThemePalettePicker v-if="multiThemesEnabled" variant="compact" class="account-menu-palettes" />
      </div>
      <div class="account-menu-language" data-account-menu-language>
        <span>{{ t('language') }}</span>
        <LanguageToggle />
      </div>
      <!-- What the open page adds to the menu (the character sheet: its canvas connection). -->
      <div v-if="$slots.page" class="account-menu-page">
        <slot name="page" :close="close" />
      </div>
      <nav class="account-menu-links" :aria-label="userLabel">
        <router-link v-if="showPlugins" to="/plugins" class="account-menu-item" @click="close(false)">
          <Puzzle :size="17" aria-hidden="true" />{{ t('plugins') }}
        </router-link>
        <router-link to="/downloads" class="account-menu-item" data-account-menu-downloads @click="close(false)">
          <Download :size="17" aria-hidden="true" />{{ t('downloadsNavLabel') }}
        </router-link>
        <router-link
          v-if="resolvedShowAdmin"
          to="/admin"
          class="account-menu-item"
          data-account-admin
          @click="close(false)"
        >
          <Shield :size="17" aria-hidden="true" />{{ locale === 'ru' ? 'Админ-панель' : t('admin') }}
        </router-link>
        <router-link to="/settings" class="account-menu-item" data-account-menu-settings @click="close(false)">
          <Settings :size="17" aria-hidden="true" />{{ t('settings') }}
        </router-link>
        <button type="button" class="account-menu-item account-menu-sign-out" data-account-menu-sign-out @click="signOut">
          <LogOut :size="17" aria-hidden="true" />{{ t('signOut') }}
        </button>
      </nav>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useViewActivity } from '../composables/useViewActivity';
import { Download, LogOut, Puzzle, Settings, Shield, Snowflake } from '@lucide/vue';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import * as clientApi from '../api/client';
import { useI18n } from '../composables/useI18n';
import { registerBackHandler } from '../composables/useBackHandler';
import { useWinterTheme } from '../composables/useWinterTheme';
import { usePlugins } from '../composables/usePlugins';
import { isMultiThemesEnabled } from '../theme/flag';
import LanguageToggle from './LanguageToggle.vue';
import ThemePalettePicker from './ThemePalettePicker.vue';
import ThemeSelector from './ThemeSelector.vue';
import { interceptLogout } from '../desktop/logoutIntercept';

const emit = defineEmits<{ opened: [] }>();

const props = withDefaults(defineProps<{
  compact?: boolean;
  placement?: 'header' | 'sidebar';
  /** Plugins only exist for canvases so far: off where they'd lead nowhere useful. */
  showPlugins?: boolean;
  showAdmin?: boolean;
  /**
   * The Liquid Glass look of the menu. Opt-in while it is rolled out page by
   * page (the character sheet first); once every page has it, this becomes
   * the only look and the prop goes away.
   */
  glass?: boolean;
}>(), {
  compact: false,
  placement: 'header',
  showPlugins: true,
  showAdmin: undefined,
  glass: false,
});

const router = useRouter();
const { t, locale } = useI18n();
const { winterEnabled, toggleWinter } = useWinterTheme();
const multiThemesEnabled = computed(() => isMultiThemesEnabled());
const { reset: resetPlugins } = usePlugins();
const open = ref(false);
const currentUser = clientApi.getCurrentUser();
const resolvedShowAdmin = computed(() => {
  if (props.showAdmin !== undefined) return props.showAdmin;
  try {
    const checkAdmin = (clientApi as { isAdmin?: unknown }).isAdmin;
    return typeof checkAdmin === 'function' ? Boolean((checkAdmin as () => boolean)()) : false;
  } catch {
    return false;
  }
});
const userLabel = computed(() => currentUser?.name || currentUser?.email || (locale.value === 'ru' ? 'Пользователь' : 'User'));
const userTitle = computed(() => currentUser?.email || currentUser?.name || userLabel.value);
const avatarLabel = computed(() => userLabel.value.trim().slice(0, 1).toUpperCase() || (locale.value === 'ru' ? 'П' : 'U'));
const compact = computed(() => props.compact);
const placement = computed(() => props.placement);
const showPlugins = computed(() => props.showPlugins);
const glass = computed(() => props.glass);
const triggerRef = ref<HTMLButtonElement | null>(null);
const popoverRef = ref<HTMLDivElement | null>(null);
const selectorRef = ref<InstanceType<typeof ThemeSelector> | null>(null);
const popoverId = 'account-menu-popover';

const focusTrigger = () => {
  triggerRef.value?.focus();
};

const openMenu = async (focusTheme = false) => {
  emit('opened');
  open.value = true;
  if (!focusTheme) return;
  await nextTick();
  selectorRef.value?.focusFirstChoice();
};

const close = (restoreFocus = false) => {
  open.value = false;
  if (restoreFocus) {
    void nextTick(() => focusTrigger());
  }
};

// Outside-click close. The transparent .account-menu-backdrop alone is not
// enough: in a topbar with backdrop-filter (the canvas / text-doc headers) that
// backdrop's `position: fixed` is contained by the topbar's own box, so it only
// covers the header strip - a click down in the document never reached it and
// the menu stayed open (reported bug). A document-level pointerdown closes it
// wherever the click lands, except on the trigger (its own @click toggles) or
// inside the popover.
const onDocumentPointerDown = (event: PointerEvent) => {
  if (!open.value) return;
  const target = event.target as Node | null;
  if (!target) return;
  if (triggerRef.value?.contains(target) || popoverRef.value?.contains(target)) return;
  close(false);
};
let unregisterBack: (() => void) | null = null;
const cleanupBack = () => {
  unregisterBack?.();
  unregisterBack = null;
};

watch(open, (isOpen) => {
  if (isOpen) {
    document.addEventListener('pointerdown', onDocumentPointerDown, true);
    cleanupBack();
    unregisterBack = registerBackHandler(() => {
      if (!open.value) return false;
      close(false);
      return true;
    });
  } else {
    document.removeEventListener('pointerdown', onDocumentPointerDown, true);
    cleanupBack();
  }
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true);
  cleanupBack();
});
// A page going to sleep in a background tab takes its open menu down with it.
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

const signOut = () => {
  close(false);
  if (interceptLogout(signOut)) return;
  resetPlugins();
  clientApi.clearToken();
  void router.push({ name: 'landing' });
};

defineExpose({ close });
</script>

<style scoped>
.account-menu {
  position: relative;
  display: inline-flex;
}
.account-menu-trigger {
  position: relative;
}
.account-menu-trigger[aria-expanded="true"] {
  z-index: calc(var(--z-popover, 600) - 1);
}
.account-menu--compact .account-menu-trigger {
  width: 38px;
  justify-content: center;
  padding-inline: 7px;
}
.account-menu-backdrop {
  position: fixed;
  z-index: calc(var(--z-popover, 600) - 2);
  inset: 0;
}
.account-menu-popover {
  position: absolute;
  z-index: var(--z-popover, 600);
  top: calc(100% + 8px);
  right: 0;
  width: min(332px, calc(100vw - 32px));
  max-height: calc(100dvh - 112px);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 8px;
  border: 1px solid var(--ui-border);
  border-radius: var(--radius-md);
  color: var(--ui-text);
  background: var(--ui-surface-elevated);
  box-shadow: var(--ui-shadow);
  backdrop-filter: blur(12px);
  transition: opacity var(--transition-fast), transform var(--transition-fast);
}
.account-menu--sidebar .account-menu-popover {
  top: auto;
  right: auto;
  bottom: 0;
  left: calc(100% + 8px);
}
.account-menu-identity {
  display: grid;
  gap: 2px;
  padding: 8px 10px 10px;
  border-bottom: 1px solid var(--ui-border);
}
.account-menu-identity strong,
.account-menu-identity span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.account-menu-identity strong {
  font-size: 13px;
}
.account-menu-identity span,
.account-theme-heading,
.account-menu-language > span {
  color: var(--ui-text-secondary);
  font-size: 11px;
}
.account-theme-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-inline: 6px;
}
.account-winter-toggle {
  display: inline-grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 50%;
  background: transparent;
  color: var(--ui-text-secondary);
  cursor: pointer;
}
.account-winter-toggle:hover {
  background: var(--ui-glass-btn-hover, var(--ui-surface-subtle));
}
.account-winter-toggle[aria-pressed="true"] {
  border-color: var(--ui-glass-accent-border, var(--ui-border));
  background: var(--ui-glass-accent-bg, var(--ui-brand-soft));
  color: var(--ui-glass-accent-text, var(--ui-text));
}
.account-winter-toggle:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}
.account-menu-theme :deep(.theme-selector) {
  grid-template-columns: repeat(3, minmax(max-content, 1fr));
}
.account-menu-theme :deep(.theme-selector-option) {
  justify-content: center;
  gap: 4px;
  padding-inline: 6px;
  white-space: nowrap;
}
.account-menu-theme {
  display: grid;
  gap: 5px;
  padding: 6px 4px 10px;
  border-bottom: 1px solid var(--ui-border);
}
.account-menu-palettes {
  padding-top: 4px;
}
.account-menu-language {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--ui-border);
}
.account-menu-page {
  display: grid;
  padding: 6px 0;
  border-bottom: 1px solid var(--ui-border);
}
.account-menu--glass .account-menu-page {
  border-bottom-color: var(--ui-glass-border);
}
.account-menu-links {
  display: grid;
  padding-top: 6px;
}
.account-menu-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 9px 10px;
  border: 0;
  border-radius: var(--radius-sm);
  color: var(--ui-text);
  background: transparent;
  font: inherit;
  font-size: 13px;
  text-align: left;
  text-decoration: none;
  cursor: pointer;
}
.account-menu-item:hover,
.account-menu-item:focus-visible {
  background: var(--ui-surface-subtle);
}
.account-menu-item > span {
  display: inline-grid;
  place-items: center;
  width: 18px;
  color: var(--ui-text-secondary);
}
.account-menu-sign-out {
  color: var(--accent-red);
}

/* ===== Liquid Glass (opt-in, see the `glass` prop) =====
   One translucent, blurred surface for the whole menu; inside it nothing is
   blurred again. Colours are the app's glass tokens, so both themes follow. */
.account-menu--glass .account-menu-popover {
  padding: 10px;
  border: 1px solid var(--ui-glass-border);
  border-radius: 20px;
  /* The bottom layer, the page colour nearly opaque, keeps the menu readable
     where its blur cannot work: inside a glass bar or sidebar (both blurred
     themselves), a nested backdrop-filter only sees that bar, so whatever the
     menu overhangs - the dashboard's content - showed through sharp. */
  /* Only the last layer may be a plain colour, so the glass colour rides as a gradient. */
  background:
    var(--ui-glass-tint),
    linear-gradient(var(--ui-glass-bg), var(--ui-glass-bg)),
    color-mix(in srgb, var(--ui-page) 94%, transparent);
  box-shadow: inset 0 1px 0 var(--ui-glass-highlight), var(--ui-glass-shadow);
  backdrop-filter: blur(var(--ui-glass-blur)) saturate(1.2);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur)) saturate(1.2);
}
.account-menu--glass .account-menu-identity,
.account-menu--glass .account-menu-theme,
.account-menu--glass .account-menu-language {
  border-bottom-color: var(--ui-glass-border);
}
.account-menu--glass .account-menu-identity strong {
  font-size: 14px;
}
.account-menu--glass .account-menu-identity span,
.account-menu--glass .account-theme-heading,
.account-menu--glass .account-menu-language > span {
  font-size: 12px;
}
.account-menu--glass .account-theme-heading,
.account-menu--glass .account-menu-language > span {
  letter-spacing: .04em;
  text-transform: uppercase;
  font-size: 10px;
}
/* The theme choice as one glass pill with the chosen segment lit, like the sheet's roll-mode switch. */
.account-menu--glass :deep(.theme-selector) {
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--ui-glass-border);
  border-radius: 999px;
  background: var(--ui-glass-btn-bg);
}
.account-menu--glass :deep(.theme-selector-option) {
  min-height: 32px;
  border-radius: 999px;
}
.account-menu--glass :deep(.theme-selector-option:hover:not(.active)) {
  background: var(--ui-glass-btn-hover);
}
.account-menu--glass :deep(.theme-selector-option.active) {
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
  background: var(--ui-glass-accent-bg);
  box-shadow: var(--ui-glass-accent-glow);
}
.account-menu--glass .account-menu-links {
  gap: 2px;
  padding-top: 8px;
}
.account-menu--glass .account-menu-item {
  min-height: 40px;
  border-radius: 12px;
  transition: background-color 150ms ease;
}
.account-menu--glass .account-menu-item:hover,
.account-menu--glass .account-menu-item:focus-visible {
  background: var(--ui-glass-btn-hover);
}
.account-menu--glass .account-menu-item:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: -2px;
}
.account-menu--glass .account-menu-item svg {
  color: var(--ui-text-secondary);
}
.account-menu--glass .account-menu-sign-out,
.account-menu--glass .account-menu-sign-out svg {
  color: var(--ui-danger-foreground);
}
@media (max-width: 760px) {
  /* Tapped with a thumb: full touch targets. */
  .account-menu--glass .account-menu-item { min-height: 44px; }
  .account-menu--glass :deep(.theme-selector-option) { min-height: 40px; }
}

@media (max-width: 370px) {
  .account-menu-theme { padding-inline: 0; }
  .account-menu-theme :deep(.theme-selector-option) {
    font-size: 11px;
    padding-inline: 3px;
    gap: 3px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .account-menu-popover {
    transition: none;
  }
}
@media (max-width: 768px) {
  .account-menu--sidebar .account-menu-popover {
    top: auto;
    right: auto;
    bottom: calc(100% + 8px);
    left: 0;
    width: min(300px, calc(100vw - 32px));
    max-height: calc(100dvh - 140px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
  }
}
</style>
