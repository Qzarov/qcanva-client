<template>
  <div ref="settingsPageRef" class="settings-page">
    <header class="settings-topbar" data-no-tab-swipe>
      <router-link :to="{ name: 'dashboard' }" class="btn-ghost settings-back" :aria-label="t('back')" :title="t('back')" data-settings-back>
        <ArrowLeft :size="18" aria-hidden="true" />
      </router-link>
      <h1>{{ t('settings') }}</h1>
      <NotificationBell />
      <AccountMenu glass :show-plugins="false" class="settings-account" />
    </header>

    <div class="settings-layout">
      <nav ref="settingsNavRef" class="settings-nav" :aria-label="t('settings')" data-no-tab-swipe>
        <button
          v-for="item in SECTIONS"
          :key="item.key"
          type="button"
          class="settings-nav-item"
          :class="{ active: section === item.key }"
          :aria-label="t(item.label)"
          :aria-current="section === item.key ? 'page' : undefined"
          :data-settings-section="item.key"
          @click="select(item.key)"
        >
          <component :is="item.icon" :size="18" aria-hidden="true" />
          <span class="settings-nav-label">{{ t(item.label) }}</span>
          <span class="settings-nav-short" aria-hidden="true">{{ item.short ?? t(item.label) }}</span>
        </button>
      </nav>

      <main ref="settingsContentRef" class="settings-content">
        <Transition :name="`settings-tab-${tabDirection}`" mode="out-in">
          <div :key="section" class="settings-panel">
        <template v-if="section === 'general'">
          <UiCard as="section" class="settings-card" data-settings-account>
            <h2>{{ t('settingsAccount') }}</h2>
            <div class="settings-account-row">
              <span class="settings-avatar" aria-hidden="true">{{ avatarLabel }}</span>
              <div class="settings-account-text">
                <strong>{{ userDisplayName }}</strong>
                <span v-if="userSubtitle">{{ userSubtitle }}</span>
              </div>
            </div>

            <form
              v-if="handlesEnabled"
              class="settings-handle-block"
              data-settings-handle-form
              @submit.prevent="saveHandle"
            >
              <label class="settings-row-label" for="settings-handle-input">{{ t('settingsHandleLabel') }}</label>
              <div class="settings-handle-row">
                <div class="settings-handle-input-wrap">
                  <span class="settings-handle-at" aria-hidden="true">@</span>
                  <input
                    id="settings-handle-input"
                    v-model.trim="handleDraft"
                    type="text"
                    class="settings-handle-input"
                    autocomplete="off"
                    autocapitalize="off"
                    spellcheck="false"
                    maxlength="32"
                    :placeholder="t('settingsHandlePlaceholder')"
                    :disabled="handleSaving"
                    data-settings-handle-input
                    @input="handleError = ''; handleSaved = false"
                  />
                </div>
                <button
                  type="submit"
                  class="btn-primary btn-sm"
                  :disabled="handleSaving || !handleDirty"
                  data-settings-handle-save
                >{{ t('settingsSave') }}</button>
              </div>
              <p v-if="handleError" class="settings-inline-error" role="alert" data-settings-handle-error>{{ handleError }}</p>
              <p v-else-if="handleSaved" class="settings-saved" role="status" data-settings-handle-saved>{{ t('settingsHandleSaved') }}</p>
              <p v-else class="settings-hint">{{ t('settingsHandleHint') }}</p>
            </form>

            <div v-if="handlesEnabled" class="settings-tg-bot" data-settings-tg-bot>
              <div class="settings-tg-bot-row">
                <label class="settings-tg-toggle-label">
                  <input
                    type="checkbox"
                    role="switch"
                    class="settings-tg-switch"
                    :checked="tgBotEnabled"
                    :aria-checked="tgBotEnabled"
                    :disabled="tgBotBusy"
                    data-settings-tg-toggle
                    @change="onToggleTelegramBot(($event.target as HTMLInputElement).checked)"
                  />
                  <span>{{ t('settingsTelegramBotTitle') }}</span>
                </label>
                <button
                  type="button"
                  class="settings-tg-configure"
                  :aria-expanded="tgBotConfigOpen"
                  data-settings-tg-configure
                  @click="tgBotConfigOpen = !tgBotConfigOpen"
                >
                  <span>{{ t('settingsTelegramBotConfigure') }}</span>
                  <ChevronRight :size="14" class="settings-tg-chevron" :class="{ 'is-open': tgBotConfigOpen }" aria-hidden="true" />
                </button>
              </div>

              <div v-if="tgBotConfigOpen" class="settings-tg-bot-panel" data-settings-tg-panel>
                <p class="settings-hint">
                  <span v-if="tgUsername">@{{ tgUsername }} · </span>
                  <span>{{ tgBotLinked ? t('settingsTelegramBotLinked') : t('settingsTelegramBotNotLinked') }}</span>
                </p>
                <div class="settings-tg-bot-actions">
                  <button
                    type="button"
                    class="btn-primary btn-sm"
                    :disabled="tgBotBusy"
                    data-settings-tg-connect
                    @click="connectTelegramBot"
                  >{{ t('settingsTelegramBotConnect') }}</button>
                </div>
                <p v-if="tgDeepLinkHint" class="settings-hint" role="status" data-settings-tg-link-hint>{{ tgDeepLinkHint }}</p>
                <p v-if="tgBotError" class="settings-inline-error" role="alert">{{ tgBotError }}</p>
              </div>
            </div>

            <TelegramAuth mode="link" />
          </UiCard>
          <UiCard as="section" class="settings-card">
            <h2>{{ t('settingsAppearance') }}</h2>
            <div class="settings-row">
              <span class="settings-row-label">{{ t('theme') }}</span>
              <ThemeSelector class="settings-theme" />
            </div>
            <div v-if="multiThemesEnabled" class="settings-palette-block" data-settings-palettes>
              <span class="settings-row-label">{{ t('themePalette') }}</span>
              <ThemePalettePicker variant="cards" />
            </div>
            <div class="settings-row">
              <span class="settings-row-label">{{ t('settingsLanguage') }}</span>
              <div class="settings-segments" role="radiogroup" :aria-label="t('settingsLanguage')">
                <button
                  v-for="option in LANGUAGES"
                  :key="option.value"
                  type="button"
                  role="radio"
                  :aria-checked="locale === option.value"
                  :class="{ active: locale === option.value }"
                  :data-settings-language="option.value"
                  @click="setLocale(option.value)"
                >{{ option.label }}</button>
              </div>
            </div>
          </UiCard>
          <UiCard
            as="section"
            v-if="isHubOverrideAllowed()"
            class="settings-card"
            data-settings-hub
          >
            <h2>Хаб (отладка)</h2>
            <HubOverrideField />
          </UiCard>
        </template>

        <template v-else-if="section === 'plan'">
          <PlanSettingsPanel />
        </template>

        <template v-else-if="section === 'tags'">
          <section class="settings-intro">
            <h2>{{ t('settingsTags') }}</h2>
            <p>{{ t('settingsTagsLead') }}</p>
          </section>
          <TagsSettingsPanel />
        </template>

        <template v-else-if="section === 'contacts'">
          <!-- The panel draws its own heading: the "add" button sits beside it. -->
          <ContactsSettingsPanel />
        </template>

        <template v-else-if="section === 'devices'">
          <section class="settings-intro">
            <h2>{{ t('cupTitle') }}</h2>
            <p>{{ t('cupSubtitle') }}</p>
          </section>
          <DriveDevicesView embedded />
        </template>

        <template v-else-if="section === 'mcp'">
          <section class="settings-intro">
            <h2>{{ t('mcpTokensTitle') }}</h2>
            <p>{{ t('mcpTokensLead') }}</p>
          </section>
          <McpTokensPanel />
        </template>

        <template v-else>
          <section class="settings-intro">
            <h2>{{ t('settingsHtmlGeneration') }}</h2>
            <p>{{ t('settingsHtmlLead') }}</p>
          </section>
          <UiCard as="form" class="settings-card" data-settings-html @submit.prevent="saveHtml">
            <label class="settings-field">
              <span class="settings-row-label">{{ t('settingsModel') }}</span>
              <input v-model.trim="model" class="dashboard-modal-input" placeholder="openai/gpt-4.1-mini" />
            </label>
            <label class="settings-field">
              <span class="settings-row-label">{{ t('settingsOpenRouterKey') }}</span>
              <input
                v-model.trim="openRouterKey"
                class="dashboard-modal-input"
                type="password"
                autocomplete="off"
                :placeholder="hasOpenRouterKey ? t('settingsKeySaved') : 'sk-or-...'"
              />
            </label>
            <div class="settings-actions">
              <span v-if="saved" class="settings-saved" role="status">{{ t('settingsSaved') }}</span>
              <button type="submit" class="btn-primary" :disabled="saving">{{ t('settingsSave') }}</button>
            </div>
          </UiCard>
        </template>
          </div>
        </Transition>
      </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch, type Component } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ArrowLeft, ChevronRight, Contact, CreditCard, FileCode2, KeyRound, MonitorSmartphone, SlidersHorizontal, Tags } from '@lucide/vue';
