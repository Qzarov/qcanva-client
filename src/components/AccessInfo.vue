<template>
  <div ref="panel" class="info" data-testid="access-overview">
    <header class="info-head">
      <button v-if="page !== 'home'" :disabled="saving" class="icon previous" data-info-back :aria-label="t('back')" @click="back"><ArrowLeft :size="20" /></button>
      <h2 ref="heading" class="usp-title" tabindex="-1" :title="headingText">{{ headingText }}</h2>
      <button v-if="page === 'home' && owner" class="share" data-info-share @click="emit('share')">
        <Share2 :size="17" /><span>{{ t('driveShare') }}</span>
      </button>
      <button class="icon close" :disabled="saving" data-testid="usp-close-btn" :aria-label="t('close')" @click="emit('close')"><X :size="21" /></button>
    </header>

    <div ref="scroll" class="usp-body ui-modal-scroll">
      <div v-if="error || mutationError" role="alert" class="message">{{ mutationError || t('accessFailed') }} <button class="text" @click="retry">{{ t(mutationError ? 'refresh' : 'retry') }}</button></div>
      <div v-else-if="!data" class="message" role="status">{{ t('accessChecking') }}</div>
      <div v-else :key="page" class="content" :class="{ backwards }">
        <template v-if="data.audience === 'recipient'">
          <section>
            <h3>{{ t('accessMine') }}</h3>
            <div class="row"><Eye :size="20" /><span>{{ roleText(data.self.maxEffectiveRole) }}</span></div>
            <div class="row"><span class="avatar">{{ initials(data.owner.name) }}</span><span>{{ data.owner.name }}</span><span class="meta">{{ t('accessOwner') }}</span></div>
          </section>
          <section v-for="source in data.sources" :key="source.id">
            <h3>{{ t('accessThrough') }}</h3>
            <a class="row" :href="safeUrl(source.href)"><component :is="icon[source.kind]" :size="21" /><span>{{ name(source) }}</span>
              <span class="meta">{{ recipientPath(source) }}</span><ArrowUpRight v-if="safeUrl(source.href)" :size="17" /></a>
            <div v-for="m in participants(source.id)" :key="m.id" class="row"><span class="avatar blue">{{ initials(m.name) }}</span>
              <span>{{ m.name }}</span><span class="meta">{{ m.role ? roleText(m.role) : t('accessSpaceMember') }}</span></div>
          </section>
        </template>

        <template v-else-if="page === 'home'">
          <section v-if="data.people.length || data.pending.length">
            <h3>{{ t('accessPeople') }}</h3>
            <button v-for="(p,i) in data.people" :key="p.id" class="row" :data-person="p.id" @click="choosePerson(p)">
              <span class="avatar" :class="{blue:i%2}">{{ initials(p.name) }}</span>
              <span class="name">{{ p.name }}</span><span class="meta">{{ roleText(p.maxEffectiveRole) }}</span><ChevronRight />
            </button>
            <button v-for="invite in data.pending" :key="invite.id + invite.sourceId" class="row" data-pending @click="chooseInvite(invite)">
              <span class="avatar waiting"><Clock3 :size="17" /></span><span class="name">{{ invite.name }}</span>
              <span class="meta">{{ t('accessWaiting') }}</span><ChevronRight />
            </button>
          </section>
          <section v-if="sources.length">
            <h3>{{ t('accessThrough') }}</h3>
            <button v-for="s in sources" :key="s.id" class="row" :data-source="s.kind" @click="chooseSource(s)">
              <span class="symbol"><component :is="icon[s.kind]" :size="21" :stroke-width="1.8" /></span>
              <span class="name">{{ name(s) }}</span><span class="meta">{{ kind(s) }}</span><ChevronRight />
            </button>
          </section>
          <div v-if="!data.people.length && !data.links.length && !publication" class="message"><LockKeyhole :size="19" />{{ t('accessOnlyYouLong') }}</div>
        </template>

        <template v-else-if="page === 'person' && person">
          <section>
            <h3>{{ t('accessByPerson') }}</h3>
            <button v-for="path in person.paths" :key="path.sourceId" class="row" :data-path="path.sourceId" @click="edit(person, path)">
              <span class="symbol"><component :is="icon[lookup(path).kind]" :size="21" /></span>
              <span>{{ name(lookup(path)) }}<small v-if="!path.applies">{{ t('accessShadowed') }}</small></span><span class="meta">{{ roleText(path.role) }}</span><ChevronRight />
            </button>
          </section>
        </template>

        <template v-else-if="page === 'source' && source">
          <section v-if="source.kind === 'publication'" data-publication>
            <h3>{{ name(source) }}</h3>
            <p>{{ t('accessPublicationHint') }}</p>
          </section>
          <section v-else-if="safeUrl(source.href) || source.folderTitle || source.kind === 'space'">
            <a v-if="safeUrl(source.href)" class="row" :href="safeUrl(source.href)"><span class="symbol"><component :is="icon[source.kind]" :size="21" /></span>
              <span>{{ openText(source) }}</span><ArrowUpRight :size="18" /></a>
            <p v-if="source.kind === 'space'">{{ t('accessSourceItems') }}</p>
            <p v-if="source.kind === 'space_source' && source.folderTitle">{{ t('accessSourceFolder').replace('{name}', source.folderTitle) }}</p>
          </section>
          <section v-if="members.length">
            <h3>{{ t('accessPeople') }}</h3>
            <button v-for="(m,i) in members" :key="m.id" class="row" :data-member="m.id" @click="edit(m, m.path)">
              <span class="avatar" :class="{blue:i%2}">{{ initials(m.name) }}</span>
              <span>{{ m.name }}</span><span class="meta">{{ roleText(m.path.containerRole || m.path.role) }}</span><ChevronRight />
            </button>
          </section>
          <section v-for="link in links" :key="link.id">
            <h3>{{ t(link.kind === 'native' ? 'accessNativeLink' : link.kind === 'wishlist_public' ? 'accessWishlistLink' : 'accessViaLink') }}</h3>
            <div class="row"><Link2 :size="20" /><span>
              {{ t(link.authRequired ? 'accessLinkAuth' : 'accessLinkOpen') }}
              <small v-if="link.passwordRequired">{{ t('sharePasswordActiveShort') }}</small>
              <small v-if="link.expiresAt">{{ t('shareExpiryUntil').replace('{date}', new Date(link.expiresAt).toLocaleDateString(locale)) }}</small>
            </span><span class="meta">{{ roleText(link.role) }}</span></div>
            <button v-if="canChangeLink(link) && link.kind === 'public'" class="row text" data-link-mode
              @click="ask(link.authRequired ? 'publish' : 'restrict', undefined, link)">
              {{ t(link.authRequired ? 'accessPublish' : 'accessRestrict') }}
            </button>
            <button v-if="canChangeLink(link)" class="row danger" data-revoke-source @click="ask('revoke', undefined, link)">
              <Unlink :size="18" />{{ t('accessRevokeLink') }}
            </button>
          </section>
          <section v-if="canDetach">
            <button class="row danger" data-revoke-source @click="ask('detach')"><Unlink :size="18" />
              {{ t(source.spaceSourceId ? 'accessRemoveSource' : 'accessRemoveItem') }}
            </button>
          </section>
        </template>

        <template v-else-if="page === 'edit' && person && source && path">
          <section>
            <h3>{{ scopeName }}</h3>
            <p v-if="!path.applies">{{ t('accessShadowed') }}</p>
            <button v-for="role in choices" :key="role" class="row" :data-role="role" :disabled="!canChangePerson"
              :aria-pressed="role === (path.containerRole || path.role)" @click="role !== (path.containerRole || path.role) && ask('role',role)">
              <component :is="role === 'editor' ? Pencil : role === 'contributor' ? Plus : Eye" :size="19" />
              <span>{{ roleText(role) }}</span><Check v-if="role === (path.containerRole || path.role)" class="check" :size="20" />
            </button>
            <p v-if="!canChangePerson">{{ t('accessReadOnly') }}</p>
            <p v-if="isSpace">{{ t('accessSpaceHint') }}</p>
          </section>
          <section v-if="canChangePerson"><button class="row danger" data-revoke @click="ask('revoke')"><UserMinus :size="19" />{{ t('accessRemovePerson') }}</button></section>
        </template>
        <template v-else-if="page === 'pending' && pending">
          <section>
            <h3>{{ t('accessInvitation') }} · {{ scopeName }}</h3>
            <div class="row"><Eye :size="19" />{{ roleText(pending.role) }}<span class="meta">{{ t('accessWaiting') }}</span></div>
          </section>
          <section v-if="canCancel"><button class="row danger" data-revoke @click="ask('cancel')"><UserMinus :size="19" />{{ t('accessCancelInvite') }}</button></section>
        </template>
        <section v-else-if="page === 'confirm' && mutation" class="confirm">
          <p>{{ impact }}</p>
          <p v-if="spaceLoss" data-space-loss>{{ t('accessSpaceLoss') }}</p>
          <p v-if="restoresEdit" data-restores-edit>{{ restoresEdit }}</p>
          <p v-if="publication">{{ name(publication) }}. {{ t('accessPublicationHint') }}</p>
          <p v-if="remaining">{{ remaining }}</p>
          <div class="actions">
            <button class="cancel" data-cancel :disabled="saving" @click="back">{{ t('cancel') }}</button>
            <button class="apply" :class="{ destructive: destructive || spaceLoss || restoresEdit }" data-confirm :disabled="saving" @click="apply">
              {{ t(saving ? 'accessSaving' : mutation.action === 'cancel' ? 'accessCancelInvite' : destructive ? 'accessRevoke' : 'accessApply') }}
            </button>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, toRef, watch } from 'vue';
