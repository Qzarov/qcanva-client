<template>
  <WishlistModalShell :title="t('wlShareTitle')" wide @close="emit('close')">
    <p class="wl-hint">{{ title }}</p>
    <p v-if="error" class="wl-error" role="alert">{{ error }}</p>

    <template v-if="isOwner">
      <label class="wl-switch-row">
        <span>
          <strong>{{ t('wlSharePublic') }}</strong>
          <span class="wl-hint" style="display:block">{{ t('wlSharePublicHint') }}</span>
        </span>
        <input type="checkbox" data-testid="share-public-switch" data-autofocus :checked="publicEnabled" :disabled="busy || loading" @change="onToggle" />
      </label>
    </template>

    <div v-if="publicEnabled && publicUrl" class="wl-field">
      <label :for="`${uid}-link`">{{ t('wlShareLinkLabel') }}</label>
      <div class="wl-link-row">
        <input :id="`${uid}-link`" class="wl-input" data-testid="share-link" readonly :value="publicUrl" @focus="($event.target as HTMLInputElement).select()" />
        <button type="button" class="wl-btn wl-btn-primary" data-testid="share-copy" @click="copy">
          <component :is="copied ? Check : Copy" :size="16" aria-hidden="true" />
          <span aria-live="polite">{{ copied ? t('wlShareCopied') : t('wlShareCopy') }}</span>
        </button>
      </div>
      <button v-if="isOwner" type="button" class="wl-btn" data-testid="share-regenerate" :disabled="busy" @click="regenerate">
        <RefreshCw :size="16" aria-hidden="true" />
        <span>{{ t('wlShareRegenerate') }}</span>
      </button>
    </div>
    <p v-else-if="!isOwner && !loading" class="wl-hint" data-testid="share-link-note">{{ publicEnabled ? t('wlShareLinkOnByOwner') : t('wlShareLinkOff') }}</p>

    <template v-if="isOwner">
      <form class="wl-field" data-testid="share-invite-form" @submit.prevent="invite">
        <span class="wl-label">{{ t('wlShareInviteLabel') }}</span>
        <div class="wl-invite-row">
          <div data-testid="share-invite-email">
            <ContactEmailInput v-model="email" class="wl-input" required placeholder="friend@example.com" :exclude="members.map((m) => m.email ?? '')" />
          </div>
          <select v-model="inviteRole" class="wl-input" :aria-label="t('wlShareRoleEdit') + ' / ' + t('wlShareRoleRead')">
            <option value="edit">{{ t('wlShareRoleEdit') }}</option>
            <option value="read">{{ t('wlShareRoleRead') }}</option>
          </select>
        </div>
        <button type="submit" class="wl-btn" :disabled="busy || !email.trim()">{{ t('inviteBtn') }}</button>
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
          <button type="button" class="wl-btn" :disabled="busy" @click="revoke(member.userId)">{{ t('wlShareRevoke') }}</button>
        </article>
      </div>
    </template>
  </WishlistModalShell>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { Check, Copy, RefreshCw } from '@lucide/vue';
import { interactiveTemplates, wishlists } from '../../api/client';
import { getPublicOrigin } from '../../api/public-origin';
import { confirmDialog } from '../../composables/appDialog';
import { useI18n } from '../../composables/useI18n';
import ContactEmailInput from '../ContactEmailInput.vue';
import WishlistModalShell from './WishlistModalShell.vue';

type Member = { userId: string; email?: string; name?: string; role: 'read' | 'edit' };

const props = defineProps<{ templateId: string; title: string; role: 'owner' | 'edit' | 'read' }>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();

const uid = `wl-share-${Math.random().toString(36).slice(2, 9)}`;
const isOwner = computed(() => props.role === 'owner');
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
    const snapshot = (await wishlists.get(props.templateId)) as { publicEnabled?: boolean; publicToken?: string | null };
    publicEnabled.value = Boolean(snapshot.publicEnabled);
    publicToken.value = snapshot.publicToken ?? null;
    if (isOwner.value) await loadMembers();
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
