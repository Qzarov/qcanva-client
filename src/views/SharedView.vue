<template>
  <!-- A folder, a bundle or a Yandex Disk folder is the explorer itself: with the sidebar for those
       signed in, without it for a guest. Everything else stays on this page. -->
  <component :is="signedIn ? DashboardView : SharedLinkGuest" v-if="folderShare" :link-share="folderShare" @link-preview="openFeedPreview" />
  <div v-else class="sv-page" data-testid="shared-view">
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
        <SaveSharedControl
          v-if="showSave"
          :target="saveTarget"
          :copy-item="unlocked ? { name: unlocked.file?.name || unlocked.title } : undefined"
          :viewer-state="unlocked?.viewerState ?? null"
          variant="share"
        />

        <a
          v-if="unlocked && primaryDownloadUrl && !isResourceShare"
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
      </div>
    </header>

    <main class="sv-main">
      <ResourceLoader v-if="loading && !unlocked" data-testid="shared-loading" />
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
        <section v-if="isResourceShare" class="sv-resource-wrap" data-testid="shared-resource-card">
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

        <section v-else class="sv-content-wrap" data-testid="shared-files-view">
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
            <div v-else class="sv-single-format" data-testid="shared-single-format">
              <FormatPreview :name="singleFileItem.name" :mime="singleFileItem.mime" />
            </div>
            <div class="sv-single-meta">
              <FileText v-if="isMarkdownItem(singleFileItem)" :size="22" aria-hidden="true" />
              <FileTypeIcon v-else :name="singleFileItem.name" :size="22" />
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

        </section>
      </template>
    </main>
  </div>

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
        <iframe
          v-if="isPdfItem(previewItem)"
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
</template>

<script lang="ts">
import { defineAsyncComponent } from 'vue';

// Loaded only for what the link turns out to be.
const DashboardView = defineAsyncComponent(() => import('./DashboardView.vue'));
const SharedLinkGuest = defineAsyncComponent(() => import('../components/sharing/SharedLinkGuest.vue'));
</script>

<script setup lang="ts">
import ResourceLoader from '../components/ResourceLoader.vue';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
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
  Folder,
  LayoutGrid,
  Link2Off,
  Lock,
  LogIn,
  UserCheck,
  X,
} from '@lucide/vue';
import SpaceIcon from '../components/SpaceIcon.vue';
import FileTypeIcon from '../components/dashboard/FileTypeIcon.vue';
import FormatPreview from '../components/dashboard/FormatPreview.vue';
import { ApiError, isAuthenticated, isPasswordAccess } from '../api/client';
import {
  MAX_PUBLIC_TEXT_BYTES,
  resolveShareAssetUrl,
  sharesApi,
  type PublicShareItemDto,
  type PublicShareUnlockedResponse,
} from '../api/shares';
import { formatFileSize } from '../api/drive';
import { isMarkdownFile } from '../dashboard/thumb-kinds';
import { normalizeSafeRelativeImagePath } from '../canvas/imageUrls';
import { renderMarkdownDocument } from '../documents/markdown-viewer';
import NotificationBell from '../components/notifications/NotificationBell.vue';
import { useDocumentTitle } from '../composables/useDocumentTitle';
import { useI18n } from '../composables/useI18n';
import { buildResourceRoute as buildCanonicalResourceRoute } from '../navigation/resourceUrls';
import SaveSharedControl from '../components/sharing/SaveSharedControl.vue';
import { isSharedMountsEnabled } from '../sharing/sharedMountsFlag';
import { onAccessChanged } from '../notifications/useNotifications';
import type { SaveSharedTarget } from '../sharing/useSaveShared';

const route = useRoute();
const { t } = useI18n();

const token = computed(() => String(route.params.token || ''));

const loading = ref(true);
const errorKind = ref<'none' | 'not_found' | 'expired' | 'error'>('none');
const errorMessage = ref('');
const lockedKind = ref<'auth' | 'password' | null>(null);
const unlocked = ref<PublicShareUnlockedResponse | null>(null);

const unlockPassword = ref('');
const unlockError = ref('');
const unlocking = ref(false);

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

