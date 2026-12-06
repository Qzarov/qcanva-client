<template>
  <UiModal ref="modal" class="wl-modal wl-modal-wide" :backdrop-class="backdropClass ? `wl-modal-backdrop ${backdropClass}` : 'wl-modal-backdrop'" :label="t('wlShareTitle')" @close="emit('close')" @keydown.tab="trapTab">
    <header class="wl-modal-head">
      <h2>{{ t('wlShareTitle') }}</h2>
      <UiIconButton :label="t('wlClose')" variant="clear" class="wl-close-btn" data-testid="modal-close" @click="emit('close')">
        <X :size="20" aria-hidden="true" />
      </UiIconButton>
    </header>
    <p class="wl-hint">{{ title }}</p>
    <p v-if="error" class="wl-error" role="alert">{{ error }}</p>

    <template v-if="isOwner">
      <label class="wl-switch-row">
        <span>
          <strong>{{ t('wlSharePublic') }}</strong>
          <span class="wl-hint wl-switch-hint">{{ t('wlSharePublicHint') }}</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          :aria-checked="publicEnabled"
          data-testid="share-public-switch"
          data-autofocus
          :checked="publicEnabled"
          :disabled="busy || loading"
          @change="onToggle"
        />
      </label>
    </template>

    <div v-if="publicEnabled && publicUrl" class="wl-field">
      <label :for="`${uid}-link`">{{ t('wlShareLinkLabel') }}</label>
      <div class="wl-link-row">
        <UiInput :id="`${uid}-link`" :model-value="publicUrl" input-class="wl-field-control" data-testid="share-link" readonly @focus="($event.target as HTMLInputElement).select()" />
        <UiButton variant="primary" data-testid="share-copy" @click="copy">
          <component :is="copied ? Check : Copy" :size="16" aria-hidden="true" />
          <span aria-live="polite">{{ copied ? t('wlShareCopied') : t('wlShareCopy') }}</span>
        </UiButton>
      </div>
      <UiButton v-if="isOwner" variant="subtle" data-testid="share-regenerate" :disabled="busy" @click="regenerate">
        <RefreshCw :size="16" aria-hidden="true" />
        <span>{{ t('wlShareRegenerate') }}</span>
      </UiButton>
    </div>
    <p v-else-if="!isOwner && !loading" class="wl-hint" data-testid="share-link-note">{{ publicEnabled ? t('wlShareLinkOnByOwner') : t('wlShareLinkOff') }}</p>

    <template v-if="isOwner">
      <form class="wl-field" data-testid="share-invite-form" @submit.prevent="invite">
        <span class="wl-label">{{ t('wlShareInviteLabel') }}</span>
        <div class="wl-invite-row">
          <div data-testid="share-invite-email">
            <ContactEmailInput v-model="email" class="wl-field-control" required placeholder="friend@example.com" :exclude="members.map((m) => m.email ?? '')" />
          </div>
          <select v-model="inviteRole" class="wl-field-control" :aria-label="t('wlShareRoleEdit') + ' / ' + t('wlShareRoleRead')">
            <option value="edit">{{ t('wlShareRoleEdit') }}</option>
            <option value="read">{{ t('wlShareRoleRead') }}</option>
          </select>
        </div>
        <UiButton type="submit" variant="subtle" :disabled="busy || !email.trim()">{{ t('inviteBtn') }}</UiButton>
      </form>

      <div class="wl-members" aria-live="polite">
        <span class="wl-label">{{ t('wlShareMembers') }}</span>
        <p v-if="!loading && members.length === 0" class="wl-hint">{{ t('wlShareNoMembers') }}</p>
        <article v-for="member in members" :key="member.userId" class="wl-member">
          <span>
            {{ member.name || member.email || t('wlShareMember') }}
            <small v-if="member.name && member.email">{{ member.email }}</small>
          </span>
          <span class="wl-role">{{ member.role === 'edit' ? t('wlShareRoleEdit') : t('wlShareRoleRead') }}</span>
          <UiButton variant="subtle" :disabled="busy" @click="revoke(member.userId)">{{ t('wlShareRevoke') }}</UiButton>
        </article>
      </div>
    </template>
  </UiModal>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { Check, Copy, RefreshCw, X } from '@lucide/vue';
import { interactiveTemplates, wishlists } from '../../api/client';
import { getPublicOrigin } from '../../api/public-origin';
import { confirmDialog } from '../../composables/appDialog';
import { useI18n } from '../../composables/useI18n';
import ContactEmailInput from '../ContactEmailInput.vue';
import UiButton from '../ui/UiButton.vue';
import UiIconButton from '../ui/UiIconButton.vue';
import UiInput from '../ui/UiInput.vue';
import UiModal from '../ui/UiModal.vue';
import { useWishlistDialog } from './useWishlistDialog';

type Member = { userId: string; email?: string; name?: string; role: 'read' | 'edit' };

const props = defineProps<{ templateId: string; title: string; role: 'owner' | 'edit' | 'read'; backdropClass?: string }>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();

const modal = ref<{ root: HTMLElement | null } | null>(null);
const { trapTab } = useWishlistDialog(modal, () => emit('close'));

const uid = `wl-share-${Math.random().toString(36).slice(2, 9)}`;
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
  try {
    await navigator.clipboard?.writeText(publicUrl.value);
    copied.value = true;
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => { copied.value = false; }, 1800);
  } catch {
    // Clipboard may be denied: the field is selectable as a fallback.
  }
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
