<template>
  <Teleport to="body" :disabled="teleportDisabled">
    <div
      v-if="open"
      class="usp-backdrop"
      @click="handleClose"
    ></div>
    <section
      v-if="open"
      ref="panelEl"
      class="usp-panel"
      role="dialog"
      aria-modal="true"
      :aria-label="dialogAriaLabel"
      data-testid="unified-share-panel"
      tabindex="-1"
      @keydown.esc.stop.prevent="handleEscape"
      @click.stop
    >
      <div class="usp-grabber" aria-hidden="true"></div>

      <header class="usp-header">
        <div class="usp-header-title">
          <span class="usp-target-icon" aria-hidden="true">
            <component :is="targetIcon" :size="18" />
          </span>
          <div class="usp-header-text">
            <h2 class="usp-title">{{ resolvedTitle }}</h2>
            <span v-if="showAutoSyncBadge" class="usp-sync-badge" data-testid="usp-auto-sync-badge">
              <RefreshCw :size="12" aria-hidden="true" />
              {{ t('shareAutoSyncBadge') }}
            </span>
          </div>
        </div>
        <button
          type="button"
          class="usp-close-btn"
          :aria-label="t('close')"
          data-testid="usp-close-btn"
          @click="handleClose"
        >
          <X :size="18" aria-hidden="true" />
        </button>
      </header>

      <div class="usp-body">
        <div v-if="loading" class="usp-loading" data-testid="usp-loading" aria-busy="true">
          <div class="usp-skeleton usp-skeleton-lg"></div>
          <div class="usp-skeleton usp-skeleton-md"></div>
          <div class="usp-skeleton usp-skeleton-lg"></div>
        </div>

        <div v-else-if="loadError" class="usp-error-box" role="alert" data-testid="usp-load-error">
          <p>{{ loadError }}</p>
          <button type="button" class="usp-btn-secondary" @click="loadState">{{ t('retry') }}</button>
        </div>

        <template v-else-if="state">
          <p v-if="actionError" class="usp-inline-error" role="alert" data-testid="usp-action-error">
            {{ actionError }}
          </p>

          <!-- Native Yandex Disk section -->
          <div v-if="state.capabilities.canNativeYandex" class="usp-card usp-yandex-card" data-testid="usp-yandex-native-card">
            <div class="usp-card-head">
              <div class="usp-section-title">
                <Cloud :size="15" aria-hidden="true" />
                <span>{{ t('shareYandexNativeTitle') }}</span>
              </div>
              <span
                class="usp-status-pill"
                :class="state.nativePubUrl ? 'usp-status-pill--active' : 'usp-status-pill--muted'"
                data-testid="usp-yandex-native-status"
              >
                {{ state.nativePubUrl ? t('shareYandexNativeOpenStatus') : t('shareYandexNativeClosedStatus') }}
              </span>
            </div>

            <template v-if="state.nativePubUrl">
              <button
                type="button"
                class="usp-link-copy-row"
                :class="{ 'usp-link-copy-row--copied': copiedTarget === 'yandex' }"
                :aria-label="t('copyLink')"
                data-testid="usp-yandex-copy-btn"
                @click="copyUrl(state.nativePubUrl, 'yandex')"
              >
                <Link2 :size="15" class="usp-link-icon" aria-hidden="true" />
                <span class="usp-link-url" :title="state.nativePubUrl">{{ state.nativePubUrl }}</span>
                <span v-if="copiedTarget === 'yandex'" class="usp-copied-tag">
                  <Check :size="14" aria-hidden="true" />
                  {{ t('copied') }}
                </span>
                <Copy v-else :size="15" class="usp-copy-icon" aria-hidden="true" />
              </button>

              <div class="usp-row-actions">
                <button
                  type="button"
                  class="usp-btn-danger-ghost"
                  :disabled="busy"
                  data-testid="usp-yandex-unpublish-btn"
                  @click="unpublishYandex"
                >
                  <Unlink :size="14" aria-hidden="true" />
                  <span>{{ t('shareYandexNativeUnpublish') }}</span>
                </button>
              </div>
            </template>

            <div v-else class="usp-row-actions">
              <button
                type="button"
                class="usp-btn-primary"
                :disabled="busy"
                data-testid="usp-yandex-publish-btn"
                @click="publishYandex"
              >
                <Globe :size="15" aria-hidden="true" />
                <span>{{ t('shareYandexNativePublish') }}</span>
              </button>
            </div>
          </div>

          <!-- Q Space Link Access -->
          <div class="usp-card" data-testid="usp-link-section">
            <div class="usp-section-title">
              <Link2 :size="15" aria-hidden="true" />
              <span>{{ state.capabilities.canNativeYandex ? t('shareYandexQspaceTitle') : t('shareLinkAccessTitle') }}</span>
            </div>

            <div
              v-if="state.capabilities.canNativeYandex"
              class="usp-notice"
              data-testid="usp-yandex-qspace-notice"
            >
              <AlertCircle :size="15" aria-hidden="true" />
              <span>{{ t('shareYandexQspaceNotice') }}</span>
            </div>

            <div class="usp-field-group" role="radiogroup" :aria-label="t('shareLinkModeLabel')">
              <label
                class="usp-radio-option"
                :class="{ 'usp-radio-option--active': linkMode === 'public' }"
                data-testid="usp-mode-public"
              >
                <input
                  type="radio"
                  name="usp-link-mode"
                  value="public"
                  :checked="linkMode === 'public'"
                  :disabled="busy"
                  @change="setLinkMode('public')"
                />
                <Globe :size="15" aria-hidden="true" />
                <span>{{ t('shareLinkModePublic') }}</span>
              </label>

              <label
                class="usp-radio-option"
                :class="{ 'usp-radio-option--active': linkMode === 'auth' }"
                data-testid="usp-mode-auth"
              >
                <input
                  type="radio"
                  name="usp-link-mode"
                  value="auth"
                  :checked="linkMode === 'auth'"
                  :disabled="busy"
                  @change="setLinkMode('auth')"
                />
                <UserCheck :size="15" aria-hidden="true" />
                <span>{{ t('shareLinkModeAuth') }}</span>
              </label>

              <label
                class="usp-radio-option"
                :class="{ 'usp-radio-option--active': linkMode === 'off' }"
                data-testid="usp-mode-off"
              >
                <input
                  type="radio"
                  name="usp-link-mode"
                  value="off"
                  :checked="linkMode === 'off'"
                  :disabled="busy"
                  @change="setLinkMode('off')"
                />
                <Lock :size="15" aria-hidden="true" />
                <span>{{ t('shareLinkModeInvitedOnly') }}</span>
              </label>
            </div>

            <template v-if="state.link">
              <button
                type="button"
                class="usp-link-copy-row"
                :class="{ 'usp-link-copy-row--copied': copiedTarget === 'qspace' }"
                :aria-label="t('copyLink')"
                data-testid="usp-copy-link-btn"
                @click="copyUrl(primaryShareUrl, 'qspace')"
              >
                <Link2 :size="15" class="usp-link-icon" aria-hidden="true" />
                <span class="usp-link-url" :title="primaryShareUrl">{{ primaryShareUrl }}</span>
                <span v-if="copiedTarget === 'qspace'" class="usp-copied-tag">
                  <Check :size="14" aria-hidden="true" />
                  {{ t('copied') }}
                </span>
                <Copy v-else :size="15" class="usp-copy-icon" aria-hidden="true" />
              </button>

              <div class="usp-controls-grid">
                <div v-if="state.capabilities.canEditLink" class="usp-field" data-testid="usp-link-role-field">
                  <label for="usp-link-role" class="usp-label">{{ t('shareLinkRoleLabel') }}</label>
                  <select
                    id="usp-link-role"
                    class="usp-select"
                    :value="state.link.role"
                    :disabled="busy"
                    data-testid="usp-link-role-select"
                    @change="onChangeLinkRole(($event.target as HTMLSelectElement).value as ShareLinkRole)"
                  >
                    <option value="viewer">{{ t('shareRoleViewer') }}</option>
                    <option value="editor">{{ t('shareRoleEditor') }}</option>
                  </select>
                </div>

                <div class="usp-field" data-testid="usp-expiry-field">
                  <label for="usp-expiry-select" class="usp-label">{{ t('shareExpiryLabel') }}</label>
                  <select
                    id="usp-expiry-select"
                    class="usp-select"
                    :value="expiryPreset"
                    :disabled="busy"
                    data-testid="usp-expiry-select"
                    @change="onChangeExpiry(($event.target as HTMLSelectElement).value)"
                  >
                    <option value="never">{{ t('shareExpiryNever') }}</option>
                    <option value="24h">{{ t('shareExpiry24h') }}</option>
                    <option value="7d">{{ t('shareExpiry7d') }}</option>
                    <option value="30d">{{ t('shareExpiry30d') }}</option>
                    <option v-if="expiryPreset === 'custom' && formattedExpiry" value="custom">
                      {{ t('shareExpiryUntil').replace('{date}', formattedExpiry) }}
                    </option>
                  </select>
                </div>
              </div>

              <!-- Password protection -->
              <div class="usp-subblock" data-testid="usp-password-section">
                <label class="usp-checkbox" for="usp-password-toggle">
                  <input
                    id="usp-password-toggle"
                    type="checkbox"
                    :checked="passwordEditorOpen"
                    :disabled="busy"
                    data-testid="usp-password-toggle"
                    @change="onTogglePassword(($event.target as HTMLInputElement).checked)"
                  />
                  <span>{{ t('sharePasswordToggle') }}</span>
                  <span v-if="state.link.passwordEnabled" class="usp-pill-mini" data-testid="usp-password-set-badge">
                    {{ t('sharePasswordSetHint') }}
                  </span>
                </label>

                <div v-if="passwordEditorOpen" class="usp-password-form">
                  <label for="usp-password-input" class="usp-label">{{ t('sharePasswordLabel') }}</label>
                  <div class="usp-inline-row">
                    <input
                      id="usp-password-input"
                      v-model="passwordDraft"
                      type="password"
                      class="usp-input"
                      :placeholder="t('sharePasswordPlaceholder')"
                      autocomplete="new-password"
                      data-testid="usp-password-input"
                      @keydown.enter.prevent="savePassword"
                    />
                    <button
                      type="button"
                      class="usp-btn-primary"
                      :disabled="busy || !passwordDraft.trim()"
                      data-testid="usp-password-save-btn"
                      @click="savePassword"
                    >
                      {{ t('save') }}
                    </button>
                  </div>
                  <button
                    v-if="state.link.passwordEnabled"
                    type="button"
                    class="usp-btn-text-danger"
                    :disabled="busy"
                    data-testid="usp-password-clear-btn"
                    @click="clearPassword"
                  >
                    {{ t('sharePasswordClear') }}
                  </button>
                </div>
              </div>

              <!-- Show in Public (strictly capabilities.canListInPublic) -->
              <div v-if="state.capabilities.canListInPublic" class="usp-subblock" data-testid="usp-public-listing">
                <label
                  class="usp-checkbox"
                  :class="{ 'usp-checkbox--locked': state.link.publicHidden }"
                  for="usp-list-public-checkbox"
                  @click="state.link.publicHidden && (hiddenNoteVisible = true)"
                >
                  <input
                    id="usp-list-public-checkbox"
                    type="checkbox"
                    :checked="state.link.listedInPublic && !state.link.publicHidden"
                    :disabled="busy || state.link.authRequired || state.link.passwordEnabled || state.link.publicHidden"
                    data-testid="usp-list-public-checkbox"
                    @change="onToggleListedInPublic(($event.target as HTMLInputElement).checked)"
                  />
                  <span>{{ t('showInPublic') }}</span>
                </label>
                <p v-if="state.link.publicHidden && hiddenNoteVisible" class="usp-helper-warn" role="status">
                  {{ t('hiddenByAdmin') }}
                </p>
              </div>

              <!-- Collapsible Custom Slug (strictly capabilities.canCustomSlug, collapsed by default) -->
              <div v-if="state.capabilities.canCustomSlug" class="usp-subblock" data-testid="usp-custom-slug-section">
                <button
                  type="button"
                  class="usp-collapse-trigger"
                  :aria-expanded="slugExpanded"
                  data-testid="usp-slug-toggle"
                  @click="slugExpanded = !slugExpanded"
                >
                  <ChevronRight :size="15" class="usp-chevron" :class="{ 'usp-chevron--open': slugExpanded }" aria-hidden="true" />
                  <span>{{ t('shareCustomSlugToggle') }}</span>
                  <span v-if="state.link.slug" class="usp-slug-preview">{{ effectiveSlugPrefix }}{{ state.link.slug }}</span>
                </button>

                <div v-if="slugExpanded" class="usp-slug-body" data-testid="usp-slug-body">
                  <label for="usp-slug-input" class="usp-label">{{ t('shareCustomSlugLabel') }}</label>
                  <div class="usp-slug-row">
                    <span class="usp-slug-prefix">{{ effectiveSlugPrefix }}</span>
                    <input
                      id="usp-slug-input"
                      v-model="slugDraft"
                      type="text"
                      class="usp-input usp-slug-input"
                      spellcheck="false"
                      autocapitalize="off"
                      autocomplete="off"
                      data-testid="usp-slug-input"
                      @keydown.enter.prevent="saveSlug"
                    />
                    <button
                      type="button"
                      class="usp-btn-primary"
                      :disabled="busy || Boolean(slugFormatError)"
                      data-testid="usp-slug-save-btn"
                      @click="saveSlug"
                    >
                      {{ t('save') }}
                    </button>
                  </div>
                  <p v-if="slugFormatError || slugServerError" class="usp-field-error" role="alert">
                    {{ slugServerError || slugFormatError }}
                  </p>
                  <p v-else class="usp-helper">{{ t('slugHint') }}</p>
                </div>
              </div>

              <!-- Reissue link with inline confirmation -->
              <div class="usp-reissue-area">
                <button
                  v-if="!confirmReissue"
                  type="button"
                  class="usp-btn-secondary usp-reissue-btn"
                  :disabled="busy"
                  data-testid="usp-reissue-btn"
                  @click="confirmReissue = true"
                >
                  <RefreshCw :size="14" aria-hidden="true" />
                  <span>{{ t('shareReissueBtn') }}</span>
                </button>

                <div v-else class="usp-confirm-box" role="alertdialog" :aria-label="t('shareReissueConfirmTitle')" data-testid="usp-reissue-confirm">
                  <p class="usp-confirm-title">{{ t('shareReissueConfirmTitle') }}</p>
                  <p class="usp-confirm-text">{{ t('shareReissueConfirmMessage') }}</p>
                  <div class="usp-confirm-actions">
                    <button
                      type="button"
                      class="usp-btn-danger"
                      :disabled="busy"
                      data-testid="usp-reissue-confirm-btn"
                      @click="reissueCurrentLink"
                    >
                      {{ t('shareReissueBtn') }}
                    </button>
                    <button
                      type="button"
                      class="usp-btn-secondary"
                      :disabled="busy"
                      @click="confirmReissue = false"
                    >
                      {{ t('cancel') }}
                    </button>
                  </div>
                </div>
              </div>
            </template>
          </div>

          <!-- Email Grants (independent from link) -->
          <div class="usp-card" data-testid="usp-grants-section">
            <div class="usp-section-title">
              <Users :size="15" aria-hidden="true" />
              <span>{{ t('shareEmailAccessTitle') }}</span>
            </div>

            <form class="usp-grant-form" novalidate @submit.prevent="inviteGrant">
              <div class="usp-field usp-grant-email-field">
                <label for="usp-grant-email" class="usp-label">{{ t('shareEmailInputLabel') }}</label>
                <ContactEmailInput
                  id="usp-grant-email"
                  v-model.trim="grantEmail"
                  :placeholder="t('email')"
                  :exclude="excludedEmails"
                  data-testid="usp-grant-email"
                />
              </div>

              <div class="usp-grant-row">
                <div class="usp-field usp-grant-role-field">
                  <label for="usp-grant-role" class="usp-label">{{ t('shareEmailRoleLabel') }}</label>
                  <select
                    id="usp-grant-role"
                    v-model="grantRole"
                    class="usp-select"
                    :disabled="busy || state.capabilities.grantRoles.length <= 1"
                    data-testid="usp-grant-role"
                  >
                    <option v-for="r in state.capabilities.grantRoles" :key="r" :value="r">
                      {{ roleLabel(r) }}
                    </option>
                  </select>
                </div>

                <button
                  type="submit"
                  class="usp-btn-primary usp-grant-submit"
                  :disabled="busy || !grantEmail.trim()"
                  data-testid="usp-grant-submit"
                >
                  {{ t('inviteBtn') }}
                </button>
              </div>
            </form>

            <p v-if="!state.grants.length" class="usp-empty-note" data-testid="usp-grants-empty">
              {{ t('shareEmailEmpty') }}
            </p>

            <ul v-else class="usp-grants-list" data-testid="usp-grants-list">
              <li v-for="grant in state.grants" :key="grant.userId" class="usp-grant-item" :data-grant-user="grant.userId">
                <div class="usp-grant-who">
                  <span class="usp-grant-name">{{ grant.name || grant.email }}</span>
                  <span v-if="grant.name" class="usp-grant-email">{{ grant.email }}</span>
                </div>
                <select
                  v-if="state.capabilities.grantRoles.length > 1"
                  class="usp-select usp-grant-item-role"
                  :aria-label="t('shareEmailRoleLabel')"
                  :value="grant.role"
                  :disabled="busy"
                  data-testid="usp-grant-item-role"
                  @change="changeGrantRole(grant.userId, ($event.target as HTMLSelectElement).value as ShareGrantRole)"
                >
                  <option v-for="r in state.capabilities.grantRoles" :key="r" :value="r">
                    {{ roleLabel(r) }}
                  </option>
                </select>
                <span v-else class="usp-grant-role-pill">{{ roleLabel(grant.role) }}</span>
                <button
                  type="button"
                  class="usp-icon-danger-btn"
                  :aria-label="t('delete')"
                  :disabled="busy"
                  data-testid="usp-grant-remove"
                  @click="removeGrant(grant.userId)"
                >
                  <Trash2 :size="15" aria-hidden="true" />
                </button>
              </li>
            </ul>
          </div>
        </template>
      </div>

      <!-- Footer: Save as Album (share_bundle only) -->
      <footer v-if="state && state.capabilities.canSaveAsAlbum" class="usp-footer" data-testid="usp-save-album-footer">
        <button
          v-if="!albumSaveOpen"
          type="button"
          class="usp-btn-secondary usp-save-album-btn"
          :disabled="busy"
          data-testid="usp-save-as-album-btn"
          @click="openSaveAlbum"
        >
          <FolderPlus :size="16" aria-hidden="true" />
          <span>{{ t('shareSaveAsAlbum') }}</span>
        </button>

        <form v-else class="usp-album-form" data-testid="usp-save-album-form" @submit.prevent="confirmSaveAsAlbum">
          <label for="usp-album-name-input" class="usp-label">{{ t('shareSaveAsAlbumTitle') }}</label>
          <div class="usp-inline-row">
            <input
              id="usp-album-name-input"
              v-model.trim="albumNameDraft"
              type="text"
              class="usp-input"
              :placeholder="t('shareSaveAsAlbumPlaceholder')"
              data-testid="usp-album-name-input"
            />
            <button
              type="submit"
              class="usp-btn-primary"
              :disabled="busy || !albumNameDraft.trim()"
              data-testid="usp-album-save-confirm-btn"
            >
              {{ t('save') }}
            </button>
            <button
              type="button"
              class="usp-btn-secondary"
              :disabled="busy"
              @click="albumSaveOpen = false"
            >
              {{ t('cancel') }}
            </button>
          </div>
        </form>
      </footer>
    </section>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { registerBackHandler } from '../composables/useBackHandler';