import { ArrowLeft, ArrowUpRight, Check, ChevronRight, Clock3, Cloud, Eye, Folder, Globe2, Link2, LockKeyhole, Pencil, Plus, Share2, Unlink, User, UserMinus, X } from '@lucide/vue';
import SpaceIcon from './SpaceIcon.vue';
import { sharesApi, type ShareGrantRole as Role } from '../api/shares';
import { spacesApi } from '../api/spaces';
import { useI18n } from '../composables/useI18n';
import { sanitizeInternalRoute } from '../notifications/handleDisplay';
import {
  invalidateAccessContext, useAccessContext, type AccessTarget, type AccessSource as Source, type AccessPath as Path,
  type AccessPerson as Person, type AccessInvite as Invite, type AccessLink as Link,
} from '../sharing/accessContext';

type Screen = 'home' | 'person' | 'source' | 'edit' | 'pending' | 'confirm';
type Mutation = { action: 'role' | 'revoke' | 'cancel' | 'restrict' | 'publish' | 'detach'; role?: Role; link?: Link };

const props = defineProps<{ target: AccessTarget; title: string }>();
const emit = defineEmits<{ close: []; share: [] }>();
const { t, locale } = useI18n();
const { data, error, reload } = useAccessContext(toRef(props, 'target'));
const owner = computed(() => data.value?.audience === 'owner' ? data.value : undefined);
const mutationError = ref('');
const saving = ref(false), backwards = ref(false);
const source = shallowRef<Source>(), person = shallowRef<Person>(), path = shallowRef<Path>(), pending = shallowRef<Invite>();
const mutation = shallowRef<Mutation>();
const stack = ref<Screen[]>([]);
const scroll = ref<HTMLElement>(), heading = ref<HTMLElement>();
const page = computed<Screen>(() => stack.value[stack.value.length - 1] || 'home');
const icon = { folder: Folder, space: SpaceIcon, space_source: SpaceIcon, share_bundle: Link2, yandex: Cloud, direct: User, publication: Globe2 };
const roleText = (role: Role) => t(role === 'editor' ? 'shareRoleEditor' : role === 'contributor' ? 'accessContributor' : 'shareRoleViewer');
const initials = (value: string) => value.trim().split(/\s+/).slice(0, 2).map(x => x[0]).join('');
const byId = computed(() => new Map(data.value?.sources.map(s => [s.id, s])));
const lookup = (p: Pick<Path, 'sourceId'>) => byId.value.get(p.sourceId)!;
const publication = computed(() => data.value?.sources.find(s => s.kind === 'publication'));
const name = (s: Source) => s.kind === 'direct' ? t('accessViaDirect')
  : s.kind === 'publication' ? t(s.publication === 'public' ? 'accessPublicationPublic' : 'accessPublicationSignedIn') : s.title;