import DriveDevicesView from './DriveDevicesView.vue';
import TelegramAuth from '../components/TelegramAuth.vue';
import AccountMenu from '../components/AccountMenu.vue';
import NotificationBell from '../components/notifications/NotificationBell.vue';
import ThemePalettePicker from '../components/ThemePalettePicker.vue';
import ThemeSelector from '../components/ThemeSelector.vue';
import HubOverrideField from '../components/HubOverrideField.vue';
import McpTokensPanel from '../components/settings/McpTokensPanel.vue';
import PlanSettingsPanel from '../components/settings/PlanSettingsPanel.vue';
import TagsSettingsPanel from '../components/settings/TagsSettingsPanel.vue';
import ContactsSettingsPanel from '../components/settings/ContactsSettingsPanel.vue';
import UiCard from '../components/ui/UiCard.vue';
import { ApiError, getCurrentUser, htmlDocuments } from '../api/client';
import { notificationsApi } from '../api/notifications';
import { isHubOverrideAllowed } from '../api/hubOverride';
import { useI18n, type UiLocale } from '../composables/useI18n';
import { useHorizontalTabSwipe, type HorizontalTabSwipeDirection } from '../composables/useHorizontalTabSwipe';
import { formatDisplayName, isSafeTelegramDeepLink, normalizeHandleTag, visibleEmail } from '../notifications/handleDisplay';
import { isNotificationsAndHandlesEnabled } from '../notifications/notificationsFlag';
import { isMultiThemesEnabled } from '../theme/flag';