import {
  AlertCircle,
  Check,
  ChevronRight,
  Cloud,
  Code,
  Copy,
  File,
  FileText,
  Folder,
  FolderPlus,
  Globe,
  Images,
  LayoutGrid,
  Link2,
  Lock,
  RefreshCw,
  Trash2,
  Unlink,
  UserCheck,
  Users,
  X,
} from '@lucide/vue';
import {
  buildFullShareUrl,
  sharesApi,
  type ShareGrantRole,
  type ShareLinkRole,
  type ShareStateDto,
  type ShareTargetType,
} from '../api/shares';
import { spacesApi, type SpaceDetails } from '../api/spaces';
import { useI18n } from '../composables/useI18n';
import { slugFormatIsValid } from '../sharing/slug';
import ContactEmailInput from './ContactEmailInput.vue';

export type UnifiedShareCloseSummary = {
  hasLink: boolean;
  grantCount: number;
  convertedToAlbum: boolean;
  targetId: string;
};

const props = withDefaults(defineProps<{
  open: boolean;
  targetType: ShareTargetType;
  targetId?: string;
  path?: string;
  isDir?: boolean;
  title?: string;
  teleportDisabled?: boolean;
  autoSyncBadge?: boolean;
}>(), {
  targetId: '',
  path: '',
  isDir: false,
  title: '',
  teleportDisabled: false,
  autoSyncBadge: false,
});