const kind = (s: Source) => {
  if (s.kind === 'publication') return t('accessPublished');
  if (s.kind === 'folder') return t('group');
  if (s.kind === 'yandex') return t('yandexDisk');
  if (s.kind === 'share_bundle') return t('accessBundle');
  if (s.kind === 'direct') return t('accessViaLink');
  return 'Space';
};
const openText = (s: Source) => t(s.kind === 'folder' ? 'accessOpenFolder' : s.kind === 'share_bundle' ? 'accessOpenBundle' :
  s.kind === 'yandex' ? 'accessOpenDisk' : 'accessOpenSpace');
const safeUrl = (href?: string) => href ? sanitizeInternalRoute(href) || undefined : undefined;
function recipientPath(s: Source) {
  const grant = data.value?.audience === 'recipient' && data.value.self.paths.find(p => p.sourceId === s.id);
  return !grant ? kind(s) : (s.kind === 'direct' ? '' : kind(s) + ' · ') + roleText(grant.role);
}
const participants = (id: string) => data.value?.audience === 'recipient'
  ? data.value.sharedSpaces.find(s => s.spaceId === id)?.participants ?? [] : [];
const sources = computed(() => {
  const graph = owner.value;
  if (!graph) return [];
  const linked = new Set(graph.links.map(l => l.sourceId));
  return graph.sources.filter(s => s.kind !== 'direct' || linked.has(s.id));
});
const members = computed(() => owner.value?.people.flatMap(p =>
  p.paths.filter(x => x.sourceId === source.value?.id).map(grant => ({ ...p, path: grant }))) ?? []);
