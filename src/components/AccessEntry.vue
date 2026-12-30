<template>
  <Teleport :to="host || 'body'" :disabled="inline">
    <Transition name="entry" mode="out-in" @after-enter="returnFocus">
      <button v-if="target && item && (!opened || inline) && (inline || host)" :key="item.id" type="button" ref="trigger"
        class="access-entry" :class="{ inline, onObject: !inline, inRow }"
        data-access-entry :data-access-status="status"
        @pointerdown.stop @mousedown.stop @touchstart.stop @dblclick.stop @click.stop="show"
        @keydown.enter.stop @keydown.space.stop @keyup.enter.stop @keyup.space.stop
        :aria-label="label" :title="inline ? undefined : label" aria-haspopup="dialog">
        <span v-if="!inline" class="access-glass" aria-hidden="true">
          <component :is="statusIcon" :size="16" :stroke-width="1.9" />
          <span v-if="peopleCount">{{ peopleCount > 99 ? '99+' : peopleCount }}</span>
        </span>
        <template v-else>
          <span class="access-line">
            <component :is="statusIcon" :size="18" />
            <strong>{{ t(recipient ? 'accessMine' : 'access') }}</strong>
            <span>{{ expanded && status === 'shared' && !recipient ? t('accessManage') : caption }}</span>
            <ChevronRight :size="16" />
          </span>
          <span v-if="expanded && people.length" class="access-names">
            <span v-for="p in people" :key="p.key" class="access-person">
              <span>{{ p.name }}</span><span>{{ p.role }}</span>
            </span>
          </span>
          <span v-if="expanded && origins.length" class="origins">
            <span v-for="s in origins" :key="s.id" class="origin">
              <component :is="originIcon(s.kind)" :size="16" /><span>{{ s.title }}</span>
            </span>
          </span>
        </template>
      </button>
    </Transition>
  </Teleport>
  <UnifiedSharePanel v-if="opened" :open="true" v-bind="opened" show-access @close="close" />
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { ChevronRight, Lock, UsersRound, FolderOpen, Globe2, Clock3, Cloud, Link2, Ellipsis, CircleAlert } from '@lucide/vue';
import SpaceIcon from './SpaceIcon.vue';
import UnifiedSharePanel from './UnifiedSharePanel.vue';
import { useI18n } from '../composables/useI18n';
import { accessTarget, useAccessContext, type AccessItem, type AccessTarget } from '../sharing/accessContext';
import type { ShareGrantRole } from '../api/shares';

const props = defineProps<{ item?: AccessItem; gallery?: boolean; inline?: boolean; expanded?: boolean; count?: number }>();
const { t } = useI18n();
const photo = ref<AccessItem>();
const item = computed(() => props.gallery ? ((props.count ?? 0) > 1 ? undefined : photo.value) : props.item);
const target = computed(() => accessTarget(item.value));
const trigger = ref<HTMLButtonElement>();
const opened = shallowRef<AccessTarget & { title?: string; isDir: boolean }>();
const host = shallowRef<HTMLElement>();
const inRow = ref(false);
// While open, the modal owns the live query. Closing it refreshes the badge.
const { data, error } = useAccessContext(computed(() => opened.value ? undefined : target.value));
const recipient = computed(() => data.value?.audience === 'recipient' ? data.value : undefined);
const owner = computed(() => data.value?.audience === 'owner' ? data.value : undefined);
const peopleCount = computed(() => owner.value?.people.length);
const publication = computed(() => data.value?.sources.find(s => s.kind === 'publication'));
const publicationLabel = computed(() => !publication.value ? '' : t(publication.value.publication === 'public'
  ? 'accessPublicationPublic' : 'accessPublicationSignedIn'));