const emit = defineEmits<{
  close: [summary: UnifiedShareCloseSummary];
  changed: [state: ShareStateDto];
  'saved-as-album': [space: SpaceDetails];
  feedback: [kind: 'success' | 'error', message: string];
}>();

const { t, locale } = useI18n();

const panelEl = ref<HTMLElement | null>(null);
const state = ref<ShareStateDto | null>(null);
const loading = ref(false);
const loadError = ref('');
const actionError = ref('');
const busy = ref(false);

const copiedTarget = ref<'qspace' | 'yandex' | null>(null);
let copiedTimer: ReturnType<typeof setTimeout> | null = null;

const passwordEditorOpen = ref(false);
const passwordDraft = ref('');
const hiddenNoteVisible = ref(false);
const slugExpanded = ref(false);
const slugDraft = ref('');
const slugServerError = ref('');
const confirmReissue = ref(false);

const grantEmail = ref('');
const grantRole = ref<ShareGrantRole>('viewer');

const albumSaveOpen = ref(false);
const albumNameDraft = ref('');
const convertedToAlbum = ref(false);

let loadSeq = 0;

const targetIcon = computed(() => {
  switch (props.targetType) {
    case 'folder': return Folder;
    case 'text-document': return FileText;
    case 'html-document': return Code;
    case 'canvas':
    case 'interactive-template': return LayoutGrid;
    case 'space': return Images;
    case 'yandex_ref': return Cloud;
    default: return File;
  }
});

