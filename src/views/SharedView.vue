<template>
  <div class="sv-page" data-testid="shared-view">
    <header class="sv-topbar" data-testid="shared-topbar">
      <div class="sv-topbar-left">
        <router-link to="/" class="sv-brand" aria-label="Q Space">
          <span class="sv-brand-dot" aria-hidden="true"></span>
          <span class="sv-brand-name">Q Space</span>
        </router-link>

        <template v-if="unlocked">
          <span class="sv-divider" aria-hidden="true"></span>
          <div class="sv-title-group">
            <component :is="targetIcon" :size="17" class="sv-title-icon" aria-hidden="true" />
            <h1 class="sv-title" :title="unlocked.title">{{ unlocked.title }}</h1>
            <span class="sv-role-pill">
              {{ unlocked.role === 'editor' ? t('sharedPageEditBadge') : t('sharedPageReadOnlyBadge') }}
            </span>
          </div>
        </template>
      </div>

      <div class="sv-topbar-right">
        <div
          v-if="unlocked && canToggleMediaFiles"
          class="sv-view-switch"
          role="group"
          :aria-label="t('sharedPageViewFiles')"
          data-testid="shared-view-toggle"
        >
          <button
            type="button"
            class="sv-switch-btn"
            :class="{ 'sv-switch-btn--active': activeView === 'media' }"
            :aria-pressed="activeView === 'media'"
            data-testid="shared-toggle-media"
            @click="userViewOverride = 'media'"
          >
            <Images :size="15" aria-hidden="true" />
            <span>{{ t('sharedPageViewMedia') }}</span>
          </button>
          <button
            type="button"
            class="sv-switch-btn"
            :class="{ 'sv-switch-btn--active': activeView === 'files' }"
            :aria-pressed="activeView === 'files'"
            data-testid="shared-toggle-files"
            @click="userViewOverride = 'files'"
          >
            <List :size="15" aria-hidden="true" />
            <span>{{ t('sharedPageViewFiles') }}</span>
          </button>
        </div>

        <SaveSharedControl
          v-if="showSave"
          :target="saveTarget"
          :viewer-state="unlocked?.viewerState ?? null"
          variant="share"
        />

        <a
          v-if="unlocked && primaryDownloadUrl && activeView !== 'resource'"
          :href="primaryDownloadUrl"
          download
          class="sv-download-btn"
          :aria-label="t('sharedPageDownload')"
          data-testid="shared-download-btn"
        >
          <Download :size="16" aria-hidden="true" />
          <span>{{ t('sharedPageDownload') }}</span>
        </a>

        <NotificationBell />
        <ThemeMenu />
      </div>
    </header>

    <main class="sv-main">
      <ResourceLoader v-if="loading && !unlocked" data-testid="shared-loading" />
      <!-- Keep the top bar visible while navigating within an opened share. -->
      <section v-else-if="loading" class="sv-skeleton-wrap" data-testid="shared-loading" aria-busy="true">
        <div class="sv-skeleton sv-skeleton-bar"></div>
        <div class="sv-skeleton-grid">
          <div v-for="n in 8" :key="n" class="sv-skeleton sv-skeleton-tile"></div>
        </div>
      </section>

      <!-- 404 Not found / revoked -->
      <section v-else-if="errorKind === 'not_found'" class="sv-center-card" data-testid="shared-not-found">
        <span class="sv-card-icon sv-card-icon--muted" aria-hidden="true">
          <Link2Off :size="28" />
        </span>
        <h2>{{ t('sharedPageNotFoundTitle') }}</h2>
        <p>{{ t('sharedPageNotFoundText') }}</p>
      </section>

      <!-- 410 Expired -->
      <section v-else-if="errorKind === 'expired'" class="sv-center-card" data-testid="shared-expired">
        <span class="sv-card-icon sv-card-icon--warn" aria-hidden="true">
          <Clock :size="28" />
        </span>
        <h2>{{ t('sharedPageExpiredTitle') }}</h2>
        <p>{{ t('sharedPageExpiredText') }}</p>
      </section>

      <!-- Generic / Yandex 502 error -->
      <section v-else-if="errorKind === 'error'" class="sv-center-card" data-testid="shared-error">
        <span class="sv-card-icon sv-card-icon--danger" aria-hidden="true">
          <AlertCircle :size="28" />
        </span>
        <h2>{{ t('sharedPageErrorTitle') }}</h2>
        <p>{{ errorMessage }}</p>
        <button type="button" class="sv-btn-secondary" @click="loadShare()">{{ t('retry') }}</button>
      </section>

      <!-- Locked: Auth required -->
      <section v-else-if="lockedKind === 'auth'" class="sv-center-card" data-testid="shared-locked-auth">
        <span class="sv-card-icon sv-card-icon--brand" aria-hidden="true">
          <UserCheck :size="28" />
        </span>
        <h2>{{ t('sharedPageAuthTitle') }}</h2>
        <p>{{ t('sharedPageAuthText') }}</p>
        <router-link :to="loginRedirectTo" class="sv-btn-primary" data-testid="shared-login-link">
          <LogIn :size="16" aria-hidden="true" />
          <span>{{ t('sharedPageSignInBtn') }}</span>
        </router-link>
      </section>

      <!-- Locked: Password required -->
      <section v-else-if="lockedKind === 'password'" class="sv-center-card" data-testid="shared-locked-password">
        <span class="sv-card-icon sv-card-icon--brand" aria-hidden="true">
          <Lock :size="28" />
        </span>
        <h2>{{ t('sharedPagePasswordTitle') }}</h2>
        <p>{{ t('sharedPagePasswordText') }}</p>
        <form class="sv-password-form" @submit.prevent="submitUnlock">
          <label for="shared-password-input" class="sv-label">{{ t('sharedPagePasswordLabel') }}</label>
          <input
            id="shared-password-input"
            v-model="unlockPassword"
            type="password"
            class="sv-input"
            autocomplete="current-password"
            required
            data-testid="shared-password-input"
          />
          <p v-if="unlockError" class="sv-field-error" role="alert" data-testid="shared-password-error">
            {{ unlockError }}
          </p>
          <button
            type="submit"
            class="sv-btn-primary sv-password-submit"
            :disabled="unlocking || !unlockPassword"
            data-testid="shared-password-submit"
          >
            {{ t('sharedPagePasswordSubmit') }}
          </button>
        </form>
      </section>

      <!-- Unlocked content -->
      <template v-else-if="unlocked">
        <!-- View: Resource -->
        <section v-if="activeView === 'resource'" class="sv-resource-wrap" data-testid="shared-resource-card">
          <div class="sv-resource-card">
            <div class="sv-resource-head">
              <span class="sv-card-icon sv-card-icon--brand" aria-hidden="true">
                <component :is="targetIcon" :size="24" />
              </span>
              <div class="sv-resource-meta">
                <h2>{{ unlocked.resource?.title || unlocked.title }}</h2>
                <span class="sv-resource-type">{{ resourceTypeLabel }}</span>
              </div>
              <router-link
                v-if="resourceOpenRoute"
                :to="resourceOpenRoute"
                class="sv-btn-primary"
                data-testid="shared-open-resource-link"
              >
                <ExternalLink :size="16" aria-hidden="true" />
                <span>{{ t('sharedPageOpenResource') }}</span>
              </router-link>
            </div>

            <iframe
              v-if="unlocked.resource?.type === 'html-document' && unlocked.resource.html"
              :srcdoc="unlocked.resource.html"
              class="sv-html-preview"
              sandbox=""
              :title="unlocked.resource.title || unlocked.title"
            ></iframe>
            <p v-else-if="unlocked.resource?.previewText" class="sv-resource-preview-text">
              {{ unlocked.resource.previewText }}
            </p>
          </div>
        </section>

        <!-- View: Media gallery -->
        <section v-else-if="activeView === 'media'" class="sv-content-wrap">
          <nav
            v-if="unlocked.breadcrumbs && unlocked.breadcrumbs.length > 1"
            class="sv-breadcrumbs"
            :aria-label="t('sharedPageBreadcrumbsAria')"
            data-testid="shared-breadcrumbs"
          >
            <button
              v-for="(crumb, idx) in unlocked.breadcrumbs"
              :key="`${crumb.id || crumb.path || idx}`"
              type="button"
              class="sv-crumb-btn"
              :disabled="idx === unlocked.breadcrumbs.length - 1"
              @click="navigateBreadcrumb(crumb)"
            >
              <span>{{ crumb.name || t('sharedPageRootCrumb') }}</span>
              <ChevronRight v-if="idx < unlocked.breadcrumbs.length - 1" :size="14" aria-hidden="true" />
            </button>
          </nav>

          <div v-if="!mediaItems.length" class="sv-empty-box">
            {{ t('sharedPageEmptyFolder') }}
          </div>

          <div v-else class="sv-media-grid" data-testid="shared-media-grid">
            <button
              v-for="(item, idx) in mediaItems"
              :key="itemKey(item, idx)"
              type="button"
              class="sv-media-tile"
              :aria-label="item.name"
              data-testid="shared-media-item"
              @click="openPreview(item, idx)"
            >
              <img
                v-if="itemPreviewUrl(item)"
                :src="itemPreviewUrl(item)"
                :alt="item.name"
                class="sv-media-img"
                loading="lazy"
                decoding="async"
              />
              <div v-else class="sv-media-fallback">
                <Film v-if="isVideoItem(item)" :size="30" aria-hidden="true" />
                <ImageIcon v-else :size="30" aria-hidden="true" />
              </div>
              <span v-if="isVideoItem(item)" class="sv-video-badge" aria-hidden="true">
                <Play :size="14" />
              </span>
              <span class="sv-media-caption">{{ item.name }}</span>
            </button>
          </div>
        </section>

        <!-- View: Files / Folders / Single File -->
        <section v-else class="sv-content-wrap" data-testid="shared-files-view">
          <nav
            v-if="unlocked.breadcrumbs && unlocked.breadcrumbs.length > 0"
            class="sv-breadcrumbs"
            :aria-label="t('sharedPageBreadcrumbsAria')"
            data-testid="shared-breadcrumbs"
          >
            <button
              v-for="(crumb, idx) in unlocked.breadcrumbs"
              :key="`${crumb.id || crumb.path || idx}`"
              type="button"
              class="sv-crumb-btn"
              :disabled="idx === unlocked.breadcrumbs.length - 1"
              @click="navigateBreadcrumb(crumb)"
            >
              <span>{{ crumb.name || t('sharedPageRootCrumb') }}</span>
              <ChevronRight v-if="idx < unlocked.breadcrumbs.length - 1" :size="14" aria-hidden="true" />
            </button>
          </nav>

          <!-- Single-file share view -->
          <div v-if="singleFileItem" class="sv-single-file" data-testid="shared-single-file">
            <div v-if="isImageItem(singleFileItem) && itemPreviewUrl(singleFileItem)" class="sv-single-media">
              <img :src="itemPreviewUrl(singleFileItem)" :alt="singleFileItem.name" class="sv-single-img" />
            </div>
            <div v-else-if="isVideoItem(singleFileItem) && itemStreamUrl(singleFileItem)" class="sv-single-media">
              <video
                :src="itemStreamUrl(singleFileItem)"
                :poster="itemPreviewUrl(singleFileItem) || undefined"
                controls
                preload="metadata"
                class="sv-single-video"
              >
                {{ t('sharedPageVideoUnsupported') }}
              </video>
            </div>
            <div v-else-if="isPdfItem(singleFileItem) && itemStreamUrl(singleFileItem)" class="sv-single-pdf">
              <iframe :src="itemStreamUrl(singleFileItem)" :title="singleFileItem.name" class="sv-pdf-frame"></iframe>
            </div>
            <div
              v-else-if="isMarkdownPreviewable(singleFileItem) && (singleMarkdownLoading || singleMarkdownHtml !== null)"
              class="sv-single-markdown"
              data-testid="shared-single-markdown"
            >
              <div v-if="singleMarkdownLoading" class="sv-markdown-loading" data-testid="shared-markdown-loading">
                {{ t('sharedPageMarkdownLoading') }}
              </div>
              <article
                v-else-if="singleMarkdownHtml"
                class="sv-markdown-content"
                data-testid="shared-markdown-content"
                v-html="singleMarkdownHtml"
              ></article>
              <div v-else class="sv-markdown-empty">
                {{ t('sharedPageMarkdownEmpty') }}
              </div>
            </div>
            <div class="sv-single-meta">
              <FileText v-if="isMarkdownItem(singleFileItem)" :size="22" aria-hidden="true" />
              <File v-else :size="22" aria-hidden="true" />
              <div class="sv-single-meta-text">
                <strong>{{ singleFileItem.name }}</strong>
                <span v-if="singleFileItem.size !== null && singleFileItem.size !== undefined">
                  {{ formatSize(singleFileItem.size) }}
                </span>
              </div>
              <a :href="itemDownloadUrl(singleFileItem)" download class="sv-btn-primary">
                <Download :size="15" aria-hidden="true" />
                <span>{{ t('sharedPageDownload') }}</span>
              </a>
            </div>
          </div>

          <!-- Multi-item / folder listing -->
          <template v-else>
            <div v-if="!folderEntries.length && !fileEntries.length" class="sv-empty-box">
              {{ t('sharedPageEmptyFolder') }}
            </div>

            <div v-else class="sv-file-list" data-testid="shared-file-list">
              <button
                v-for="(folder, idx) in folderEntries"
                :key="itemKey(folder, idx)"
                type="button"
                class="sv-file-row sv-file-row--folder"
                data-testid="shared-folder-row"
                @click="openFolder(folder)"
              >
                <Folder :size="18" class="sv-row-icon sv-row-icon--folder" aria-hidden="true" />
                <span class="sv-row-name">{{ folder.name }}</span>
                <span class="sv-row-meta">{{ t('driveFolder') }}</span>
                <ChevronRight :size="16" class="sv-row-chevron" aria-hidden="true" />
              </button>

              <div
                v-for="(item, idx) in fileEntries"
                :key="itemKey(item, idx)"
                class="sv-file-row"
                data-testid="shared-file-row"
              >
                <button
                  type="button"
                  class="sv-row-main"
                  @click="onClickFileRow(item, idx)"
                >
                  <Film v-if="isVideoItem(item)" :size="18" class="sv-row-icon" aria-hidden="true" />
                  <ImageIcon v-else-if="isImageItem(item)" :size="18" class="sv-row-icon" aria-hidden="true" />
                  <FileText v-else-if="isResourceItem(item) || isMarkdownItem(item)" :size="18" class="sv-row-icon" aria-hidden="true" />
                  <File v-else :size="18" class="sv-row-icon" aria-hidden="true" />
                  <span class="sv-row-name">{{ item.name }}</span>
                  <span v-if="item.size !== null && item.size !== undefined" class="sv-row-size">
                    {{ formatSize(item.size) }}
                  </span>
                  <span v-if="item.updatedAt" class="sv-row-date">
                    {{ formatDate(item.updatedAt) }}
                  </span>
                </button>
                <a
                  v-if="!isResourceItem(item)"
                  :href="itemDownloadUrl(item)"
                  download
                  class="sv-row-action"
                  :aria-label="`${t('sharedPageDownload')} ${item.name}`"
                  @click.stop
                >
                  <Download :size="16" aria-hidden="true" />
                </a>
                <router-link
                  v-else-if="itemResourceRoute(item)"
                  :to="itemResourceRoute(item)!"
                  class="sv-row-action"
                  :aria-label="`${t('sharedPageOpenResource')} ${item.name}`"
                >
                  <ExternalLink :size="16" aria-hidden="true" />
                </router-link>
              </div>
            </div>
          </template>
        </section>
      </template>
    </main>

    <!-- Lightbox / File Preview Modal -->
    <div
      v-if="previewItem"
      class="sv-lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      :aria-label="previewItem.name"
      data-testid="shared-lightbox"
      @click.self="closePreview"
    >
      <div class="sv-lightbox-header">
        <span class="sv-lightbox-title">{{ previewItem.name }}</span>
        <div class="sv-lightbox-actions">
          <a :href="itemDownloadUrl(previewItem)" download class="sv-btn-secondary">
            <Download :size="15" aria-hidden="true" />
            <span>{{ t('sharedPageDownload') }}</span>
          </a>
          <button
            type="button"
            class="sv-lightbox-close"
            :aria-label="t('sharedPagePreviewClose')"
            data-testid="shared-lightbox-close"
            @click="closePreview"
          >
            <X :size="20" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div class="sv-lightbox-stage">
        <button
          v-if="previewList.length > 1"
          type="button"
          class="sv-lightbox-nav sv-lightbox-prev"
          :aria-label="t('back')"
          @click="stepPreview(-1)"
        >
          <ChevronLeft :size="24" aria-hidden="true" />
        </button>

        <div class="sv-lightbox-body">
          <video
            v-if="isVideoItem(previewItem)"
            :key="itemStreamUrl(previewItem)"
            :src="itemStreamUrl(previewItem)"
            :poster="itemPreviewUrl(previewItem) || undefined"
            controls
            preload="metadata"
            class="sv-lightbox-video"
          >
            {{ t('sharedPageVideoUnsupported') }}
          </video>
          <img
            v-else-if="isImageItem(previewItem)"
            :src="itemStreamUrl(previewItem) || itemPreviewUrl(previewItem)"
            :alt="previewItem.name"
            class="sv-lightbox-img"
          />
          <iframe
            v-else-if="isPdfItem(previewItem)"
            :src="itemStreamUrl(previewItem)"
            :title="previewItem.name"
            class="sv-lightbox-pdf"
          ></iframe>
          <div
            v-else-if="isMarkdownItem(previewItem)"
            class="sv-lightbox-markdown"
            :class="{ 'sv-lightbox-markdown--with-nav': previewList.length > 1 }"
            data-testid="shared-markdown-viewer"
          >
            <div v-if="markdownLoading" class="sv-markdown-loading" data-testid="shared-markdown-loading">
              {{ t('sharedPageMarkdownLoading') }}
            </div>
            <article
              v-else-if="markdownHtml"
              class="sv-markdown-content"
              data-testid="shared-markdown-content"
              v-html="markdownHtml"
            ></article>
            <div v-else class="sv-markdown-empty">
              {{ t('sharedPageMarkdownEmpty') }}
            </div>
          </div>
          <div v-else class="sv-lightbox-generic">
            <File :size="40" aria-hidden="true" />
            <p>{{ previewItem.name }}</p>
            <a :href="itemDownloadUrl(previewItem)" download class="sv-btn-primary">
              <Download :size="16" aria-hidden="true" />
              <span>{{ t('sharedPageDownload') }}</span>
            </a>
          </div>
        </div>

        <button
          v-if="previewList.length > 1"
          type="button"
          class="sv-lightbox-nav sv-lightbox-next"
          :aria-label="t('sharedPageNextAria')"
          @click="stepPreview(1)"
        >
          <ChevronRight :size="24" aria-hidden="true" />
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import ResourceLoader from '../components/ResourceLoader.vue';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  Code,
  Download,
  ExternalLink,
  File,
  FileText,
  Film,
  Folder,
  Image as ImageIcon,
  Images,
  LayoutGrid,
  Link2Off,
  List,
  Lock,
  LogIn,
  Play,
  UserCheck,
  X,
} from '@lucide/vue';
import SpaceIcon from '../components/SpaceIcon.vue';
import { ApiError } from '../api/client';
import {
  MAX_PUBLIC_TEXT_BYTES,
  resolveShareAssetUrl,
  sharesApi,
  type PublicShareBreadcrumb,
  type PublicShareItemDto,
  type PublicShareUnlockedResponse,
} from '../api/shares';
import { formatFileSize } from '../api/drive';
import { isMarkdownFile } from '../dashboard/thumb-kinds';
import { renderMarkdownDocument } from '../documents/markdown-viewer';
import ThemeMenu from '../components/ThemeMenu.vue';
import NotificationBell from '../components/notifications/NotificationBell.vue';
import { useDocumentTitle } from '../composables/useDocumentTitle';
import { useI18n } from '../composables/useI18n';
import { buildResourceRoute as buildCanonicalResourceRoute } from '../navigation/resourceUrls';
import SaveSharedControl from '../components/sharing/SaveSharedControl.vue';
import { isSharedMountsEnabled } from '../sharing/sharedMountsFlag';
import type { SaveSharedTarget } from '../sharing/useSaveShared';