const links = computed(() => owner.value?.links.filter(l => l.sourceId === source.value?.id) ?? []);
const isSpace = computed(() => source.value?.targetType === 'space' || source.value?.kind === 'space' || source.value?.kind === 'space_source');
const choices = computed<Role[]>(() => isSpace.value ? ['viewer', 'contributor']
  : source.value?.targetType === 'yandex_ref' ? ['viewer'] : ['viewer', 'editor']);
const scopeName = computed(() => source.value?.kind === 'direct' ? t('accessViaDirect') : source.value ? kind(source.value) + ' · ' + name(source.value) : '');
const scopeTitle = computed(() => source.value?.kind === 'direct' ? props.title : source.value?.title ?? '');
const canManage = computed(() => !!(owner.value && source.value?.canManage && source.value.targetType && source.value.targetId));
const canChangePerson = computed(() => canManage.value && path.value?.canManage && person.value?.id);
const canCancel = computed(() => canManage.value && pending.value?.canManage && pending.value.id);
// The author of a contribution can detach it even without managing the Space.
const canDetach = computed(() => !!(owner.value && source.value?.targetType === 'space' && source.value.targetId
  && (source.value.spaceSourceId || source.value.removeItem)));
function canChangeLink(link: Link) {
  if (!link.canManage || !source.value?.canManage) return false;
  return link.kind === 'native' ? !!source.value.path : link.kind === 'public' && canManage.value;
}
const destructive = computed(() => ['cancel', 'revoke', 'detach'].includes(mutation.value?.action || ''));
const headingText = computed(() => {
  if (page.value === 'confirm') return t(mutation.value?.action === 'cancel' ? 'accessCancelQuestion' : destructive.value ? 'accessRevokeQuestion' : 'accessChangeQuestion');
  if (page.value === 'source' && source.value) return source.value.kind === 'direct' ? props.title : name(source.value);
  if (page.value === 'pending') return pending.value?.name || '';
  if (page.value === 'person' || page.value === 'edit') return person.value?.name || '';
  return props.title;
});