type SectionKey = 'general' | 'plan' | 'tags' | 'contacts' | 'devices' | 'mcp' | 'html';
type MessageKey = Parameters<ReturnType<typeof useI18n>['t']>[0];

/** `short`: the label on a phone, where the three share one pill. */
const SECTIONS: { key: SectionKey; label: MessageKey; short?: string; icon: Component }[] = [
  { key: 'general', label: 'settingsGeneral', icon: SlidersHorizontal },
  { key: 'plan', label: 'settingsPlan', icon: CreditCard },
  { key: 'tags', label: 'settingsTags', icon: Tags },
  { key: 'contacts', label: 'settingsContacts', icon: Contact },
  { key: 'devices', label: 'cupTitle', short: 'Q Control', icon: MonitorSmartphone },
  { key: 'mcp', label: 'mcpTokensTitle', short: 'MCP', icon: KeyRound },
  { key: 'html', label: 'settingsHtmlGeneration', short: 'HTML', icon: FileCode2 },
];
const LANGUAGES: { value: UiLocale; label: string }[] = [
  { value: 'ru', label: 'Русский' },
  { value: 'en', label: 'English' },
];

const { t, locale, setLocale } = useI18n();
const multiThemesEnabled = computed(() => isMultiThemesEnabled());
const handlesEnabled = computed(() => isNotificationsAndHandlesEnabled());
const route = useRoute();
const router = useRouter();

const sectionKeys = SECTIONS.map((item) => item.key);
const settingsPageRef = ref<HTMLElement | null>(null);
const settingsNavRef = ref<HTMLElement | null>(null);
const settingsContentRef = ref<HTMLElement | null>(null);
const tabDirection = ref<HorizontalTabSwipeDirection>('next');