const route = useRoute();
const router = useRouter();
const { t, locale } = useI18n();

const token = computed(() => String(route.params.token || ''));

const loading = ref(true);
const errorKind = ref<'none' | 'not_found' | 'expired' | 'error'>('none');
const errorMessage = ref('');
const lockedKind = ref<'auth' | 'password' | null>(null);
const unlocked = ref<PublicShareUnlockedResponse | null>(null);

const unlockPassword = ref('');
const unlockError = ref('');
const unlocking = ref(false);

const userViewOverride = ref<'media' | 'files' | null>(null);
const currentSubFolderId = ref<string | undefined>(undefined);
const currentSubPath = ref<string | undefined>(undefined);

const MAX_MARKDOWN_PREVIEW_BYTES = MAX_PUBLIC_TEXT_BYTES;

const previewIndex = ref<number | null>(null);
const previewList = ref<PublicShareItemDto[]>([]);
const markdownHtml = ref('');
const markdownLoading = ref(false);
let markdownAbortController: AbortController | null = null;
let markdownRequestSeq = 0;

const singleMarkdownHtml = ref<string | null>(null);
const singleMarkdownLoading = ref(false);
let singleMarkdownAbortController: AbortController | null = null;
let singleMarkdownRequestSeq = 0;

const previewItem = computed<PublicShareItemDto | null>(() => {
  if (previewIndex.value === null) return null;
  return previewList.value[previewIndex.value] ?? null;
});