function reset() {
  stack.value = [];
  source.value = person.value = path.value = pending.value = mutation.value = undefined;
}
watch(data, reset, { flush: 'sync' });
function retry() {
  mutationError.value = '';
  reload();
}
function focusHeader() {
  void nextTick(() => {
    scroll.value?.scrollTo?.(0, 0);
    heading.value?.focus({ preventScroll: true });
  });
}
function go(next: Screen) {
  backwards.value = false;
  stack.value.push(next);
  focusHeader();
}
function back() {
  if (saving.value) return true;
  if (!stack.value.length) return false;
  backwards.value = true;
  stack.value.pop();
  focusHeader();
  return true;
}
defineExpose({ back });
function choosePerson(p: Person) {
  person.value = p;
  if (p.paths.length === 1) edit(p, p.paths[0]!);
  else go('person');
}
function chooseSource(s: Source) {
  source.value = s;
  go('source');
}
function chooseInvite(invite: Invite) {
  pending.value = invite;
  source.value = lookup(invite);
  go('pending');
}
function edit(p: Person, grant: Path) {
  person.value = p;
  path.value = grant;
  source.value = lookup(grant);
  go('edit');
}
function ask(action: Mutation['action'], role?: Role, link?: Link) {
  if (saving.value || !owner.value || !source.value) return;
  mutation.value = { action, role, link };
  go('confirm');
}
const impact = computed(() => {
  const m = mutation.value, s = source.value;
  if (!s || !m) return '';
  const title = scopeTitle.value;
  const scope = t(isSpace.value ? 'accessScopeSpace' : s.targetType === 'folder' || s.kind === 'yandex' ? 'accessScopeFolder' : 'accessScopeItem').replace('{name}', title);
  if (m.action === 'cancel') return t('accessImpactCancel').replace('{person}', pending.value!.name).replace('{scope}', scope);
  if (m.link) return t(m.action === 'publish' ? 'accessImpactPublish' : m.action === 'restrict' ? 'accessImpactRestrict' : 'accessImpactDisable').replace('{name}', title);
  if (m.action === 'detach') return t(s.spaceSourceId ? 'accessImpactDisconnect' : 'accessImpactRemove').replace('{folder}', s.folderTitle || title).replace('{name}', title);
  if (m.role) return t('accessImpactRole').replace('{person}', person.value!.name).replace('{scope}', scope).replace('{role}', roleText(m.role));
  return t(isSpace.value ? 'accessImpactSpace' : s.targetType === 'folder' || s.kind === 'yandex' ? 'accessImpactFolder' : 'accessImpactRevoke')
    .replace('{person}', person.value!.name).replace('{name}', title);
});
const spaceLoss = computed(() => {
  const m = mutation.value;
  return isSpace.value && !!person.value && !!path.value && !m?.link
    && (m?.action === 'revoke' || (m?.action === 'role' && m.role === 'viewer' && (path.value.containerRole ?? path.value.role) !== 'viewer'));
});
const restoresEdit = computed(() => {
  const m = mutation.value, current = path.value, p = person.value;
  if (m?.action !== 'revoke' || m.link || !p || !current?.applies || current.role !== 'viewer'
    || p.maxEffectiveRole === 'editor' || (source.value?.kind !== 'folder' && source.value?.targetType !== 'folder')) return '';
  // Folder paths arrive nearest first. Only the next enclosing folder takes over.
  const next = p.paths.find(other => !other.applies && lookup(other).kind === 'folder');
  return next?.role === 'editor'
    ? t('accessRestoreEdit').replace('{person}', p.name).replace('{name}', name(lookup(next))) : '';
});
const remaining = computed(() => {
  const m = mutation.value, graph = owner.value, s = source.value;
  if (!m || !graph || !s || m.action === 'cancel') return '';
  if (m.link || m.action === 'detach') {
    if (!destructive.value) return '';
    const hasLinks = graph.links.some(l => m.link ? l.id !== m.link.id : l.sourceId !== s.id);
    const hasPeople = graph.people.some(p => p.paths.some(x => m.link || x.sourceId !== s.id));
    return [hasPeople ? t('accessPeopleRemain') : '', hasLinks ? t('accessLinkRemains') : ''].filter(Boolean).join(' ');
  }
  // All paths of one Space derive from the same grant, even if it has several sources.
  const other = person.value?.paths.filter(p => {
    if (p.sourceId === s.id) return false;
    const candidate = lookup(p);
    return !(s.targetType === 'space' && s.targetId && candidate.targetType === 'space' && candidate.targetId === s.targetId);
  }) ?? [];
  if (m.action === 'role') {
    const stronger = other.find(p => p.role === 'editor' && p.applies);
    if (m.role !== 'editor' && stronger) return t('accessKeepEdit').replace('{name}', name(lookup(stronger)));
    if (m.role === 'contributor' && props.target.targetType !== 'space') return t('accessKeepView');
    return '';
  }
  const otherNames = [...new Set(other.map(p => name(lookup(p))))].join(', ');
  return [
    otherNames ? t('accessPathsRemain').replace('{names}', otherNames) : '',
    graph.links.length ? t('accessLinkRemains') : '',
  ].filter(Boolean).join(' ');
});