/** The open section lives in ?section=, so /mcp and /html-settings can link straight to theirs. */
const section = computed<SectionKey>(() => {
  const value = route.query.section;
  return value === 'plan' || value === 'tags' || value === 'contacts' || value === 'devices' || value === 'mcp' || value === 'html' ? value : 'general';
});
const select = (key: SectionKey, explicitDirection?: HorizontalTabSwipeDirection) => {
  if (key === section.value) return;
  if (explicitDirection) {
    tabDirection.value = explicitDirection;
  } else {
    const curIdx = sectionKeys.indexOf(section.value);
    const nextIdx = sectionKeys.indexOf(key);
    tabDirection.value = nextIdx >= curIdx ? 'next' : 'prev';
  }
  void router.replace({ query: { ...route.query, section: key === 'general' ? undefined : key } });
};

useHorizontalTabSwipe<SectionKey>({
  container: settingsPageRef,
  tabs: () => sectionKeys,
  activeTab: () => section.value,
  onSelect: (nextKey, direction) => {
    select(nextKey, direction);
  },
});

const user = getCurrentUser() as { name?: string; email?: string } | null;
const savedHandle = ref<string | null>(null);
const handleDraft = ref('');
const handleSaving = ref(false);
const handleSaved = ref(false);
const handleError = ref('');
const tgUsername = ref<string | null>(null);
const tgBotLinked = ref(false);
const tgBotEnabled = ref(false);
const tgBotBusy = ref(false);
const tgBotConfigOpen = ref(false);
const tgBotError = ref('');
const tgDeepLinkHint = ref('');

const HANDLE_RE = /^[a-z0-9_]{3,32}$/;

const userDisplayName = computed(() => {
  if (!handlesEnabled.value) return user?.name || visibleEmail(user?.email) || '—';
  return formatDisplayName(
    { name: user?.name, email: user?.email, handle: savedHandle.value, telegramUsername: tgUsername.value },
    '—',
  );
});
const userSubtitle = computed(() => {
  const mail = visibleEmail(user?.email);
  if (!handlesEnabled.value) return mail && mail !== userDisplayName.value ? mail : null;
  if (mail && mail !== userDisplayName.value) return mail;
  const tag = normalizeHandleTag(savedHandle.value) ?? normalizeHandleTag(tgUsername.value);
  return tag && tag !== userDisplayName.value ? tag : null;
});
const avatarLabel = computed(() => (userDisplayName.value || '?').trim().charAt(0).toUpperCase());

const normalizedDraft = computed(() => handleDraft.value.trim().replace(/^@+/, '').toLowerCase());
const handleDirty = computed(() => (normalizedDraft.value || null) !== (savedHandle.value || null));

async function loadHandleSettings() {
  if (!handlesEnabled.value) return;
  try {
    const info = await notificationsApi.getMyHandle();
    savedHandle.value = info.handle ?? null;
    handleDraft.value = info.handle ?? '';
    tgUsername.value = info.telegramUsername ?? null;
    tgBotLinked.value = Boolean(info.telegramBotLinked);
    tgBotEnabled.value = Boolean(info.telegramBotNotifications);
  } catch {
    // Keep defaults if hub doesn't support handle endpoint yet.
  }
}

async function saveHandle() {
  if (handleSaving.value) return;
  const next = normalizedDraft.value;
  if (next && !HANDLE_RE.test(next)) {
    handleError.value = t('settingsHandleInvalid');
    return;
  }
  handleSaving.value = true;
  handleError.value = '';
  handleSaved.value = false;
  try {
    const updated = await notificationsApi.updateMyHandle(next || null);
    savedHandle.value = updated.handle ?? null;
    handleDraft.value = updated.handle ?? '';
    handleSaved.value = true;
  } catch (err) {
    if (err instanceof ApiError && (err.status === 409 || /taken|exists/i.test(err.message))) {
      handleError.value = t('settingsHandleTaken');
    } else if (err instanceof ApiError && err.status === 400) {
      handleError.value = t('settingsHandleInvalid');
    } else {
      handleError.value = t('settingsHandleSaveFailed');
    }
  } finally {
    handleSaving.value = false;
  }
}