useDocumentTitle(computed(() => (unlocked.value?.title ? `${unlocked.value.title} — Q Space` : 'Q Space')));

const loginRedirectTo = computed(() => ({
  path: '/login',
  query: { next: `/s/${token.value}` },
}));

// «Добавить к себе»: once the share is open, for everyone but its owner.
const showSave = computed(() => isSharedMountsEnabled() && Boolean(unlocked.value) && !unlocked.value?.viewerState?.isOwner);
const saveTarget = computed<SaveSharedTarget | null>(() => (token.value ? { kind: 'share-token', token: token.value } : null));

const targetIcon = computed(() => {
  switch (unlocked.value?.targetType) {
    case 'folder': return Folder;
    case 'text-document': return FileText;
    case 'html-document': return Code;
    case 'canvas':
    case 'interactive-template': return LayoutGrid;
    case 'space': return SpaceIcon;
    case 'yandex_ref': return Cloud;
    default: return File;
  }
});

const resourceTypeLabel = computed(() => {
  const type: string | undefined = unlocked.value?.resource?.type || unlocked.value?.targetType;
  if (type === 'canvas') return t('driveCanvas');
  if (type === 'text-document') return t('driveDocument');
  if (type === 'html-document') return 'HTML';
  if (type === 'wishlist') return t('driveWishlist');
  if (type === 'interactive-template') return t('driveBoard');
  return '';
});