const status = computed(() => {
  if (recipient.value) return 'shared';
  const graph = owner.value;
  if (!graph) return undefined;
  return graph.people.length || graph.links.length || publication.value ? 'shared' : graph.pending.length ? 'pending' : 'private';
});
const statusIcon = computed(() => {
  if (status.value === 'pending') return Clock3;
  if (status.value === 'private') return Lock;
  if (status.value === 'shared') return recipient.value || peopleCount.value ? UsersRound : publication.value ? Globe2 : Link2;
  return error.value ? CircleAlert : Ellipsis;
});
const roleLabel = (role: ShareGrantRole) => t(role === 'editor' ? 'shareRoleEditor' : role === 'contributor' ? 'accessContributor' : 'shareRoleViewer');
const people = computed(() => {
  if (recipient.value) return [{ key: 'owner', name: recipient.value.owner.name, role: t('accessOwner') }];
  const graph = owner.value;
  if (!graph) return [];
  return [
    ...graph.people.map(p => ({ key: p.id, name: p.name, role: roleLabel(p.maxEffectiveRole) })),
    ...graph.pending.map(p => ({ key: p.id + ':' + p.sourceId, name: p.name, role: t('accessWaiting') })),
  ];
});
const origins = computed(() => data.value?.sources.filter(s => s.kind !== 'direct').map(s => ({
  ...s, title: s.kind === 'publication' ? publicationLabel.value : s.kind === 'space_source' ? s.title.split(' · ')[0] : s.title,
})) ?? []);
const originIcon = (kind: string) => kind === 'publication' ? Globe2 : kind === 'folder' ? FolderOpen : kind === 'yandex' ? Cloud : kind === 'share_bundle' ? Link2 : SpaceIcon;
const caption = computed(() => {
  if (recipient.value) return roleLabel(recipient.value.self.maxEffectiveRole);
  const graph = owner.value;
  if (!graph) return t(error.value ? 'accessFailed' : 'accessChecking');
  if (status.value !== 'shared') return t(graph.pending.length ? 'accessOnlyWaiting' : 'accessOnlyYou');
  const n = graph.people.length, m = graph.links.length;
  return [
    publicationLabel.value,
    n > 1 ? t('accessPeopleCount').replace('{n}', String(n)) : graph.people[0]?.name,
    m === 1 ? t('accessLinkSingle') : m ? t('accessLinksCount').replace('{n}', String(m)) : '',
  ].filter(Boolean).join(' · ');
});
const label = computed(() => [
  t(recipient.value ? 'accessMine' : status.value === 'shared' ? 'accessShared' : 'access'),
  item.value?.name, caption.value,
  ...people.value.slice(0, 2).map(p => p.name === caption.value ? p.role : p.name + ' · ' + p.role),
].filter(Boolean).join(' · '));

function show() {
  if (!target.value || !item.value) return;
  opened.value = {
    ...target.value, title: item.value.name,
    isDir: item.value.kind === 'yandex-folder' || item.value.kind === 'yandex-dir',
  };
}
let restoring = false;
function returnFocus() {
  if (!restoring || !trigger.value) return;
  restoring = false;
  trigger.value.focus({ preventScroll: true });
}
function close() {
  restoring = true;
  opened.value = undefined;
  if (props.inline) void nextTick(returnFocus);
}
function selectedObject(x: AccessItem) {
  const selected = Array.from(document.querySelectorAll<HTMLElement>('[data-select-key][data-selected="true"]'))
    .filter(el => el.getClientRects().length);
  return selected.find(el => x.key && el.dataset.selectKey === x.key)
    || selected.find(el => el.dataset.selectKey?.endsWith(':' + x.id))
    || (selected.length === 1 ? selected[0] : undefined);
}
function attach(el?: HTMLElement | null) {
  const cell = el?.querySelector<HTMLElement>('.exp-name-cell, .tree-name');
  inRow.value = !!cell;
  // The card supplies the positioning context even inside a scrolling grid.
  // Search thumbnails are native buttons, so their list item owns the control.
  host.value = cell || (el?.matches('button.sg-tile') ? el.closest<HTMLElement>('.sg-cell')
    : el?.matches('article, div') ? el : undefined) || undefined;
}
function place() {
  if (props.inline) return;
  const current = item.value;
  attach(!current ? undefined : props.gallery ? markedPhoto() : selectedObject(current));
}
watch(() => item.value?.id, place, { flush: 'post' });
function markedPhoto() {
  return document.querySelector<HTMLElement>('.pf-tile.is-checked, .sg-tile.sel, .sg-tile[data-selected="true"]')
    || document.querySelector<HTMLElement>('.pf-tile.is-current, .sg-tile.cur');
}
function syncSelection() {
  frame = 0;
  if (props.gallery) {
    const el = markedPhoto();
    const id = el?.dataset.fileId;
    if (id !== photo.value?.id) photo.value = id ? {id, name:el?.getAttribute('aria-label')?.split(',')[0] || id} : undefined;
  }
  place();
}
let frame = 0;
function schedule() {
  if (!frame) frame = requestAnimationFrame(syncSelection);
}
let observer: MutationObserver | undefined;
onMounted(() => {
  if (props.inline) return;
  const feed = document.querySelector('.dp-main') || document.querySelector('.dp') || document.body;
  observer = new MutationObserver(schedule);
  observer.observe(feed, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: props.gallery ? ['class', 'aria-pressed', 'data-file-id'] : ['data-selected', 'data-select-key'],
  });
  window.addEventListener('resize',schedule);
  syncSelection();
});
onUnmounted(() => {
  observer?.disconnect();
  if (frame) cancelAnimationFrame(frame);
  window.removeEventListener('resize',schedule);
});
</script>