const resolvedTitle = computed(() => state.value?.title || props.title || t('sharePanelHeading'));
const dialogAriaLabel = computed(() => `${t('sharePanelHeading')}: ${resolvedTitle.value}`);
const showAutoSyncBadge = computed(() => Boolean(state.value?.autoSyncBadge || props.autoSyncBadge));

const linkMode = computed<'public' | 'auth' | 'off'>(() => {
  const link = state.value?.link;
  if (!link) return 'off';
  return link.authRequired ? 'auth' : 'public';
});

const primaryShareUrl = computed(() => {
  const link = state.value?.link;
  if (!link) return '';
  return buildFullShareUrl(link.url || `/s/${link.token}`);
});

const effectiveSlugPrefix = computed(() => {
  if (state.value?.link?.slugPrefix) return state.value.link.slugPrefix;
  if (props.targetType === 'canvas') return '/canvas/';
  if (props.targetType === 'text-document') return '/docs/';
  if (props.targetType === 'html-document') return '/html/';
  return '/s/';
});

const slugFormatError = computed(() => (slugFormatIsValid(slugDraft.value) ? '' : t('slugInvalidFormat')));

const expiryPreset = computed<'never' | '24h' | '7d' | '30d' | 'custom'>(() => {
  const expiresAt = state.value?.link?.expiresAt;
  if (!expiresAt) return 'never';
  const diffHours = (new Date(expiresAt).getTime() - Date.now()) / (1000 * 60 * 60);
  if (diffHours > 18 && diffHours <= 30) return '24h';
  if (diffHours > 24 * 6 && diffHours <= 24 * 8) return '7d';
  if (diffHours > 24 * 27 && diffHours <= 24 * 32) return '30d';
  return 'custom';
});