function isImageItem(item: PublicShareItemDto): boolean {
  if (item.mediaKind === 'image' || item.mediaType === 'image' || item.kind === 'photo') return true;
  if (item.mime?.startsWith('image/')) return true;
  return /\.(jpe?g|png|webp|gif|avif|heic|svg)$/i.test(item.name);
}

function isVideoItem(item: PublicShareItemDto): boolean {
  if (item.mediaKind === 'video' || item.mediaType === 'video' || item.kind === 'video') return true;
  if (item.mime?.startsWith('video/')) return true;
  return /\.(mp4|mov|webm|mkv|m4v|avi)$/i.test(item.name);
}

function isPdfItem(item: PublicShareItemDto): boolean {
  return item.mime === 'application/pdf' || /\.pdf$/i.test(item.name);
}

function isMarkdownItem(item: PublicShareItemDto): boolean {
  if (isFolderItem(item) || isResourceItem(item) || isImageItem(item) || isVideoItem(item) || isPdfItem(item)) {
    return false;
  }
  return isMarkdownFile({ name: item.name, mime: item.mime });
}

function isMarkdownPreviewable(item: PublicShareItemDto): boolean {
  if (!isMarkdownItem(item)) return false;
  if (typeof item.size === 'number' && item.size > MAX_MARKDOWN_PREVIEW_BYTES) return false;
  return true;
}

function isFolderItem(item: PublicShareItemDto): boolean {
  return item.kind === 'folder' || item.kind === 'yandex-folder';
}

function isResourceItem(item: PublicShareItemDto): boolean {
  return Boolean(item.kind && ['canvas', 'text-document', 'html-document', 'interactive-template', 'board', 'sheet', 'wishlist'].includes(item.kind));
}

const folderEntries = computed<PublicShareItemDto[]>(() => {
  if (!unlocked.value) return [];
  const explicitFolders = unlocked.value.folders ?? [];
  const inlineFolders = (unlocked.value.items ?? []).filter(isFolderItem);
  const seen = new Set<string>();
  const merged: PublicShareItemDto[] = [];
  for (const f of [...explicitFolders, ...inlineFolders]) {
    const k = f.id || f.path || f.name;
    if (seen.has(k)) continue;
    seen.add(k);
    merged.push(f);
  }
  return merged;
});

