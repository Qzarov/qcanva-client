<template>
  <UiModal
    ref="modal"
    class="wl-modal"
    :class="{ 'wl-modal-share': true, 'wl-modal-share-wide': isOwner }"
    :backdrop-class="backdropClass ? `wl-modal-backdrop ${backdropClass}` : 'wl-modal-backdrop'"
    :label="t('wlShareTitle')"
    @close="emit('close')"
    @keydown.tab="trapTab"
  >
    <header class="wl-modal-head wl-share-head">
      <div class="wl-share-head-title">
        <span class="wl-share-head-icon" aria-hidden="true">
          <Gift :size="18" />
        </span>
        <div class="wl-share-head-text">
          <h2>{{ t('wlShareTitle') }}</h2>
          <p class="wl-hint wl-share-subtitle">{{ title }}</p>
        </div>
      </div>
      <UiIconButton :label="t('wlClose')" variant="clear" class="wl-close-btn" data-testid="modal-close" @click="emit('close')">
        <X :size="20" aria-hidden="true" />
      </UiIconButton>
    </header>

    <p v-if="error" class="wl-error" role="alert">{{ error }}</p>

    <!-- Owner view: horizontal two-section layout + single centered Copy-Link hub -->
    <div v-if="isOwner" class="wl-share-split" data-testid="wl-share-split">
      <!-- Left section: Public link access -->
      <section class="wl-share-pane" data-testid="wl-share-public-section">
        <div class="wl-share-pane-head">
          <div class="wl-share-section-title">
            <span
              class="wl-share-section-icon"
              :class="publicEnabled ? 'wl-share-section-icon--active' : 'wl-share-section-icon--muted'"
              aria-hidden="true"
            >
              <Globe v-if="publicEnabled" :size="15" />
              <Lock v-else :size="15" />
            </span>
            <strong>{{ t('wlSharePublicTitle') }}</strong>
          </div>

          <label
            class="wl-toggle"
            :class="{ 'wl-toggle--checked': publicEnabled, 'wl-toggle--disabled': busy || loading }"
          >
            <input
              type="checkbox"
              role="switch"
              class="wl-toggle-input"
              :aria-checked="publicEnabled"
              :aria-label="t('wlSharePublicTitle')"
              data-testid="share-public-switch"
              data-autofocus
              :checked="publicEnabled"
              :disabled="busy || loading"
              @change="onToggle"
            />
            <span class="wl-toggle-track" aria-hidden="true">
              <span class="wl-toggle-thumb"></span>
            </span>
          </label>
        </div>

        <div v-if="publicEnabled && publicUrl" class="wl-share-public-body">
          <p class="wl-hint wl-switch-hint">{{ t('wlSharePublicHint') }}</p>
          <div class="wl-share-regenerate-wrap">
            <UiButton variant="subtle" data-testid="share-regenerate" :disabled="busy" @click="regenerate">
              <RefreshCw :size="15" aria-hidden="true" />
              <span>{{ t('wlShareRegenerate') }}</span>
            </UiButton>
          </div>
        </div>
        <div v-else class="wl-share-private-box" data-testid="wl-share-public-off-state">
          <span class="wl-share-private-icon" aria-hidden="true">
            <Lock :size="16" />
          </span>
          <p class="wl-hint wl-switch-hint">{{ t('wlSharePublicOffHint') }}</p>
        </div>
      </section>

      <!-- Single centered Copy-Link hub -->
      <div class="wl-share-copy-axis" data-testid="wl-share-copy-hub">
        <span class="wl-share-axis-line" aria-hidden="true"></span>
        <button
          type="button"
          class="wl-share-copy-hub"
          :class="{
            'wl-share-copy-hub--public': isPublicCopyActive,
            'wl-share-copy-hub--private': !isPublicCopyActive,
            'wl-share-copy-hub--copied': copied,
          }"
          :disabled="!activeCopyUrl"
          :title="activeCopyUrl"
          :aria-label="copyAriaLabel"
          data-testid="share-copy"
          @click="copy"
        >
          <span class="wl-share-copy-medallion" aria-hidden="true">
            <Transition name="wl-icon-morph" mode="out-in">
              <Check v-if="copied" key="check" :size="18" />
              <Copy v-else key="copy" :size="18" />
            </Transition>
          </span>
          <span class="wl-share-copy-text">
            <span class="wl-share-copy-label" :class="{ 'wl-share-copy-label--copied': copied }" aria-live="polite">
              {{ copied ? t('wlShareCopied') : t('shareCopyLinkAction') }}
            </span>
            <span
              class="wl-share-copy-pill"
              :class="isPublicCopyActive ? 'wl-share-copy-pill--public' : 'wl-share-copy-pill--private'"
              data-testid="wl-share-copy-status-pill"
            >
              <Globe v-if="isPublicCopyActive" :size="12" class="wl-pill-icon" aria-hidden="true" />
              <Lock v-else :size="12" class="wl-pill-icon" aria-hidden="true" />
              <span>{{ isPublicCopyActive ? t('shareCopyBadgePublic') : t('shareCopyBadgeInvited') }}</span>
            </span>
            <span v-if="compactCopyUrl" class="wl-share-copy-url">{{ compactCopyUrl }}</span>
          </span>
        </button>
        <span class="wl-share-axis-line" aria-hidden="true"></span>
      </div>

      <!-- Right section: Email access (independent from public link) -->
      <section class="wl-share-pane" data-testid="wl-share-grants-section">
        <div class="wl-share-pane-head">
          <div class="wl-share-section-title">
            <span class="wl-share-section-icon wl-share-section-icon--muted" aria-hidden="true">
              <Users :size="15" />
            </span>
            <strong>{{ t('shareEmailAccessTitle') }}</strong>
          </div>
          <span v-if="members.length" class="wl-share-count-badge">{{ members.length }}</span>
        </div>

        <form class="wl-field wl-share-invite-form" data-testid="share-invite-form" @submit.prevent="invite">
          <div class="wl-share-invite-email" data-testid="share-invite-email">
            <ContactEmailInput
              v-model="email"
              class="wl-field-control"
              required
              placeholder="friend@example.com"
              :exclude="members.map((m) => m.email ?? '')"
            />
          </div>
          <div class="wl-invite-row">
            <select
              v-model="inviteRole"
              class="wl-field-control"
              :aria-label="t('wlShareRoleEdit') + ' / ' + t('wlShareRoleRead')"
            >
              <option value="edit">{{ t('wlShareRoleEdit') }}</option>
              <option value="read">{{ t('wlShareRoleRead') }}</option>
            </select>
            <UiButton type="submit" variant="primary" :disabled="busy || !email.trim()">
              {{ t('inviteBtn') }}
            </UiButton>
          </div>
        </form>

        <div class="wl-members" aria-live="polite">
          <p v-if="!loading && members.length === 0" class="wl-hint wl-share-empty">{{ t('wlShareNoMembers') }}</p>
          <article v-for="member in members" :key="member.userId" class="wl-member">
            <span class="wl-member-who">
              <span class="wl-member-name">{{ member.name || member.email || t('wlShareMember') }}</span>
              <small v-if="member.name && member.email">{{ member.email }}</small>
            </span>
            <span class="wl-role">{{ member.role === 'edit' ? t('wlShareRoleEdit') : t('wlShareRoleRead') }}</span>
            <UiButton variant="subtle" :disabled="busy" @click="revoke(member.userId)">{{ t('wlShareRevoke') }}</UiButton>
          </article>
        </div>
      </section>
    </div>

    <!-- Non-owner (edit/read) view: read-only, never leaks owner controls or booker info -->
    <div v-else-if="!loading" class="wl-share-readonly" data-testid="wl-share-readonly">
      <p class="wl-hint wl-share-readonly-note" data-testid="share-link-note">
        {{ publicEnabled ? (publicUrl ? t('wlSharePublicHint') : t('wlShareLinkOnByOwner')) : t('wlShareLinkOff') }}
      </p>

      <button
        type="button"
        class="wl-share-copy-hub wl-share-copy-hub--horizontal"
        :class="{
          'wl-share-copy-hub--public': isPublicCopyActive,
          'wl-share-copy-hub--private': !isPublicCopyActive,
          'wl-share-copy-hub--copied': copied,
        }"
        :disabled="!activeCopyUrl"
        :title="activeCopyUrl"
        :aria-label="copyAriaLabel"
        data-testid="share-copy"
        @click="copy"
      >
        <span class="wl-share-copy-medallion" aria-hidden="true">
          <Transition name="wl-icon-morph" mode="out-in">
            <Check v-if="copied" key="check" :size="18" />
            <Copy v-else key="copy" :size="18" />
          </Transition>
        </span>
        <span class="wl-share-copy-text wl-share-copy-text--start">
          <span class="wl-share-copy-label" :class="{ 'wl-share-copy-label--copied': copied }" aria-live="polite">
            {{ copied ? t('wlShareCopied') : t('shareCopyLinkAction') }}
          </span>
          <span
            class="wl-share-copy-pill"
            :class="isPublicCopyActive ? 'wl-share-copy-pill--public' : 'wl-share-copy-pill--private'"
            data-testid="wl-share-copy-status-pill"
          >
            <Globe v-if="isPublicCopyActive" :size="12" class="wl-pill-icon" aria-hidden="true" />
            <Lock v-else :size="12" class="wl-pill-icon" aria-hidden="true" />
            <span>{{ isPublicCopyActive ? t('shareCopyBadgePublic') : t('shareCopyBadgeInvited') }}</span>
          </span>
        </span>
      </button>
    </div>
  </UiModal>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { Check, Copy, Gift, Globe, Lock, RefreshCw, Users, X } from '@lucide/vue';