const formattedExpiry = computed(() => {
  const expiresAt = state.value?.link?.expiresAt;
  if (!expiresAt) return '';
  try {
    return new Date(expiresAt).toLocaleDateString(locale.value === 'ru' ? 'ru-RU' : 'en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return expiresAt;
  }
});

const excludedEmails = computed(() => (state.value?.grants ?? []).map((g) => g.email).filter(Boolean));

function roleLabel(role: ShareGrantRole | ShareLinkRole): string {
  if (role === 'editor') return t('shareRoleEditor');
  if (role === 'contributor') return t('shareRoleContributor');
  return t('shareRoleViewer');
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function syncLocalFormFromState(next: ShareStateDto) {
  passwordEditorOpen.value = Boolean(next.link?.passwordEnabled);
  passwordDraft.value = '';
  slugDraft.value = next.link?.slug || '';
  slugServerError.value = '';
  hiddenNoteVisible.value = false;
  confirmReissue.value = false;
  const roles = next.capabilities.grantRoles;
  const firstRole = roles[0];
  if (firstRole && !roles.includes(grantRole.value)) {
    grantRole.value = firstRole;
  }
}

async function loadState() {
  if (!props.open) return;
  if (!props.targetId && !props.path) return;
  const seq = ++loadSeq;
  loading.value = true;
  loadError.value = '';
  actionError.value = '';
  try {
    let resolvedTargetId = props.targetId || undefined;
    const resolvedPath = props.path || undefined;
    if (props.targetType === 'yandex_ref' && !resolvedTargetId && resolvedPath) {
      const refRes = await sharesApi.ensureYandexRef(resolvedPath, props.isDir);
      if (seq !== loadSeq) return;
      resolvedTargetId = refRes.id;
    }
    const fetched = await sharesApi.getState({
      targetType: props.targetType,
      ...(resolvedTargetId ? { targetId: resolvedTargetId } : {}),
      ...(resolvedPath ? { path: resolvedPath } : {}),
    });
    if (seq !== loadSeq) return;
    state.value = fetched;
    syncLocalFormFromState(fetched);
  } catch (err) {
    if (seq !== loadSeq) return;
    loadError.value = errorMessage(err, t('shareStateLoadFailed'));
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}

function currentTargetPayload() {
  const s = state.value;
  return {
    targetType: s?.targetType ?? props.targetType,
    ...(s?.targetId || props.targetId ? { targetId: s?.targetId || props.targetId } : {}),
    ...(s?.yandexPath || props.path ? { path: s?.yandexPath || props.path } : {}),
  };
}

async function runMutation(task: () => Promise<void>) {
  busy.value = true;
  actionError.value = '';
  try {
    await task();
    if (state.value) emit('changed', state.value);
  } catch (err) {
    actionError.value = errorMessage(err, t('shareActionFailed'));
  } finally {
    busy.value = false;
  }
}

async function copyUrl(url: string, target: 'qspace' | 'yandex') {
  if (!url) return;
  try {
    await navigator.clipboard?.writeText(url);
  } catch {
    // Clipboard may be unavailable in non-HTTPS or test environments
  }
  copiedTarget.value = target;
  emit('feedback', 'success', t('yandexLinkCopied'));
  if (copiedTimer) clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => {
    copiedTarget.value = null;
  }, 1600);
}

async function publishYandex() {
  const yPath = state.value?.yandexPath || props.path;
  if (!yPath) return;
  await runMutation(async () => {
    const res = await sharesApi.publishYandexNative(yPath, state.value?.isDir ?? props.isDir);
    if (state.value) {
      state.value = {
        ...state.value,
        targetId: res.refId || state.value.targetId,
        nativePubUrl: res.nativePubUrl,
      };
    }
    emit('feedback', 'success', t('shareYandexNativeOpenStatus'));
  });
}

async function unpublishYandex() {
  const yPath = state.value?.yandexPath || props.path;
  if (!yPath) return;
  await runMutation(async () => {
    await sharesApi.unpublishYandexNative(yPath);
    if (state.value) {
      state.value = { ...state.value, nativePubUrl: null };
    }
    emit('feedback', 'success', t('myLinksYandexUnpublished'));
  });
}

async function setLinkMode(mode: 'public' | 'auth' | 'off') {
  if (!state.value || mode === linkMode.value) return;
  await runMutation(async () => {
    if (mode === 'off') {
      if (state.value?.link) {
        await sharesApi.revokeLink(state.value.link.id);
        state.value = { ...state.value, link: null };
        passwordEditorOpen.value = false;
        confirmReissue.value = false;
      }
      return;
    }
    const nextLink = await sharesApi.upsertLink({
      ...currentTargetPayload(),
      authRequired: mode === 'auth',
      ...(mode === 'auth' ? { listedInPublic: false } : {}),
    });
    if (state.value) {
      state.value = { ...state.value, link: nextLink };
      syncLocalFormFromState(state.value);
    }
  });
}

async function onChangeLinkRole(role: ShareLinkRole) {
  if (!state.value?.link || !state.value.capabilities.canEditLink) return;
  await runMutation(async () => {
    const nextLink = await sharesApi.upsertLink({
      ...currentTargetPayload(),
      role,
    });
    if (state.value) state.value = { ...state.value, link: nextLink };
  });
}

async function onChangeExpiry(preset: string) {
  if (!state.value?.link || preset === 'custom') return;
  const now = Date.now();
  let expiresAt: string | null = null;
  if (preset === '24h') expiresAt = new Date(now + 24 * 60 * 60 * 1000).toISOString();
  else if (preset === '7d') expiresAt = new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString();
  else if (preset === '30d') expiresAt = new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString();
  await runMutation(async () => {
    const nextLink = await sharesApi.upsertLink({
      ...currentTargetPayload(),
      expiresAt,
    });
    if (state.value) state.value = { ...state.value, link: nextLink };
  });
}

async function onTogglePassword(enabled: boolean) {
  passwordEditorOpen.value = enabled;
  if (!enabled && state.value?.link?.passwordEnabled) {
    await clearPassword();
  }
}

async function savePassword() {
  const pw = passwordDraft.value.trim();
  if (!pw || !state.value?.link) return;
  await runMutation(async () => {
    const nextLink = await sharesApi.upsertLink({
      ...currentTargetPayload(),
      password: pw,
    });
    if (state.value) state.value = { ...state.value, link: nextLink };
    passwordDraft.value = '';
    passwordEditorOpen.value = true;
    emit('feedback', 'success', t('sharePasswordSaved'));
  });
}

async function clearPassword() {
  if (!state.value?.link) return;
  await runMutation(async () => {
    const nextLink = await sharesApi.upsertLink({
      ...currentTargetPayload(),
      clearPassword: true,
    });
    if (state.value) state.value = { ...state.value, link: nextLink };
    passwordDraft.value = '';
    passwordEditorOpen.value = false;
  });
}

async function onToggleListedInPublic(checked: boolean) {
  if (!state.value?.link || !state.value.capabilities.canListInPublic) return;
  await runMutation(async () => {
    const nextLink = await sharesApi.upsertLink({
      ...currentTargetPayload(),
      listedInPublic: checked,
    });
    if (state.value) state.value = { ...state.value, link: nextLink };
  });
}

async function saveSlug() {
  if (!state.value?.link || !state.value.capabilities.canCustomSlug || slugFormatError.value) return;
  busy.value = true;
  slugServerError.value = '';
  actionError.value = '';
  try {
    const nextLink = await sharesApi.upsertLink({
      ...currentTargetPayload(),
      slug: slugDraft.value.trim() || null,
    });
    if (state.value) {
      state.value = { ...state.value, link: nextLink };
      slugDraft.value = nextLink.slug || '';
      emit('changed', state.value);
    }
  } catch (err) {
    slugServerError.value = errorMessage(err, t('shareActionFailed'));
  } finally {
    busy.value = false;
  }
}

async function reissueCurrentLink() {
  if (!state.value?.link) return;
  await runMutation(async () => {
    const nextLink = await sharesApi.reissueLink(state.value!.link!.id);
    if (state.value) {
      state.value = { ...state.value, link: nextLink };
      confirmReissue.value = false;
    }
    emit('feedback', 'success', t('myLinksReissued'));
  });
}

async function inviteGrant() {
  const email = grantEmail.value.trim();
  if (!email || !state.value) return;
  await runMutation(async () => {
    const created = await sharesApi.addGrant({
      ...currentTargetPayload(),
      email,
      role: grantRole.value,
    });
    if (state.value) {
      const existingIdx = state.value.grants.findIndex((g) => g.userId === created.userId);
      const nextGrants = [...state.value.grants];
      if (existingIdx >= 0) nextGrants[existingIdx] = created;
      else nextGrants.push(created);
      state.value = { ...state.value, grants: nextGrants };
    }
    grantEmail.value = '';
  });
}

async function changeGrantRole(userId: string, role: ShareGrantRole) {
  if (!state.value) return;
  await runMutation(async () => {
    const updated = await sharesApi.updateGrant({
      targetType: state.value!.targetType,
      targetId: state.value!.targetId,
      userId,
      role,
    });
    if (state.value) {
      state.value = {
        ...state.value,
        grants: state.value.grants.map((g) => (g.userId === userId ? updated : g)),
      };
    }
  });
}

async function removeGrant(userId: string) {
  if (!state.value) return;
  await runMutation(async () => {
    await sharesApi.removeGrant({
      targetType: state.value!.targetType,
      targetId: state.value!.targetId,
      userId,
    });
    if (state.value) {
      state.value = {
        ...state.value,
        grants: state.value.grants.filter((g) => g.userId !== userId),
      };
    }
  });
}

function openSaveAlbum() {
  albumNameDraft.value = state.value?.title || props.title || '';
  albumSaveOpen.value = true;
}

async function confirmSaveAsAlbum() {
  const name = albumNameDraft.value.trim();
  if (!name || !state.value) return;
  await runMutation(async () => {
    const updatedSpace = await spacesApi.update(state.value!.targetId, { kind: 'album', name });
    convertedToAlbum.value = true;
    albumSaveOpen.value = false;
    if (state.value) {
      state.value = {
        ...state.value,
        title: updatedSpace.name || name,
        spaceKind: 'album',
        capabilities: {
          ...state.value.capabilities,
          canSaveAsAlbum: false,
        },
      };
    }
    emit('saved-as-album', updatedSpace);
    emit('feedback', 'success', t('myLinksSavedAsAlbum').replace('{name}', updatedSpace.name || name));
  });
}

function handleClose() {
  emit('close', {
    hasLink: Boolean(state.value?.link || state.value?.nativePubUrl),
    grantCount: state.value?.grants.length ?? 0,
    convertedToAlbum: convertedToAlbum.value,
    targetId: state.value?.targetId || props.targetId,
  });
}

function handleEscape() {
  if (confirmReissue.value) {
    confirmReissue.value = false;
    return;
  }
  if (albumSaveOpen.value) {
    albumSaveOpen.value = false;
    return;
  }
  handleClose();
}

const onWindowKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape' && props.open) {
    event.preventDefault();
    event.stopPropagation();
    handleEscape();
  }
};