const fileEntries = computed<PublicShareItemDto[]>(() => {
  if (!unlocked.value) return [];
  return (unlocked.value.items ?? []).filter((item) => !isFolderItem(item));
});

const mediaItems = computed<PublicShareItemDto[]>(() => {
  if (!unlocked.value) return [];
  if (unlocked.value.file && (isImageItem(unlocked.value.file) || isVideoItem(unlocked.value.file))) {
    return [unlocked.value.file];
  }
  return fileEntries.value.filter((item) => isImageItem(item) || isVideoItem(item));
});

const singleFileItem = computed<PublicShareItemDto | null>(() => {
  if (!unlocked.value?.file) return null;
  if (folderEntries.value.length > 0 || fileEntries.value.length > 0) return null;
  return unlocked.value.file;
});

const canToggleMediaFiles = computed(() => {
  if (!unlocked.value || unlocked.value.viewHint === 'resource') return false;
  return mediaItems.value.length > 0;
});

const activeView = computed<'media' | 'files' | 'resource'>(() => {
  if (!unlocked.value) return 'files';
  if (unlocked.value.viewHint === 'resource') return 'resource';
  if (userViewOverride.value) return userViewOverride.value;
  return unlocked.value.viewHint;
});

const primaryDownloadUrl = computed(() => {
  if (!unlocked.value) return '';
  if (unlocked.value.downloadUrl) return resolveShareAssetUrl(unlocked.value.downloadUrl);
  return sharesApi.downloadUrl(token.value, { subPath: currentSubPath.value });
});

function buildResourceRoute(type: string, id: string) {
  return buildCanonicalResourceRoute(type, id, { st: token.value });
}

const resourceOpenRoute = computed(() => {
  if (!unlocked.value) return null;
  const type = unlocked.value.resource?.type || unlocked.value.targetType;
  const id = unlocked.value.resource?.id || unlocked.value.targetId;
  return buildResourceRoute(type, id);
});

function itemResourceRoute(item: PublicShareItemDto) {
  if (item.id) {
    const known = buildResourceRoute(item.resourceType || item.kind || '', item.id);
    if (known) return known;
  }
  if (item.openPath && /^\/(?![/\\])/.test(item.openPath)) return item.openPath;
  return null;
}

function itemKey(item: PublicShareItemDto, idx: number): string {
  return item.key || item.id || item.path || `${item.name}-${idx}`;
}

function itemPreviewUrl(item: PublicShareItemDto): string {
  return resolveShareAssetUrl(item.previewUrl);
}

function itemStreamUrl(item: PublicShareItemDto): string {
  return resolveShareAssetUrl(item.streamUrl || item.downloadUrl || item.previewUrl);
}

function itemDownloadUrl(item: PublicShareItemDto): string {
  if (item.downloadUrl) return resolveShareAssetUrl(item.downloadUrl);
  if (item.id && item.origin !== 'yandex') {
    return sharesApi.downloadUrl(token.value, { fileId: item.id });
  }
  const relPath = item.subPath ?? item.path;
  if (relPath) {
    return sharesApi.downloadUrl(token.value, { subPath: relPath });
  }
  return primaryDownloadUrl.value;
}