import { interactiveTemplates, wishlists } from '../../api/client';
import { getPublicOrigin } from '../../api/public-origin';
import { confirmDialog } from '../../composables/appDialog';
import { useI18n } from '../../composables/useI18n';
import { buildDirectResourceUrl, formatCompactShareUrl } from '../../sharing/directUrl';
import ContactEmailInput from '../ContactEmailInput.vue';
import UiButton from '../ui/UiButton.vue';
import UiIconButton from '../ui/UiIconButton.vue';
import UiModal from '../ui/UiModal.vue';
import { useWishlistDialog } from './useWishlistDialog';

type Member = { userId: string; email?: string; name?: string; role: 'read' | 'edit' };

const props = defineProps<{ templateId: string; title: string; role: 'owner' | 'edit' | 'read'; backdropClass?: string }>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();

const modal = ref<{ root: HTMLElement | null } | null>(null);
const { trapTab } = useWishlistDialog(modal, () => emit('close'));

const resolvedRole = ref<'owner' | 'edit' | 'read' | null>(null);
const isOwner = computed(() => resolvedRole.value === 'owner');
const publicEnabled = ref(false);
const publicToken = ref<string | null>(null);
const members = ref<Member[]>([]);
const email = ref('');
const inviteRole = ref<'read' | 'edit'>('edit');
const loading = ref(true);
const busy = ref(false);
const error = ref('');
const copied = ref(false);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;

