<template>
  <div class="settings-page">
    <header class="settings-topbar">
      <router-link :to="{ name: 'dashboard' }" class="btn-ghost settings-back" :aria-label="t('back')" :title="t('back')" data-settings-back>
        <ArrowLeft :size="18" aria-hidden="true" />
      </router-link>
      <h1>{{ t('settings') }}</h1>
      <AccountMenu glass :show-plugins="false" class="settings-account" />
    </header>

    <div class="settings-layout">
      <nav class="settings-nav" :aria-label="t('settings')">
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

      <main class="settings-content">
        <template v-if="section === 'general'">
          <UiCard as="section" class="settings-card" data-settings-account>
            <h2>{{ t('settingsAccount') }}</h2>
            <div class="settings-account-row">
              <span class="settings-avatar" aria-hidden="true">{{ avatarLabel }}</span>
              <div class="settings-account-text">
                <strong>{{ user?.name || user?.email || '—' }}</strong>
                <span v-if="user?.email && user.email !== user?.name">{{ user.email }}</span>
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
      </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch, type Component } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ArrowLeft, Contact, CreditCard, FileCode2, KeyRound, MonitorSmartphone, SlidersHorizontal, Tags } from '@lucide/vue';
import DriveDevicesView from './DriveDevicesView.vue';
import TelegramAuth from '../components/TelegramAuth.vue';
import AccountMenu from '../components/AccountMenu.vue';
import ThemePalettePicker from '../components/ThemePalettePicker.vue';
import ThemeSelector from '../components/ThemeSelector.vue';
import HubOverrideField from '../components/HubOverrideField.vue';
import McpTokensPanel from '../components/settings/McpTokensPanel.vue';
import PlanSettingsPanel from '../components/settings/PlanSettingsPanel.vue';
import TagsSettingsPanel from '../components/settings/TagsSettingsPanel.vue';
import ContactsSettingsPanel from '../components/settings/ContactsSettingsPanel.vue';
import UiCard from '../components/ui/UiCard.vue';
import { getCurrentUser, htmlDocuments } from '../api/client';
import { isHubOverrideAllowed } from '../api/hubOverride';
import { useI18n, type UiLocale } from '../composables/useI18n';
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
const route = useRoute();
const router = useRouter();

/** The open section lives in ?section=, so /mcp and /html-settings can link straight to theirs. */
const section = computed<SectionKey>(() => {
  const value = route.query.section;
  return value === 'plan' || value === 'tags' || value === 'contacts' || value === 'devices' || value === 'mcp' || value === 'html' ? value : 'general';
});
const select = (key: SectionKey) => {
  void router.replace({ query: { ...route.query, section: key === 'general' ? undefined : key } });
};

const user = getCurrentUser() as { name?: string; email?: string } | null;
const avatarLabel = computed(() => (user?.name || user?.email || '?').trim().charAt(0).toUpperCase());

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
.settings-saved { color: var(--ui-glass-accent-text); font-size: 13px; }

@media (max-width: 760px) {
  .settings-back { min-width: 44px; min-height: 44px; }
  .settings-segments button,
  .settings-theme :deep(.theme-selector-option) { min-height: 44px; }
  .settings-layout { grid-template-columns: minmax(0, 1fr); gap: 16px; padding-top: 14px; }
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
}
@media (pointer: coarse) {
  .settings-segments button,
  .settings-theme :deep(.theme-selector-option) { min-height: 44px; }
}
</style>