const isResourceShare = computed(() => unlocked.value?.viewHint === 'resource');
const singleFileItem = computed<PublicShareItemDto | null>(() => {
  const share = unlocked.value;
  return share?.file && !share.folders?.length && !share.items?.length ? share.file : null;
});
/** A folder, a bundle or a Yandex Disk folder: shown by the explorer. */
// A password to one document is not an account.
const signedIn = isAuthenticated() && !isPasswordAccess();
const folderShare = computed(() => (unlocked.value && !isResourceShare.value && !singleFileItem.value ? unlocked.value : null));

const primaryDownloadUrl = computed(() => {
  if (!unlocked.value) return '';
  if (unlocked.value.downloadUrl) return resolveShareAssetUrl(unlocked.value.downloadUrl);
  return sharesApi.downloadUrl(token.value);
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

let loadRevision = 0;
async function loadShare() {
  const revision = ++loadRevision;
  if (!token.value) return;
  loading.value = true;
  errorKind.value = 'none';
  errorMessage.value = '';
  lockedKind.value = null;
  try {
    const res = await sharesApi.getPublic(token.value);
    if (revision !== loadRevision) return;
    if (res.locked === 'auth' || res.locked === 'password') {
      lockedKind.value = res.locked;
      unlocked.value = null;
    } else if (res.locked === null) {
      unlocked.value = res;
      lockedKind.value = null;
    }
  } catch (err) {
    if (revision !== loadRevision) return;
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
    if (revision === loadRevision) loading.value = false;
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

function buildSharedRelativeAssetResolver(shareToken: string, item: PublicShareItemDto) {
  const relFilePath = item.subPath ?? item.path ?? '';
  let sourceId = '';
  let itemId = '';
  const refUrl = item.downloadUrl || item.streamUrl || '';
  if (refUrl && refUrl.includes('?')) {
    try {
      const parsed = new URL(refUrl, 'http://localhost');
      sourceId = parsed.searchParams.get('sourceId') || '';
      itemId = parsed.searchParams.get('itemId') || '';
    } catch {
      // ignore malformed URL
    }
  }
  const isYandex =
    item.origin === 'yandex' ||
    unlocked.value?.targetType === 'yandex_ref' ||
    Boolean(sourceId) ||
    (!item.id && Boolean(relFilePath));

  return (rawRelativePath: string): string | null => {
    const normalized = normalizeSafeRelativeImagePath(rawRelativePath);
    if (!normalized) return null;
    if (!isYandex && item.id) {
      return sharesApi.relativeAssetUrl(shareToken, { fromFileId: item.id, path: normalized });
    }
    if (sourceId && itemId) {
      return sharesApi.relativeAssetUrl(shareToken, { sourceId, itemId, path: normalized });
    }
    if (sourceId && relFilePath) {
      return sharesApi.relativeAssetUrl(shareToken, { sourceId, fromPath: relFilePath, path: normalized });
    }
    if (relFilePath) {
      return sharesApi.relativeAssetUrl(shareToken, { fromPath: relFilePath, path: normalized });
    }
    return null;
  };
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
    // Single-file shares have no folder access, so relative paths cannot be resolved.
    singleMarkdownHtml.value = renderMarkdownDocument(text, {
      resolveImageSrc: () => null,
    }).html;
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
    markdownHtml.value = renderMarkdownDocument(text, {
      resolveImageSrc: buildSharedRelativeAssetResolver(token.value, item),
    }).html;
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

/** A file of the feed that is neither a photo nor a document: shown here, or handed over. */
function openFeedPreview(item: PublicShareItemDto, list: PublicShareItemDto[]) {
  const shown = list.filter((one) => isPdfItem(one) || isMarkdownPreviewable(one));
  if (!shown.includes(item)) {
    window.open(itemDownloadUrl(item), '_blank', 'noopener');
    return;
  }
  previewList.value = shown;
  previewIndex.value = shown.indexOf(item);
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

function recheckShare() {
  unlocked.value = null;
  closePreview();
  previewList.value = [];
  resetSingleMarkdownPreview();
  void loadShare();
}
watch(token, recheckShare, { immediate: true });
onBeforeUnmount(onAccessChanged(() => {
  if (signedIn && unlocked.value) recheckShare();
}));

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
});

onBeforeUnmount(() => {
  loadRevision++;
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

.sv-single-format {
  width: 100%;
  height: 220px;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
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
  .sv-role-pill {
    display: none;
  }

  .sv-main {
    padding: 16px 12px 36px;
  }

  .sv-download-btn,
  .sv-btn-primary,
  .sv-btn-secondary {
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

</style>