let unregisterBack: (() => void) | null = null;

watch(
  () => [props.open, props.targetType, props.targetId, props.path] as const,
  ([isOpen]) => {
    if (isOpen) {
      convertedToAlbum.value = false;
      albumSaveOpen.value = false;
      slugExpanded.value = false;
      confirmReissue.value = false;
      window.addEventListener('keydown', onWindowKeydown);
      if (!unregisterBack) {
        unregisterBack = registerBackHandler(() => {
          handleEscape();
          return true;
        });
      }
      void loadState();
      void nextTick(() => {
        panelEl.value?.focus({ preventScroll: true });
      });
    } else {
      window.removeEventListener('keydown', onWindowKeydown);
      unregisterBack?.();
      unregisterBack = null;
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onWindowKeydown);
  unregisterBack?.();
  unregisterBack = null;
  if (copiedTimer) clearTimeout(copiedTimer);
});
</script>

<style scoped>
.usp-backdrop {
  position: fixed;
  inset: 0;
  z-index: 119;
  background: var(--ui-modal-scrim, rgba(6, 10, 8, 0.62));
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

.usp-panel {
  position: fixed;
  top: 12px;
  right: 12px;
  bottom: 12px;
  z-index: 120;
  width: min(440px, calc(100vw - 24px));
  display: flex;
  flex-direction: column;
  border-radius: 16px;
  border: 1px solid var(--ui-modal-border, rgba(255, 255, 255, 0.16));
  background: var(--ui-glass-tint), var(--ui-modal-surface, var(--ui-surface-solid));
  box-shadow: var(--ui-shadow);
  color: var(--ui-text);
  outline: none;
  overflow: hidden;
  transition: transform 0.2s ease, opacity 0.2s ease;
}

.usp-grabber {
  display: none;
}

.usp-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px 12px 18px;
  border-bottom: 1px solid var(--ui-modal-divider, var(--ui-border));
  flex-shrink: 0;
}