async function onToggleTelegramBot(enabled: boolean) {
  if (tgBotBusy.value) return;
  tgBotBusy.value = true;
  tgBotError.value = '';
  try {
    const res = await notificationsApi.updateTelegramSettings({ enabled });
    tgBotEnabled.value = Boolean(res.enabled);
    tgBotLinked.value = Boolean(res.linked);
    if (enabled && !res.linked) {
      tgBotConfigOpen.value = true;
    }
  } catch {
    tgBotError.value = t('settingsTelegramBotFailed');
  } finally {
    tgBotBusy.value = false;
  }
}

async function connectTelegramBot() {
  if (tgBotBusy.value) return;
  tgBotBusy.value = true;
  tgBotError.value = '';
  tgDeepLinkHint.value = '';
  try {
    const res = await notificationsApi.createTelegramLinkToken();
    if (isSafeTelegramDeepLink(res.deepLink)) {
      window.open(res.deepLink!, '_blank', 'noopener,noreferrer');
      tgDeepLinkHint.value = t('settingsTelegramBotOpenHint');
    } else {
      tgBotError.value = t('settingsTelegramBotFailed');
    }
  } catch {
    tgBotError.value = t('settingsTelegramBotFailed');
  } finally {
    tgBotBusy.value = false;
  }
}

onMounted(() => {
  void loadHandleSettings();
});

const model = ref('');
const openRouterKey = ref('');
const hasOpenRouterKey = ref(false);
const saving = ref(false);
const saved = ref(false);
let htmlLoaded = false;

async function loadHtml() {
  const settings = await htmlDocuments.settings();
  model.value = settings.model;
  hasOpenRouterKey.value = settings.hasOpenRouterKey;
  htmlLoaded = true;
}

async function saveHtml() {
  saving.value = true;
  try {
    await htmlDocuments.updateSettings({ model: model.value, openRouterKey: openRouterKey.value || undefined });
    openRouterKey.value = '';
    saved.value = true;
    await loadHtml();
  } finally {
    saving.value = false;
  }
}