async function apply() {
  const m = mutation.value, s = source.value;
  if (!owner.value || !s || !m || saving.value) return;
  saving.value = true;
  try {
    const { targetType, targetId } = s;
    if (m.link?.kind === 'native' && m.action === 'revoke' && s.path && canChangeLink(m.link)) {
      await sharesApi.unpublishYandexNative(s.path);
    } else if (m.action === 'detach' && canDetach.value && targetId) {
      if (s.spaceSourceId) await spacesApi.removeSource(targetId, s.spaceSourceId);
      else if (s.removeItem) await spacesApi.removeItems(targetId, s.removeItem);
    } else if (!canManage.value || !targetType || !targetId) {
      throw new Error();
    } else if (m.link && canChangeLink(m.link) && m.link.kind === 'public') {
      if (m.action === 'revoke') await sharesApi.revokeLink(m.link.id);
      else {
        const current = await sharesApi.getState({ targetType, targetId });
        if (current.link?.id !== m.link.id || mutation.value !== m) {
          reset();
          mutationError.value = t('accessInvalid');
          return;
        }
        await sharesApi.upsertLink({ targetType, targetId, expectedLinkId: m.link.id, authRequired: m.action === 'restrict' });
      }
    } else if (m.action === 'cancel' && canCancel.value) {
      const invite = pending.value;
      if (!invite?.invitationId) {
        reset();
        mutationError.value = t('accessInvalid');
        return;
      }
      await sharesApi.removeGrant({
        targetType, targetId, userId: invite.id, pendingOnly: true, expectedInvitationId: invite.invitationId,
      });
    } else if (!m.link && canChangePerson.value && (m.action === 'role' || m.action === 'revoke')) {
      const grant = { targetType, targetId, userId: person.value!.id };
      if (m.action === 'revoke') await sharesApi.removeGrant(grant);
      else if (m.role && choices.value.includes(m.role)) await sharesApi.updateGrant({
        ...grant, role: targetType === 'space' && m.role === 'contributor' ? 'editor' : m.role,
      });
    } else throw new Error();
    backwards.value = true;
    invalidateAccessContext();
    focusHeader();
  } catch (err) {
    reset();
    mutationError.value = t((err as { status?: number })?.status === 409 ? 'accessInvalid' : 'shareActionFailed');
  } finally {
    saving.value = false;
  }
}