function formatSize(bytes: number): string {
  return formatFileSize(bytes);
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(locale.value === 'ru' ? 'ru-RU' : 'en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

async function loadShare(opts?: { subFolderId?: string; subPath?: string }) {
  if (!token.value) return;
  loading.value = true;
  errorKind.value = 'none';
  errorMessage.value = '';
  lockedKind.value = null;
  if (opts) {
    currentSubFolderId.value = opts.subFolderId;
    currentSubPath.value = opts.subPath;
  }
  try {
    const res = await sharesApi.getPublic(token.value, {
      subFolderId: currentSubFolderId.value,
      subPath: currentSubPath.value,
    });
    if (res.locked === 'auth' || res.locked === 'password') {
      lockedKind.value = res.locked;
      unlocked.value = null;
    } else if (res.locked === null) {
      unlocked.value = res;
      lockedKind.value = null;
    }
  } catch (err) {
    unlocked.value = null;
    lockedKind.value = null;
    if (err instanceof ApiError) {
      if (err.status === 404 || err.body?.code === 'share_not_found') {
        errorKind.value = 'not_found';
      } else if (err.status === 410 || err.body?.code === 'share_expired') {
        errorKind.value = 'expired';
      } else if (err.status === 502 && err.body?.code === 'yandex_account_unavailable') {
        errorKind.value = 'error';
        errorMessage.value = t('sharedPageYandexUnavailable');
      } else {
        errorKind.value = 'error';
        errorMessage.value = err.message || t('sharedPageErrorTitle');
      }
    } else {
      errorKind.value = 'error';
      errorMessage.value = err instanceof Error ? err.message : t('sharedPageErrorTitle');
    }
  } finally {
    loading.value = false;
  }
}

async function submitUnlock() {
  if (!unlockPassword.value || unlocking.value) return;
  unlocking.value = true;
  unlockError.value = '';
  try {
    await sharesApi.unlock(token.value, unlockPassword.value);
    unlockPassword.value = '';
    await loadShare();
  } catch (err) {
    if (err instanceof ApiError && err.status === 429) {
      unlockError.value = t('sharedPagePasswordRateLimit');
    } else if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      unlockError.value = t('sharedPagePasswordInvalid');
    } else {
      unlockError.value = err instanceof Error && err.message ? err.message : t('sharedPagePasswordInvalid');
    }
  } finally {
    unlocking.value = false;
  }
}

function openFolder(folder: PublicShareItemDto) {
  const relPath = folder.subPath ?? folder.path;
  if (folder.origin === 'yandex' || relPath) {
    void loadShare({ subPath: relPath || undefined });
  } else if (folder.id) {
    void loadShare({ subFolderId: folder.id });
  }
}

function navigateBreadcrumb(crumb: PublicShareBreadcrumb) {
  void loadShare({
    subFolderId: crumb.id || undefined,
    subPath: crumb.path || undefined,
  });
}

function resetMarkdownPreview() {
  markdownRequestSeq += 1;
  markdownAbortController?.abort();
  markdownAbortController = null;
  markdownLoading.value = false;
  markdownHtml.value = '';
}

function resetSingleMarkdownPreview() {
  singleMarkdownRequestSeq += 1;
  singleMarkdownAbortController?.abort();
  singleMarkdownAbortController = null;
  singleMarkdownLoading.value = false;
  singleMarkdownHtml.value = null;
}

async function loadSingleMarkdownPreview(item: PublicShareItemDto) {
  singleMarkdownAbortController?.abort();
  const controller = new AbortController();
  singleMarkdownAbortController = controller;
  const seq = ++singleMarkdownRequestSeq;
  singleMarkdownLoading.value = true;
  singleMarkdownHtml.value = null;
  const url = itemDownloadUrl(item);
  try {
    const text = await sharesApi.fetchPublicFileText(url, {
      signal: controller.signal,
      maxBytes: MAX_MARKDOWN_PREVIEW_BYTES,
    });
    if (seq !== singleMarkdownRequestSeq) return;
    singleMarkdownHtml.value = renderMarkdownDocument(text).html;
  } catch {
    if (controller.signal.aborted || seq !== singleMarkdownRequestSeq) return;
    singleMarkdownHtml.value = null;
  } finally {
    if (seq === singleMarkdownRequestSeq) {
      singleMarkdownLoading.value = false;
      if (singleMarkdownAbortController === controller) {
        singleMarkdownAbortController = null;
      }
    }
  }
}

async function loadMarkdownPreview(item: PublicShareItemDto) {
  markdownAbortController?.abort();
  const controller = new AbortController();
  markdownAbortController = controller;
  const seq = ++markdownRequestSeq;
  markdownLoading.value = true;
  markdownHtml.value = '';
  const url = itemDownloadUrl(item);
  try {
    const text = await sharesApi.fetchPublicFileText(url, {
      signal: controller.signal,
      maxBytes: MAX_MARKDOWN_PREVIEW_BYTES,
    });
    if (seq !== markdownRequestSeq) return;
    markdownHtml.value = renderMarkdownDocument(text).html;
  } catch {
    if (controller.signal.aborted || seq !== markdownRequestSeq) return;
    closePreview();
    window.open(url, '_blank', 'noopener');
  } finally {
    if (seq === markdownRequestSeq) {
      markdownLoading.value = false;
      if (markdownAbortController === controller) {
        markdownAbortController = null;
      }
    }
  }
}

function openPreview(_item: PublicShareItemDto, idx: number, sourceList?: PublicShareItemDto[]) {
  previewList.value = sourceList ?? mediaItems.value;
  previewIndex.value = idx;
}

function onClickFileRow(item: PublicShareItemDto, idx: number) {
  if (isResourceItem(item)) {
    const dest = itemResourceRoute(item);
    if (dest) void router.push(dest);
    return;
  }
  if (isImageItem(item) || isVideoItem(item) || isPdfItem(item) || isMarkdownPreviewable(item)) {
    openPreview(item, idx, fileEntries.value);
    return;
  }
  window.open(itemDownloadUrl(item), '_blank', 'noopener');
}

function closePreview() {
  resetMarkdownPreview();
  previewIndex.value = null;
}

function stepPreview(delta: number) {
  if (previewIndex.value === null || !previewList.value.length) return;
  const len = previewList.value.length;
  previewIndex.value = (previewIndex.value + delta + len) % len;
}

function onKeydown(event: KeyboardEvent) {
  if (previewIndex.value === null) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closePreview();
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault();
    stepPreview(-1);
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    stepPreview(1);
  }
}

watch(previewItem, (item) => {
  if (!item || !isMarkdownItem(item)) {
    resetMarkdownPreview();
    return;
  }
  if (!isMarkdownPreviewable(item)) {
    const url = itemDownloadUrl(item);
    closePreview();
    window.open(url, '_blank', 'noopener');
    return;
  }
  void loadMarkdownPreview(item);
});

watch(singleFileItem, (item) => {
  if (!item || !isMarkdownPreviewable(item)) {
    resetSingleMarkdownPreview();
    return;
  }
  void loadSingleMarkdownPreview(item);
}, { immediate: true });

watch(token, () => {
  unlocked.value = null;
  userViewOverride.value = null;
  currentSubFolderId.value = undefined;
  currentSubPath.value = undefined;
  closePreview();
  resetSingleMarkdownPreview();
  void loadShare();
}, { immediate: true });

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
});

onBeforeUnmount(() => {
  resetMarkdownPreview();
  resetSingleMarkdownPreview();
  window.removeEventListener('keydown', onKeydown);
});
</script>

<style scoped>
/* #app is as tall as the window and hides the overflow, so the page scrolls inside itself. */
.sv-page {
  height: 100vh;
  height: 100dvh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  background: var(--ui-glass-ambient, none), var(--ui-page);
  color: var(--ui-text);
}

.sv-topbar {
  position: sticky;
  top: 0;
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 60px;
  padding: 10px 20px;
  padding-top: max(10px, env(safe-area-inset-top, 0px));
  border-bottom: 1px solid var(--ui-glass-border, var(--ui-border));
  background: var(--ui-glass-tint), var(--ui-glass-bg, var(--ui-surface));
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.2);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.2);
}

.sv-topbar-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  flex: 1;
}

.sv-brand {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  text-decoration: none;
  color: var(--ui-text);
  font-weight: 700;
  font-size: 15px;
  flex-shrink: 0;
}

.sv-brand-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--ui-brand);
}

.sv-divider {
  width: 1px;
  height: 20px;
  background: var(--ui-border);
  flex-shrink: 0;
}