const publicUrl = computed(() => (publicToken.value ? `${getPublicOrigin()}/w/${publicToken.value}` : ''));
const directUrl = computed(() => buildDirectResourceUrl('interactive-template', props.templateId, getPublicOrigin()));
const isPublicCopyActive = computed(() => Boolean(publicEnabled.value && publicUrl.value));
const activeCopyUrl = computed(() => (isPublicCopyActive.value ? publicUrl.value : directUrl.value));
const compactCopyUrl = computed(() => formatCompactShareUrl(activeCopyUrl.value));
const copyAriaLabel = computed(() => {
  const modeLabel = isPublicCopyActive.value ? t('shareCopyBadgePublic') : t('shareCopyBadgeInvited');
  return `${t('shareCopyLinkAction')} (${modeLabel})`;
});

const messageOf = (cause: unknown, fallback: string) => (cause instanceof Error && cause.message ? cause.message : fallback);

function normalizeMember(value: any): Member | null {
  const userId = value?.userId || value?.user?.id;
  if (!userId || (value?.role !== 'read' && value?.role !== 'edit')) return null;
  return { userId, email: value?.email || value?.user?.email || '', name: value?.name || value?.user?.name || '', role: value.role };
}

async function loadMembers() {
  const response = await interactiveTemplates.permissions(props.templateId);
  members.value = (response as unknown[]).map(normalizeMember).filter(Boolean) as Member[];
}

onMounted(async () => {
  try {
    const snapshot = await wishlists.get(props.templateId);
    const effectiveRole: 'owner' | 'edit' | 'read' =
      snapshot.role === 'owner' || snapshot.role === 'edit' || snapshot.role === 'read'
        ? snapshot.role
        : props.role;
    resolvedRole.value = effectiveRole;
    publicEnabled.value = Boolean(snapshot.publicEnabled);
    publicToken.value = snapshot.publicToken ?? null;
    if (effectiveRole === 'owner') await loadMembers();
  } catch (cause) {
    error.value = messageOf(cause, t('wlShareLoadFailed'));
  } finally {
    loading.value = false;
  }
});
onBeforeUnmount(() => clearTimeout(copiedTimer));

async function run(action: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await action();
  } catch (cause) {
    error.value = messageOf(cause, t('wlShareActionFailed'));
  } finally {
    busy.value = false;
  }
}

const applyLink = (result: { publicEnabled: boolean; publicToken: string | null }) => {
  publicEnabled.value = result.publicEnabled;
  publicToken.value = result.publicToken;
};

function onToggle(event: Event) {
  const input = event.target as HTMLInputElement;
  const enabled = input.checked;
  void run(async () => {
    try {
      applyLink(await wishlists.setPublicLink(props.templateId, { enabled }));
    } catch (cause) {
      input.checked = publicEnabled.value;
      throw cause;
    }
  });
}

async function regenerate() {
  const confirmed = await confirmDialog({
    title: t('wlShareRegenerateTitle'),
    message: t('wlShareRegenerateMessage'),
    confirmLabel: t('wlShareRegenerate'),
    danger: true,
  });
  if (!confirmed) return;
  await run(async () => applyLink(await wishlists.setPublicLink(props.templateId, { enabled: true, regenerate: true })));
}

async function copy() {
  const url = activeCopyUrl.value;
  if (!url) return;
  try {
    await navigator.clipboard?.writeText(url);
  } catch {
    // Clipboard may be unavailable in non-HTTPS or test environments.
  }
  copied.value = true;
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => { copied.value = false; }, 1600);
}

const invite = () => run(async () => {
  const target = email.value.trim();
  if (!target) return;
  await interactiveTemplates.share(props.templateId, target, inviteRole.value);
  email.value = '';
  await loadMembers();
});

const revoke = (userId: string) => run(async () => {
  await interactiveTemplates.revoke(props.templateId, userId);
  await loadMembers();
});
</script>