<style scoped>
.access-entry {
  cursor:pointer; color:var(--ui-text); font:inherit; text-align:start;
  transition:scale 160ms var(--ease-out);
}
html[data-top-overlay] .access-entry:not(.inline),
body:has(.dp-ctx-menu, .gs-ctx-menu, .explorer-ctx-menu, .access-entry.inline, [data-photo-viewer], [data-testid="unified-share-panel"]) .access-entry:not(.inline) { display:none !important }
.access-entry.inline { width:100%; max-width:100% }
.access-entry:active { scale:.97 }
.access-entry:focus-visible { outline:2px solid var(--ui-accent); outline-offset:3px }
.access-entry {
  border:0; background:none; box-shadow:none; backdrop-filter:none; margin:0;
  min-height:44px; padding:0; touch-action:manipulation;
}
.access-entry.inline {
  display:flex; flex-direction:column; align-items:stretch; gap:0; padding:0 0 6px;
  font: 15px/1.4 Inter, system-ui, sans-serif; letter-spacing:-.015em; border-radius:10px;
  --sub:color-mix(in srgb, var(--ui-text) 70%, var(--ui-modal-surface));
}
.access-line,.access-person,.origins,.origin { display:flex; align-items:center; gap:9px }
.access-line {min-height:44px}
.access-line strong {font-size:16px;font-weight:610}
.access-line > span { font-size:14px; margin-left:auto; text-align:right; color:var(--sub); overflow-wrap:anywhere }
.access-line svg {flex:none}
.access-line svg:last-child {margin-left:-5px;color:var(--sub)}
.access-names {display:grid;gap:7px;padding:2px 0 5px}
.access-person {justify-content:space-between;align-items:baseline;overflow-wrap:anywhere}
.access-person > span:last-child {color:var(--sub); text-align:right; font-size:14px}
.origins {flex-wrap:wrap;gap:5px 16px;padding:6px 0 4px;color:var(--sub);font-size:14px}
.origin {gap:6px;min-width:0;overflow-wrap:anywhere}
.origin svg {flex:none}
.inline:hover .access-line > span {color:var(--ui-accent-strong)}
.access-entry.onObject {
  position:absolute; inset:0 auto auto 0; transform:none; transform-origin:center; z-index:var(--z-surface-decor);
  width:max-content; min-width:44px; max-width:100%; height:44px; display:grid; place-items:center;
  padding-inline:6px; border-radius:22px; user-select:none; -webkit-user-select:none;
}
:global(.sg-cell:has(> .access-entry.onObject)) { position:relative }
.pf-tile > .access-entry.onObject {
  left:auto; right:0; top:clamp(0px, 100% - 82px, 26px);
}
.q-tile:has(> .card-pin) > .access-entry.onObject {
  top:clamp(0px, (143px - 100%) * 10, 44px);
}
:global(.dashboard-recents-list .dashboard-recent-card:has(> .access-entry.onObject)) { position:relative; padding-right:106px }
.dashboard-recents-list .dashboard-recent-card > .access-entry.onObject { inset:0 42px 0 auto; margin-block:auto }
.access-entry.onObject.inRow { position:relative; inset:auto; flex:none; margin-inline-start:auto; z-index:auto }
.access-glass {
  display:inline-flex; align-items:center; justify-content:center; gap:4px; height:26px; min-width:26px;
  padding:0 6px; border-radius:999px; font-size:12px; font-weight:600; line-height:1;
  font-variant-numeric:tabular-nums; color:#293340; background:rgb(248 250 253 / 72%);
  -webkit-backdrop-filter:blur(12px) saturate(.75); backdrop-filter:blur(12px) saturate(.75);
  box-shadow:inset 0 1px 0 rgb(255 255 255 / 80%), inset 0 0 0 1px rgb(255 255 255 / 36%),
    0 0 0 .5px rgb(51 64 80 / 15%), 0 1px 3px rgb(51 64 80 / 10%);
  transition:background-color 160ms var(--ease-out);
}
.access-glass:has(> span) { padding:0 8px 0 7px }
.onObject:focus-visible {
  outline:none;
}
.onObject:focus-visible .access-glass { outline:2px solid #364657; outline-offset:1px; box-shadow:0 0 0 4px white }
.entry-leave-active { pointer-events:none }
@media (min-width:769px) and (pointer:fine) {
  .access-entry.onObject.inRow { min-height:32px; height:32px; padding-inline:2px }
}
@media (hover:hover) and (pointer:fine) {
  .access-entry:hover { border-color:var(--ui-accent) }
  .onObject:hover .access-glass { background-color:rgb(252 253 255 / 91%) }

}
@media (prefers-reduced-motion:no-preference){
 .entry-enter-active,.entry-leave-active{ transition:opacity 150ms var(--ease-out),scale 210ms var(--ease-out) }
 .entry-enter-from,.entry-leave-to { opacity:0;scale:.95 }
}
@media(prefers-reduced-motion:reduce){.access-entry,.access-glass{transition:none}}
</style>