.sv-title-group {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.sv-title-icon {
  color: var(--ui-glass-accent-text, var(--ui-brand));
  flex-shrink: 0;
}

.sv-title {
  margin: 0;
  font-size: 16px;
  font-weight: 650;
  color: var(--ui-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sv-role-pill {
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--ui-surface-subtle);
  border: 1px solid var(--ui-border);
  color: var(--ui-text-secondary);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  flex-shrink: 0;
}

.sv-topbar-right {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.sv-view-switch {
  display: inline-flex;
  padding: 3px;
  border-radius: 10px;
  border: 1px solid var(--ui-border);
  background: var(--ui-surface-subtle);
}

.sv-switch-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.sv-switch-btn--active {
  background: var(--ui-surface-elevated, var(--ui-surface));
  color: var(--ui-text);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.14);
}

.sv-download-btn,
.sv-btn-primary,
.sv-btn-secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 38px;
  padding: 0 14px;
  border-radius: 10px;
  font: inherit;
  font-size: 13.5px;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
  white-space: nowrap;
}

.sv-download-btn,
.sv-btn-primary {
  border: 1px solid var(--ui-brand);
  background: var(--ui-brand);
  color: var(--ui-brand-on);
}

.sv-btn-secondary {
  border: 1px solid var(--ui-border);
  background: var(--ui-surface-subtle);
  color: var(--ui-text);
}

.sv-btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.sv-main {
  flex: 1 0 auto;
  width: min(1120px, 100%);
  margin: 0 auto;
  padding: 24px 20px 48px;
  box-sizing: border-box;
}

.sv-skeleton-wrap {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.sv-skeleton {
  border-radius: 12px;
  background: var(--ui-surface-subtle);
  animation: sv-pulse 1.4s ease-in-out infinite;
}

.sv-skeleton-bar {
  height: 36px;
  width: 240px;
}

.sv-skeleton-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 14px;
}

.sv-skeleton-tile {
  aspect-ratio: 1;
}

@keyframes sv-pulse {
  0%, 100% { opacity: 0.55; }
  50% { opacity: 0.9; }
}

.sv-center-card {
  max-width: 420px;
  margin: 48px auto 0;
  padding: 28px 24px;
  border-radius: 18px;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  background: var(--ui-glass-card-bg, var(--ui-surface-elevated));
  box-shadow: var(--ui-glass-shadow, var(--ui-shadow));
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 12px;
}

.sv-center-card h2 {
  margin: 0;
  font-size: 19px;
  font-weight: 700;
  color: var(--ui-text);
}

.sv-center-card p {
  margin: 0;
  font-size: 14px;
  line-height: 1.5;
  color: var(--ui-text-secondary);
}

.sv-card-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 54px;
  height: 54px;
  border-radius: 16px;
}

.sv-card-icon--brand {
  background: var(--ui-brand-soft);
  color: var(--ui-glass-accent-text, var(--ui-brand));
}

.sv-card-icon--muted {
  background: var(--ui-surface-subtle);
  color: var(--ui-text-secondary);
}

.sv-card-icon--warn {
  background: var(--ui-warning-soft);
  color: var(--ui-warning-foreground);
}

.sv-card-icon--danger {
  background: var(--ui-danger-soft);
  color: var(--ui-danger-foreground);
}

.sv-password-form {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 10px;
  text-align: left;
  margin-top: 6px;
}

.sv-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--ui-text-secondary);
}

.sv-input {
  box-sizing: border-box;
  width: 100%;
  min-height: 44px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--ui-border);
  background: var(--ui-surface-subtle);
  color: var(--ui-text);
  font: inherit;
  font-size: 14px;
}

.sv-field-error {
  margin: 0;
  font-size: 13px;
  color: var(--ui-danger-foreground);
}

.sv-password-submit {
  width: 100%;
  min-height: 44px;
}

.sv-content-wrap {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.sv-breadcrumbs {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}

.sv-crumb-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  padding: 4px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 13.5px;
  cursor: pointer;
}

.sv-crumb-btn:hover:not(:disabled) {
  background: var(--ui-surface-subtle);
  color: var(--ui-text);
}

.sv-crumb-btn:disabled {
  color: var(--ui-text);
  font-weight: 600;
  cursor: default;
}

.sv-empty-box {
  padding: 48px 20px;
  text-align: center;
  border-radius: 14px;
  border: 1px dashed var(--ui-border);
  color: var(--ui-text-secondary);
  font-size: 14px;
}

.sv-media-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(172px, 1fr));
  gap: 12px;
}

.sv-media-tile {
  position: relative;
  aspect-ratio: 1;
  padding: 0;
  border: 1px solid var(--ui-border);
  border-radius: 12px;
  background: var(--ui-surface-subtle);
  overflow: hidden;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.sv-media-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.sv-media-fallback {
  color: var(--ui-text-secondary);
}

.sv-video-badge {
  position: absolute;
  top: 8px;
  right: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.65);
  color: #ffffff;
}

.sv-media-caption {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 18px 10px 7px;
  background: linear-gradient(transparent, rgba(0, 0, 0, 0.72));
  color: #ffffff;
  font-size: 12px;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sv-file-list {
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  border: 1px solid var(--ui-border);
  background: var(--ui-surface);
  overflow: hidden;
}

.sv-file-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 48px;
  padding: 0 14px;
  border-bottom: 1px solid var(--ui-border);
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  text-align: left;
}

.sv-file-row:last-child {
  border-bottom: 0;
}

.sv-file-row--folder {
  border-left: 0;
  border-right: 0;
  border-top: 0;
  width: 100%;
  cursor: pointer;
}

.sv-file-row--folder:hover,
.sv-row-main:hover {
  background: var(--ui-surface-subtle);
}

.sv-row-main {
  flex: 1;
  min-width: 0;
  min-height: 48px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  text-align: left;
}

.sv-row-icon {
  color: var(--ui-text-secondary);
  flex-shrink: 0;
}

.sv-row-icon--folder {
  color: var(--ui-brand);
}

.sv-row-name {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sv-row-meta,
.sv-row-size,
.sv-row-date {
  font-size: 12.5px;
  color: var(--ui-text-secondary);
  white-space: nowrap;
  flex-shrink: 0;
}

.sv-row-chevron {
  color: var(--ui-text-secondary);
  flex-shrink: 0;
}

.sv-row-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 8px;
  color: var(--ui-text-secondary);
  text-decoration: none;
  flex-shrink: 0;
}

.sv-row-action:hover {
  background: var(--ui-surface-subtle);
  color: var(--ui-text);
}

.sv-single-file {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 18px;
  border-radius: 16px;
  border: 1px solid var(--ui-border);
  background: var(--ui-surface);
}

.sv-single-media {
  display: flex;
  justify-content: center;
  background: var(--ui-surface-subtle);
  border-radius: 12px;
  overflow: hidden;
}

.sv-single-img,
.sv-single-video {
  max-width: 100%;
  max-height: 68dvh;
  display: block;
}

.sv-single-pdf {
  height: 68dvh;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid var(--ui-border);
}

.sv-pdf-frame {
  width: 100%;
  height: 100%;
  border: 0;
}

.sv-single-meta {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.sv-single-meta-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.sv-single-meta-text span {
  font-size: 13px;
  color: var(--ui-text-secondary);
}

.sv-resource-wrap {
  max-width: 820px;
  margin: 0 auto;
}

.sv-resource-card {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 20px;
  border-radius: 16px;
  border: 1px solid var(--ui-border);
  background: var(--ui-surface);
}

.sv-resource-head {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}

.sv-resource-meta {
  flex: 1;
  min-width: 0;
}

.sv-resource-meta h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
}