watch(section, (value) => {
  saved.value = false;
  if (value === 'html' && !htmlLoaded) void loadHtml().catch(() => undefined);
  void nextTick(() => {
    const activePill = settingsNavRef.value?.querySelector<HTMLElement>(`[data-settings-section="${value}"]`);
    activePill?.scrollIntoView?.({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  });
}, { immediate: true });
</script>

<style scoped>
/* Its own scroll container: the canvas's phone rule sets html, body
   { overflow: hidden }, which kept a long page at its first screen. */
.settings-page {
  height: 100vh;
  height: 100dvh;
  overflow-y: auto;
  overflow-x: hidden;
  padding-bottom: max(24px, env(safe-area-inset-bottom, 0px));
  color: var(--ui-text);
}
.settings-topbar {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px max(16px, env(safe-area-inset-right, 0px)) 10px max(16px, env(safe-area-inset-left, 0px));
  padding-top: max(12px, env(safe-area-inset-top, 0px));
  padding-top: max(12px, calc(10px + max(var(--sat, 0px), env(safe-area-inset-top, 0px))));
  background: var(--ui-glass-tint), color-mix(in srgb, var(--ui-page) 88%, transparent);
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.2);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.2);
  border-bottom: 1px solid var(--ui-glass-border);
}
.settings-topbar h1 { flex: 1; margin: 0; font-size: 18px; }
.settings-back { width: 38px; height: 38px; display: inline-grid; place-items: center; padding: 0; border-radius: 999px; }
.settings-layout {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr);
  gap: 24px;
  width: min(1040px, 100%);
  margin: 0 auto;
  padding: 24px 16px 48px;
}
.settings-nav {
  position: sticky;
  top: 82px;
  align-self: start;
  display: grid;
  gap: 4px;
  padding: 8px;
  border: 1px solid var(--ui-glass-border);
  border-radius: 20px;
}
.settings-nav-item {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 42px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 14px;
  background: transparent;
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 14px;
  text-align: left;
  cursor: pointer;
}
.settings-nav-item:hover:not(.active) { background: var(--ui-glass-btn-hover); color: var(--ui-text); }
.settings-nav-item.active {
  border-color: var(--ui-glass-accent-border);
  background: linear-gradient(160deg, rgba(255, 255, 255, 0.14), rgba(255, 255, 255, 0.02)), var(--ui-glass-accent-bg);
  box-shadow: inset 0 1px 0 var(--ui-glass-highlight), var(--ui-glass-accent-glow);
  color: var(--ui-glass-accent-text);
}
.settings-nav-short { display: none; }
.settings-content { display: grid; gap: 16px; align-content: start; min-width: 0; }
.settings-panel { display: grid; gap: 16px; align-content: start; min-width: 0; }
.settings-tab-next-enter-active,
.settings-tab-next-leave-active,
.settings-tab-prev-enter-active,
.settings-tab-prev-leave-active {
  transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform, opacity;
}
.settings-tab-next-enter-from,
.settings-tab-prev-leave-to {
  opacity: 0;
  transform: translate3d(18px, 0, 0);
}
.settings-tab-next-leave-to,
.settings-tab-prev-enter-from {
  opacity: 0;
  transform: translate3d(-18px, 0, 0);
}
@media (prefers-reduced-motion: reduce) {
  .settings-tab-next-enter-active,
  .settings-tab-next-leave-active,
  .settings-tab-prev-enter-active,
  .settings-tab-prev-leave-active {
    transition: none;
  }
}
.settings-intro h2 { margin: 0 0 4px; font-size: 22px; }
.settings-intro p { margin: 0; max-width: 640px; color: var(--ui-text-secondary); line-height: 1.5; }
.settings-card h2 { margin: 0; font-size: 16px; }
.settings-account-row { display: flex; align-items: center; gap: 14px; min-width: 0; }
.settings-avatar {
  flex: none;
  width: 48px;
  height: 48px;
  display: grid;
  place-items: center;
  border: 1px solid var(--ui-glass-accent-border);
  border-radius: 999px;
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  font-size: 20px;
  font-weight: 700;
}
.settings-account-text { display: grid; gap: 2px; min-width: 0; }
.settings-account-text strong, .settings-account-text span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.settings-account-text span { color: var(--ui-text-secondary); font-size: 13px; }
.settings-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; }
.settings-row-label { font-size: 11px; font-weight: 600; color: var(--ui-text-secondary); text-transform: uppercase; letter-spacing: 0.05em; }
.settings-field { display: grid; gap: 6px; }
.settings-segments,
.settings-theme {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--ui-glass-border);
  border-radius: 999px;
  background: var(--ui-glass-btn-bg);
  box-shadow: inset 0 1px 0 var(--ui-glass-highlight);
}
.settings-segments button,
.settings-theme :deep(.theme-selector-option) {
  min-height: 34px;
  padding: 0 14px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: transparent;
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.settings-segments button:hover:not(.active),
.settings-theme :deep(.theme-selector-option:hover:not(.active)) { background: var(--ui-glass-btn-hover); }
.settings-segments button.active,
.settings-theme :deep(.theme-selector-option.active) {
  border-color: var(--ui-glass-accent-border);
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  box-shadow: var(--ui-glass-accent-glow);
}
.settings-actions { display: flex; align-items: center; justify-content: flex-end; gap: 12px; }
.settings-saved { color: var(--ui-glass-accent-text); font-size: 13px; margin: 0; }
.settings-hint { margin: 0; color: var(--ui-text-muted); font-size: 12.5px; line-height: 1.45; }
.settings-inline-error { margin: 0; color: var(--ui-danger-foreground); font-size: 12.5px; }
.settings-handle-block {
  display: grid;
  gap: 6px;
  padding-top: 10px;
  border-top: 1px solid var(--ui-card-border, var(--ui-border));
}
.settings-handle-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.settings-handle-row .btn-primary,
.settings-tg-bot-actions .btn-primary {
  width: auto;
  flex: none;
  white-space: nowrap;
}
.settings-handle-input-wrap {
  flex: 1 1 160px;
  min-width: 160px;
  display: flex;
  align-items: center;
  gap: 4px;
  height: 36px;
  padding: 0 11px;
  border-radius: 10px;
  border: 1px solid var(--ui-border);
  background: var(--ui-surface-subtle);
}
.settings-handle-input-wrap:focus-within {
  border-color: var(--ui-glass-accent-border);
  outline: 2px solid color-mix(in srgb, var(--ui-focus) 32%, transparent);
}
.settings-handle-at {
  color: var(--ui-text-muted);
  font-weight: 600;
  user-select: none;
}
.settings-handle-input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  font-size: 13.5px;
  outline: none;
}
.settings-tg-bot {
  display: grid;
  gap: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--ui-card-border, var(--ui-border));
}
.settings-tg-bot-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.settings-tg-toggle-label {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ui-text);
  cursor: pointer;
}
.settings-tg-switch {
  width: 16px;
  height: 16px;
  accent-color: var(--ui-brand);
  cursor: pointer;
}
.settings-tg-configure {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 0;
  background: transparent;
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  padding: 4px 8px;
  border-radius: 8px;
  cursor: pointer;
}
.settings-tg-configure:hover {
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
}
.settings-tg-chevron {
  transition: transform 180ms cubic-bezier(0.23, 1, 0.32, 1);
}
.settings-tg-chevron.is-open {
  transform: rotate(90deg);
}
.settings-tg-bot-panel {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--ui-card-border, var(--ui-border));
  background: var(--ui-surface-subtle);
}
.settings-tg-bot-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