.usp-header-title {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.usp-target-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: var(--ui-glass-accent-bg, var(--ui-brand-soft));
  color: var(--ui-glass-accent-text, var(--ui-brand-soft-on));
  flex-shrink: 0;
}

.usp-header-text {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.usp-title {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  line-height: 1.3;
  color: var(--ui-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.usp-sync-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--ui-success-foreground, var(--ui-brand));
  font-weight: 500;
}

.usp-close-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: transparent;
  color: var(--ui-text-secondary);
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.15s ease, color 0.15s ease;
}

.usp-close-btn:hover {
  background: var(--ui-glass-btn-hover, var(--ui-surface-subtle));
  color: var(--ui-text);
}

.usp-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  scrollbar-width: thin;
  scrollbar-color: var(--ui-modal-scrollbar-thumb, rgba(68, 207, 110, 0.36)) transparent;
}

.usp-body::-webkit-scrollbar {
  width: 6px;
}

.usp-body::-webkit-scrollbar-track {
  background: transparent;
}

.usp-body::-webkit-scrollbar-thumb {
  background: var(--ui-modal-scrollbar-thumb, rgba(68, 207, 110, 0.36));
  border-radius: 999px;
}

.usp-body::-webkit-scrollbar-thumb:hover {
  background: var(--ui-modal-scrollbar-thumb-hover, rgba(68, 207, 110, 0.62));
}

.usp-loading {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.usp-skeleton {
  border-radius: 12px;
  background: var(--ui-surface-subtle);
  animation: usp-pulse 1.4s ease-in-out infinite;
}

.usp-skeleton-lg {
  height: 92px;
}

.usp-skeleton-md {
  height: 52px;
}

@keyframes usp-pulse {
  0%, 100% { opacity: 0.55; }
  50% { opacity: 0.9; }
}

.usp-error-box {
  padding: 16px;
  border-radius: 12px;
  border: 1px solid var(--ui-danger);
  background: var(--ui-danger-soft);
  color: var(--ui-danger-foreground);
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: flex-start;
  font-size: 13px;
}

.usp-error-box p {
  margin: 0;
}

.usp-inline-error {
  margin: 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--ui-danger-soft);
  color: var(--ui-danger-foreground);
  font-size: 13px;
  line-height: 1.4;
}

.usp-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px;
  border-radius: 14px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-card-bg, var(--ui-surface));
}

.usp-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.usp-section-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 14px;
  font-weight: 650;
  color: var(--ui-text);
}

.usp-status-pill {
  font-size: 12px;
  font-weight: 600;
  padding: 3px 9px;
  border-radius: 999px;
}

.usp-status-pill--active {
  background: var(--ui-success-soft, var(--ui-brand-soft));
  color: var(--ui-success-foreground, var(--ui-brand-soft-on));
}

.usp-status-pill--muted {
  background: var(--ui-surface-subtle);
  color: var(--ui-text-secondary);
}

.usp-notice {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--ui-info-soft, var(--ui-surface-subtle));
  color: var(--ui-info-foreground, var(--ui-text));
  font-size: 12.5px;
  line-height: 1.45;
}

.usp-notice svg {
  flex-shrink: 0;
  margin-top: 2px;
}

.usp-field-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.usp-radio-option {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 40px;
  padding: 8px 11px;
  border-radius: 10px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-btn-bg, var(--ui-surface-subtle));
  color: var(--ui-text);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.usp-radio-option input {
  accent-color: var(--ui-brand);
  width: 16px;
  height: 16px;
  margin: 0;
  flex-shrink: 0;
}

.usp-radio-option--active {
  border-color: var(--ui-glass-accent-border, var(--ui-brand));
  background: var(--ui-glass-accent-bg, var(--ui-brand-soft));
}

.usp-link-copy-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 42px;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid var(--ui-border);
  background: var(--ui-surface-subtle);
  color: var(--ui-text);
  font-size: 13px;
  cursor: pointer;
  text-align: left;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.usp-link-copy-row:hover {
  border-color: var(--ui-brand);
}

.usp-link-copy-row--copied {
  border-color: var(--ui-success, var(--ui-brand));
  background: var(--ui-success-soft, var(--ui-brand-soft));
}

.usp-link-icon,
.usp-copy-icon {
  color: var(--ui-text-secondary);
  flex-shrink: 0;
}

.usp-link-url {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.usp-copied-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ui-success-foreground, var(--ui-brand));
  flex-shrink: 0;
}

.usp-controls-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px;
}

.usp-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.usp-label {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ui-text-secondary);
}

.usp-input,
.usp-select {
  box-sizing: border-box;
  width: 100%;
  min-height: 38px;
  padding: 7px 10px;
  border-radius: 9px;
  border: 1px solid var(--ui-modal-border, var(--ui-border));
  background-color: var(--ui-surface-subtle);
  color: var(--ui-text);
  font: inherit;
  font-size: 13px;
}