.sv-resource-type {
  font-size: 13px;
  color: var(--ui-text-secondary);
}

.sv-html-preview {
  width: 100%;
  height: 60dvh;
  border: 1px solid var(--ui-border);
  border-radius: 10px;
  background: #ffffff;
}

.sv-resource-preview-text {
  margin: 0;
  padding: 14px;
  border-radius: 10px;
  background: var(--ui-surface-subtle);
  color: var(--ui-text);
  font-size: 14px;
  line-height: 1.6;
  white-space: pre-wrap;
}

.sv-lightbox-backdrop {
  position: fixed;
  inset: 0;
  z-index: 200;
  background: rgba(8, 12, 10, 0.9);
  display: flex;
  flex-direction: column;
  color: #ffffff;
}

.sv-lightbox-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 18px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.14);
}

.sv-lightbox-title {
  font-size: 14px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sv-lightbox-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.sv-lightbox-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.08);
  color: #ffffff;
  cursor: pointer;
}

.sv-lightbox-stage {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  padding: 16px 56px;
}

.sv-lightbox-body {
  max-width: 100%;
  max-height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.sv-lightbox-img,
.sv-lightbox-video {
  max-width: calc(100vw - 120px);
  max-height: calc(100dvh - 110px);
  border-radius: 8px;
}

.sv-lightbox-pdf {
  width: min(920px, calc(100vw - 120px));
  height: calc(100dvh - 120px);
  border: 0;
  border-radius: 8px;
  background: #ffffff;
}

.sv-single-markdown {
  width: 100%;
  max-height: 72dvh;
  overflow-y: auto;
  padding: 24px 28px;
  box-sizing: border-box;
  border-radius: 14px;
  border: 1px solid var(--ui-border);
  background: var(--ui-surface);
  color: var(--ui-text);
  text-align: left;
}

.sv-lightbox-markdown {
  width: min(860px, calc(100vw - 120px));
  height: calc(100dvh - 120px);
  overflow-y: auto;
  padding: 28px 34px;
  box-sizing: border-box;
  border-radius: 12px;
  border: 1px solid var(--ui-border);
  background: var(--ui-surface);
  color: var(--ui-text);
  text-align: left;
}

.sv-markdown-loading,
.sv-markdown-empty {
  padding: 32px 0;
  text-align: center;
  color: var(--ui-text-secondary);
  font-size: 14px;
}

.sv-markdown-content {
  font-size: 15px;
  line-height: 1.68;
  word-break: break-word;
}

.sv-markdown-content :deep(h1),
.sv-markdown-content :deep(h2),
.sv-markdown-content :deep(h3),
.sv-markdown-content :deep(h4) {
  margin: 1.3em 0 0.55em;
  line-height: 1.3;
  font-weight: 700;
  color: var(--ui-text);
}

.sv-markdown-content :deep(h1:first-child),
.sv-markdown-content :deep(h2:first-child),
.sv-markdown-content :deep(p:first-child) {
  margin-top: 0;
}

.sv-markdown-content :deep(h1) { font-size: 1.7em; }
.sv-markdown-content :deep(h2) { font-size: 1.35em; }
.sv-markdown-content :deep(h3) { font-size: 1.15em; }

.sv-markdown-content :deep(p),
.sv-markdown-content :deep(ul),
.sv-markdown-content :deep(ol),
.sv-markdown-content :deep(blockquote),
.sv-markdown-content :deep(pre),
.sv-markdown-content :deep(table) {
  margin: 0.75em 0;
}

.sv-markdown-content :deep(ul),
.sv-markdown-content :deep(ol) {
  padding-left: 1.5em;
}

.sv-markdown-content :deep(code) {
  padding: 0.12em 0.35em;
  border-radius: 5px;
  background: var(--ui-surface-subtle);
  font-size: 0.9em;
}

.sv-markdown-content :deep(pre) {
  padding: 12px 14px;
  border-radius: 8px;
  background: var(--ui-surface-subtle);
  overflow-x: auto;
}

.sv-markdown-content :deep(pre code) {
  padding: 0;
  background: transparent;
}

.sv-markdown-content :deep(blockquote) {
  padding: 4px 14px;
  border-left: 3px solid var(--ui-brand);
  color: var(--ui-text-secondary);
}

.sv-markdown-content :deep(a) {
  color: var(--ui-brand);
  text-decoration: underline;
}

.sv-markdown-content :deep(table) {
  width: 100%;
  border-collapse: collapse;
}

.sv-markdown-content :deep(th),
.sv-markdown-content :deep(td) {
  padding: 6px 10px;
  border: 1px solid var(--ui-border);
}

.sv-markdown-content :deep(img) {
  max-width: 100%;
  height: auto;
  border-radius: 6px;
}

.sv-lightbox-generic {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}

.sv-lightbox-nav {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(0, 0, 0, 0.55);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.sv-lightbox-prev { left: 10px; }
.sv-lightbox-next { right: 10px; }

.sv-page :is(button, a, input):focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

@media (max-width: 640px) {
  .sv-topbar {
    flex-wrap: nowrap;
    gap: 8px;
    padding-inline: 12px;
    padding-bottom: 10px;
  }

  .sv-switch-btn span,
  .sv-download-btn span {
    display: none;
  }

  .sv-download-btn {
    min-width: 44px;
    justify-content: center;
    padding-inline: 0;
  }

  .sv-brand-name,
  .sv-divider,
  .sv-role-pill,
  .sv-row-date {
    display: none;
  }

  .sv-main {
    padding: 16px 12px 36px;
  }

  .sv-media-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .sv-download-btn,
  .sv-btn-primary,
  .sv-btn-secondary,
  .sv-switch-btn,
  .sv-row-action {
    min-height: 44px;
  }

  .sv-lightbox-stage {
    padding: 12px;
  }

  .sv-lightbox-img,
  .sv-lightbox-video {
    max-width: calc(100vw - 24px);
  }

  .sv-lightbox-markdown {
    width: calc(100vw - 24px);
    height: calc(100dvh - 96px);
    padding: 18px 16px;
  }

  .sv-lightbox-markdown--with-nav {
    padding: 18px 54px;
  }

  .sv-single-markdown {
    padding: 18px 16px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sv-skeleton {
    animation: none !important;
  }
}
</style>