@media (max-width: 760px) {
  .settings-back { min-width: 44px; min-height: 44px; }
  .settings-account :deep(.account-menu-trigger) {
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
    padding: 0;
    border-radius: 999px;
    justify-content: center;
  }
  .settings-segments button,
  .settings-theme :deep(.theme-selector-option) { min-height: 44px; }
  .settings-layout { grid-template-columns: minmax(0, 1fr); gap: 16px; padding-top: 14px; min-height: calc(100dvh - 130px); align-content: start; }
  /* The sections become a horizontally scrollable glass pill bar across the top. */
  .settings-nav {
    position: static;
    display: flex;
    min-width: 0;
    max-width: 100%;
    overflow-x: auto;
    gap: 4px;
    padding: 4px;
    border-radius: 999px;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
    scroll-snap-type: x proximity;
  }
  .settings-nav::-webkit-scrollbar { display: none; }
  .settings-nav-item { flex: 0 0 auto; justify-content: center; gap: 6px; min-height: 44px; padding: 0 14px; border-radius: 999px; font-size: 13px; white-space: nowrap; scroll-snap-align: start; }
  .settings-nav-label { display: none; }
  .settings-nav-short { display: inline; white-space: nowrap; }
  .settings-card { padding: 16px; grid-template-columns: minmax(0, 1fr); }
  .settings-row { min-width: 0; }
  .settings-theme { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); width: 100%; max-width: 100%; box-sizing: border-box; }
  .settings-theme :deep(.theme-selector-option) { min-width: 0; padding: 0 8px; }
  .settings-segments { max-width: 100%; box-sizing: border-box; }
  .settings-intro h2 { font-size: 20px; }
  .settings-tg-configure { min-height: 44px; border-radius: 999px; padding: 0 12px; }
  .settings-tg-toggle-label { min-height: 44px; }
  .settings-handle-input-wrap { height: 44px; }
  .settings-handle-input { font-size: 16px; }
  .settings-handle-row .btn-primary,
  .settings-tg-bot-actions .btn-primary,
  .settings-actions .btn-primary { width: auto; min-height: 44px; border-radius: 999px; padding: 0 18px; }
}
@media (pointer: coarse) {
  .settings-account :deep(.account-menu-trigger) {
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
    padding: 0;
    border-radius: 999px;
    justify-content: center;
  }
  .settings-segments button,
  .settings-theme :deep(.theme-selector-option),
  .settings-nav-item,
  .settings-handle-row .btn-primary,
  .settings-tg-bot-actions .btn-primary,
  .settings-actions .btn-primary,
  .settings-tg-configure { min-height: 44px; border-radius: 999px; }
}
</style>