.usp-select {
  color-scheme: dark;
  background-color: var(--ui-surface-solid, #1e2024);
  color: var(--ui-text, #f1f5f9);
}

:global(:root[data-theme='light']) .usp-select {
  color-scheme: light;
  background-color: var(--ui-surface-solid, #ffffff);
  color: var(--ui-text, #172019);
}

.usp-select option,
.usp-select optgroup {
  background-color: var(--ui-surface-solid, #1e2024);
  color: var(--ui-text, #f1f5f9);
}

:global(:root[data-theme='light']) .usp-select option,
:global(:root[data-theme='light']) .usp-select optgroup {
  background-color: var(--ui-surface-solid, #ffffff);
  color: var(--ui-text, #172019);
}

.usp-subblock {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 4px;
  border-top: 1px solid var(--ui-border);
}

.usp-checkbox {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  font-size: 13px;
  color: var(--ui-text);
  cursor: pointer;
}

.usp-checkbox input {
  accent-color: var(--ui-brand);
  width: 16px;
  height: 16px;
  margin: 0;
}

.usp-checkbox--locked {
  opacity: 0.72;
}

.usp-pill-mini {
  margin-left: auto;
  font-size: 11.5px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--ui-success-soft, var(--ui-brand-soft));
  color: var(--ui-success-foreground, var(--ui-brand-soft-on));
}

.usp-password-form,
.usp-slug-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.usp-inline-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.usp-inline-row .usp-input {
  flex: 1;
  min-width: 0;
}

.usp-collapse-trigger {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 36px;
  padding: 4px 2px;
  border: 0;
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  text-align: left;
}

.usp-chevron {
  transition: transform 0.15s ease;
  color: var(--ui-text-secondary);
}

.usp-chevron--open {
  transform: rotate(90deg);
}

.usp-slug-preview {
  margin-left: auto;
  font-size: 12px;
  color: var(--ui-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 180px;
}

.usp-slug-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.usp-slug-prefix {
  font-size: 12.5px;
  color: var(--ui-text-secondary);
  white-space: nowrap;
}

.usp-helper {
  margin: 0;
  font-size: 12px;
  color: var(--ui-text-secondary);
  line-height: 1.4;
}

.usp-helper-warn,
.usp-field-error {
  margin: 0;
  font-size: 12px;
  color: var(--ui-danger-foreground);
  line-height: 1.4;
}

.usp-reissue-area {
  padding-top: 4px;
  border-top: 1px solid var(--ui-border);
}

.usp-confirm-box {
  padding: 12px;
  border-radius: 10px;
  border: 1px solid var(--ui-warning, var(--ui-border));
  background: var(--ui-warning-soft, var(--ui-surface-subtle));
  color: var(--ui-text);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.usp-confirm-title {
  margin: 0;
  font-size: 13px;
  font-weight: 650;
}

.usp-confirm-text {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.4;
  color: var(--ui-text-secondary);
}

.usp-confirm-actions {
  display: flex;
  gap: 8px;
  margin-top: 4px;
  flex-wrap: wrap;
}

.usp-row-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.usp-btn-primary,
.usp-btn-secondary,
.usp-btn-danger,
.usp-btn-danger-ghost,
.usp-btn-text-danger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 38px;
  padding: 0 13px;
  border-radius: 9px;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s ease, opacity 0.15s ease, border-color 0.15s ease;
}

.usp-btn-primary {
  border: 1px solid transparent;
  background: var(--ui-modal-cta-bg, var(--ui-brand));
  color: var(--ui-modal-cta-on, #06180a);
}

.usp-btn-primary:hover:not(:disabled) {
  filter: brightness(1.06);
}

.usp-btn-secondary {
  border: 1px solid var(--ui-modal-border, var(--ui-border));
  background: var(--ui-glass-btn-bg, var(--ui-surface-subtle));
  color: var(--ui-text);
}

.usp-btn-secondary:hover:not(:disabled) {
  background: var(--ui-glass-btn-hover, var(--ui-surface));
}

.usp-btn-danger {
  border: 1px solid var(--ui-danger);
  background: var(--ui-danger);
  color: var(--ui-danger-on, #ffffff);
}

.usp-btn-danger-ghost {
  border: 1px solid var(--ui-danger);
  background: var(--ui-danger-soft);
  color: var(--ui-danger-foreground);
}

.usp-btn-text-danger {
  align-self: flex-start;
  min-height: 32px;
  padding: 0 6px;
  border: 0;
  background: transparent;
  color: var(--ui-danger-foreground);
  font-size: 12.5px;
}

.usp-btn-primary:disabled,
.usp-btn-secondary:disabled,
.usp-btn-danger:disabled,
.usp-btn-danger-ghost:disabled,
.usp-btn-text-danger:disabled,
.usp-icon-danger-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.usp-grant-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.usp-grant-row {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}

.usp-grant-role-field {
  flex: 1;
}

.usp-empty-note {
  margin: 0;
  font-size: 13px;
  color: var(--ui-text-secondary);
}

.usp-grants-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.usp-grant-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--ui-surface-subtle);
  border: 1px solid var(--ui-border);
}

.usp-grant-who {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.usp-grant-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--ui-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.usp-grant-email {
  font-size: 12px;
  color: var(--ui-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.usp-grant-item-role {
  width: auto;
  min-width: 112px;
  min-height: 34px;
  padding: 4px 8px;
  font-size: 12.5px;
}

.usp-grant-role-pill {
  font-size: 12px;
  font-weight: 500;
  color: var(--ui-text-secondary);
  padding: 4px 8px;
  border-radius: 999px;
  background: var(--ui-surface);
}

.usp-icon-danger-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--ui-danger-foreground);
  cursor: pointer;
  flex-shrink: 0;
}

.usp-icon-danger-btn:hover:not(:disabled) {
  background: var(--ui-danger-soft);
}

.usp-footer {
  padding: 12px 16px;
  border-top: 1px solid var(--ui-modal-divider, var(--ui-border));
  background: transparent;
  flex-shrink: 0;
}

.usp-save-album-btn {
  width: 100%;
}

.usp-album-form {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.usp-panel :is(button, input, select, a):focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

@media (max-width: 640px) {
  .usp-panel {
    top: auto;
    right: 0;
    left: 0;
    bottom: 0;
    width: 100%;
    max-height: 88dvh;
    border-radius: 18px 18px 0 0;
    border-bottom: 0;
    padding-bottom: env(safe-area-inset-bottom, 0px);
  }

  .usp-grabber {
    display: block;
    width: 38px;
    height: 4px;
    border-radius: 999px;
    background: var(--ui-border);
    margin: 8px auto 0;
    flex-shrink: 0;
  }

  .usp-close-btn,
  .usp-radio-option,
  .usp-link-copy-row,
  .usp-btn-primary,
  .usp-btn-secondary,
  .usp-btn-danger,
  .usp-btn-danger-ghost,
  .usp-btn-text-danger,
  .usp-collapse-trigger,
  .usp-checkbox,
  .usp-input,
  .usp-select,
  .usp-icon-danger-btn {
    min-height: 44px;
  }

  .usp-close-btn,
  .usp-icon-danger-btn {
    width: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .usp-panel,
  .usp-skeleton,
  .usp-chevron,
  .usp-close-btn,
  .usp-radio-option,
  .usp-link-copy-row,
  .usp-btn-primary,
  .usp-btn-secondary {
    animation: none !important;
    transition: none !important;
  }
}
</style>