// Resize the same sheet between levels, starting at its current visible size.
const panel = ref<HTMLElement>();
let transition:Animation|undefined;
watch(page,async () => {
  const el=panel.value;
  if (!el || !el.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
  const height=el.getBoundingClientRect().height;
  transition?.cancel();
  const before=page.value;
  await nextTick();
  if (!el.isConnected || page.value!==before) return;
  const target=el.getBoundingClientRect().height;
  if (Math.abs(height-target)<2) return;
  transition=el.animate([{height:height+'px'},{height:target+'px'}],{
    duration:235,easing:getComputedStyle(el).getPropertyValue('--ease-out').trim() || 'ease-out'
  });
});

onBeforeUnmount(() => transition?.cancel());
</script>

<style scoped>
.info {
  --quiet: color-mix(in srgb, var(--ui-text) 70%, var(--ui-modal-surface));
  --edge: 24px;
  --gap: 12px;
  display:flex; flex-direction:column; min-height:0; overflow:hidden;
  font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", sans-serif;
  font-size:15px; line-height:1.4; letter-spacing:-.015em; color:var(--ui-text);
  -webkit-font-smoothing:antialiased;
}
.info :is(button,a) {
  cursor:pointer; border:0; text-decoration:none; color:inherit; background:transparent;
  font:inherit; letter-spacing:inherit; text-align:left; margin:0; padding:0; -webkit-tap-highlight-color:transparent;
  transition:background-color 140ms var(--ease-out), color 140ms var(--ease-out), transform 150ms var(--ease-out);
}
.info :is(button,a):active { transform:scale(.983) }
.info :is(button,a):disabled { opacity:.55;cursor:default }
.info-head { display:flex; align-items:center; flex:none; padding:13px calc(var(--edge) - 12px) 13px var(--edge); gap:8px; border-bottom:1px solid var(--ui-modal-divider) }
h2,h3,p { margin:0; color:inherit }
h2 { flex:1; font-size:20px; font-weight:630; letter-spacing:-.035em; line-height:1.28; white-space:nowrap; min-width:0; text-overflow:ellipsis; overflow:hidden; outline:none }
h3 { font-size:16px; font-weight:625; letter-spacing:-.025em; padding:0 0 7px }
.info .icon, .info .share { display:flex; align-items:center; justify-content:center; width:44px; min-height:44px; border-radius:50%; color:var(--quiet); flex:none }
.info .previous { margin-left:-12px }
.info .share { gap:8px; padding:0 7px; border-radius:10px; width:auto; font-size:14px; font-weight:550; color:var(--ui-accent-strong) }
.usp-body { min-height:0; overflow-y:auto; overscroll-behavior:contain; padding:0 var(--edge) max(8px, env(safe-area-inset-bottom)); }
.content { --shift: 6px; animation: enter 190ms var(--ease-out) }
.content.backwards { --shift:-6px }
section { padding:19px 0 11px }
section + section { border-top:1px solid var(--ui-modal-divider); padding-top:17px }
section:has(> .danger:only-child) { padding-block:8px }
.info .row {
  display:flex; align-items:center; gap:var(--gap); width:calc(100% + 20px); min-height:49px;
  margin-inline:-10px; padding:7px 10px; border-radius:11px; box-sizing:border-box; font-weight:475;
}
.row > span:not(.avatar,.symbol,.meta) { min-width:0; overflow-wrap:anywhere; flex:1 }
.row > svg { flex:none }
.row > svg:last-child:not(:first-child) { margin-left:auto; color:var(--quiet) }
.row > .meta + svg:last-child { margin-left:-7px; width:16px; height:16px; opacity:.75 }
.row small { display:block; color:var(--quiet); font-weight:400; font-size:13px; margin-top:3px }
.meta { max-width:45%; overflow-wrap:anywhere; text-align:end; flex:none; margin-left:auto; font-size:14px; font-weight:420; color:var(--quiet); letter-spacing:-.01em }
.symbol,.avatar { flex:0 0 33px; height:33px; display:grid; place-items:center; color:var(--quiet) }
.avatar { border-radius:50%; font-size:13px; font-weight:580; letter-spacing:-.03em;
  background:color-mix(in srgb,#b89af2 26%,transparent); color:color-mix(in srgb,var(--ui-text) 69%,#935adf) }
.avatar.blue { background:color-mix(in srgb,#72addc 24%,transparent); color:color-mix(in srgb,var(--ui-text) 68%,#3088ca) }
.avatar.waiting { background:var(--ui-surface-subtle); color:var(--quiet) }
.info .text,.row > .check:last-child { color:var(--ui-accent-strong); font-weight:530 }
.info .danger { color:var(--ui-danger-foreground); font-weight:520 }
p,.message { display:flex; align-items:center; gap:10px; color:var(--quiet); padding:7px 0; line-height:1.5; overflow-wrap:anywhere }
.message { padding:24px 0 }
.confirm p:first-child { color:var(--ui-text); padding-top:0 }
.actions { display:flex; align-items:center; justify-content:flex-end; gap:10px; padding:17px 0 2px }
.actions button { min-height:44px; padding:9px 16px; border-radius:12px; font-weight:560; font-size:15px; text-align:center }
.actions .cancel { background:var(--ui-surface-subtle) }
.actions .apply { color:var(--ui-brand-on); background:var(--ui-brand) }
.actions .destructive { color:var(--ui-danger-on); background:var(--ui-danger) }
@media (hover:hover) and (pointer:fine) {
  .info :is(a,button):not(.apply):hover { background:var(--ui-surface-subtle) }
  .info .danger:hover { background:var(--ui-danger-soft) }
}
@media (max-width:759px) {
  .info { --edge:20px; --gap:10px }
  .info-head { padding-block:6px 10px; gap:4px }
  h2 { font-size:19px }
  .info .share { gap:6px }
  .info .row { min-height:52px }
  .usp-body { padding-bottom:calc(12px + env(safe-area-inset-bottom,0px)) }
}
@media (max-width:374px) {
  .info { --edge:16px; --gap:8px }
  .meta { max-width:42%; overflow-wrap:anywhere; text-align:right }
  .info .share span { position:absolute; clip-path:inset(50%); width:1px; height:1px; overflow:hidden }
  .info .share { width:44px }
}
@keyframes enter { from { opacity:0; transform:translateX(var(--shift)) } }
@media (prefers-reduced-motion:reduce) {
  .info :is(button,a),.content { animation:none; transition:none; transform:none }
}
</style>
