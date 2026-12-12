<template>
  <Teleport to="body" :disabled="teleportDisabled">
    <div
      v-if="open"
      class="ump-backdrop"
      data-unified-move-picker
      @click.self="emit('close')"
      @keydown.esc.stop.prevent="emit('close')"
    >
      <div
        ref="dialogEl"
        class="ump-dialog"
        role="dialog"
        aria-modal="true"
        tabindex="-1"
        :aria-label="resolvedTitle"
      >
        <header class="ump-head">
          <h2 class="ump-title" data-ump-title>{{ resolvedTitle }}</h2>
          <button
            type="button"
            class="ump-close"
            :aria-label="t('close')"
            data-ump-close
            :disabled="busy"
            @click="emit('close')"
          >
            <X :size="18" aria-hidden="true" />
          </button>
        </header>

        <div class="ump-body">
          <div class="ump-section-label">Q Space</div>
          <ul class="ump-tree" role="tree" aria-label="Q Space">
            <li
              v-for="node in qspaceNodes"
              :key="node.key"
              class="ump-row"
              :class="{ 'is-selected': selectedKey === node.key, 'is-disabled': node.disabled }"
              role="treeitem"
              :tabindex="node.disabled ? -1 : 0"
              :aria-selected="selectedKey === node.key"
              :aria-disabled="node.disabled ? 'true' : undefined"
              :aria-expanded="node.hasChildren ? expandedQspace.has(node.key) : undefined"
              :data-move-folder-option="node.key"
              :style="{ paddingLeft: `${node.depth * 18 + 8}px` }"
              @click="selectQspace(node)"
              @keydown.enter.prevent="selectQspace(node)"
              @keydown.space.prevent="selectQspace(node)"
              @keydown.right.prevent="node.hasChildren && !expandedQspace.has(node.key) && toggleQspaceExpand(node.key)"
              @keydown.left.prevent="node.hasChildren && expandedQspace.has(node.key) && toggleQspaceExpand(node.key)"
            >
              <button
                v-if="node.hasChildren"
                type="button"
                class="ump-chev"
                :aria-label="expandedQspace.has(node.key) ? t('photosPickerCollapse') : t('photosPickerExpand')"
                @click.stop="toggleQspaceExpand(node.key)"
              >
                <ChevronDown v-if="expandedQspace.has(node.key)" :size="14" aria-hidden="true" />
                <ChevronRight v-else :size="14" aria-hidden="true" />
              </button>
              <span v-else class="ump-chev-gap" aria-hidden="true"></span>
              <Home v-if="node.id === null" :size="16" class="ump-icon" aria-hidden="true" />
              <Folder v-else :size="16" class="ump-icon" aria-hidden="true" />
              <span class="ump-name">{{ node.name }}</span>
            </li>
          </ul>

          <template v-if="yandexConnected">
            <div class="ump-section-label ump-section-yandex">{{ t('yandexDisk') }}</div>
            <ul class="ump-tree" role="tree" :aria-label="t('yandexDisk')">
              <li
                v-for="node in yandexNodes"
                :key="node.key"
                class="ump-row"
                :class="{ 'is-selected': selectedKey === node.key, 'is-disabled': node.disabled }"
                role="treeitem"
                :tabindex="node.disabled ? -1 : 0"
                :aria-selected="selectedKey === node.key"
                :aria-disabled="node.disabled ? 'true' : undefined"
                :aria-expanded="node.expandable ? expandedYandex.has(node.path) : undefined"
                :data-move-folder-option="node.key"
                :style="{ paddingLeft: `${node.depth * 18 + 8}px` }"
                @click="selectYandex(node)"
                @keydown.enter.prevent="selectYandex(node)"
                @keydown.space.prevent="selectYandex(node)"
                @keydown.right.prevent="node.expandable && !expandedYandex.has(node.path) && toggleYandexExpand(node.path)"
                @keydown.left.prevent="node.expandable && expandedYandex.has(node.path) && toggleYandexExpand(node.path)"
              >
                <button
                  v-if="node.expandable"
                  type="button"
                  class="ump-chev"
                  :data-ump-yandex-expand="node.path"
                  :aria-label="expandedYandex.has(node.path) ? t('photosPickerCollapse') : t('photosPickerExpand')"
                  @click.stop="toggleYandexExpand(node.path)"
                >
                  <ChevronDown v-if="expandedYandex.has(node.path)" :size="14" aria-hidden="true" />
                  <ChevronRight v-else :size="14" aria-hidden="true" />
                </button>
                <span v-else class="ump-chev-gap" aria-hidden="true"></span>
                <Cloud v-if="node.path === '/'" :size="16" class="ump-icon" aria-hidden="true" />
                <Folder v-else :size="16" class="ump-icon" aria-hidden="true" />
                <span class="ump-name">{{ node.name }}</span>
                <span v-if="loadingYandex.has(node.path)" class="ump-loading">{{ t('loading') }}</span>
              </li>
            </ul>
          </template>
        </div>

        <footer class="ump-foot">
          <button
            type="button"
            class="ump-btn"
            data-ump-cancel
            :disabled="busy"
            @click="emit('close')"
          >
            {{ t('cancel') }}
          </button>
          <button
            type="button"
            class="ump-btn ump-btn-primary"
            data-ump-confirm
            :disabled="busy || !selectedTarget"
            @click="confirmSelection"
          >
            {{ confirmLabel }}
          </button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<script lang="ts">
export interface UnifiedMoveFolderNode {
  id: string;
  name: string;
  parentId?: string | null;
  role?: string | null;
}

export type UnifiedMoveSourceOrigin = 'qspace' | 'yandex' | 'mixed';
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { ChevronDown, ChevronRight, Cloud, Folder, Home, X } from '@lucide/vue';
import { yandexDisk, type YandexItem } from '../../api/yandexDisk';
import { registerBackHandler } from '../../composables/useBackHandler';
import { useI18n } from '../../composables/useI18n';
import { isFolderWritable } from '../../dashboard/folder-paths';

type SelectedTarget =
  | { kind: 'qspace'; folderId: string | null }
  | { kind: 'yandex'; path: string };

const props = withDefaults(defineProps<{
  open: boolean;
  title?: string;
  sourceOrigin: UnifiedMoveSourceOrigin;
  folders?: readonly UnifiedMoveFolderNode[];
  yandexConnected?: boolean;
  disabledFolderIds?: readonly string[];
  disabledYandexPaths?: readonly string[];
  initialQspaceFolderId?: string | null;
  initialYandexPath?: string | null;
  busy?: boolean;
  teleportDisabled?: boolean;
}>(), {
  title: '',
  folders: () => [],
  yandexConnected: false,
  disabledFolderIds: () => [],
  disabledYandexPaths: () => [],
  initialQspaceFolderId: undefined,
  initialYandexPath: undefined,
  busy: false,
  teleportDisabled: false,
});

const emit = defineEmits<{
  close: [];
  'select-qspace': [folderId: string | null];
  'select-yandex': [path: string];
}>();

const { t, locale } = useI18n();

const homeLabel = computed(() => {
  const translated = (t as (key: string) => string)('explorerHomeFolder');
  if (translated && translated !== 'explorerHomeFolder') return translated;
  return locale.value === 'ru' ? 'Домашняя' : 'Home';
});

const resolvedTitle = computed(() => {
  if (props.title) return props.title;
  return locale.value === 'ru' ? 'Куда переместить' : 'Move to';
});

const disabledQspaceSet = computed(() => new Set(props.disabledFolderIds ?? []));
const disabledYandexSet = computed(() => new Set(props.disabledYandexPaths ?? []));

const writableFolders = computed(() =>
  (props.folders ?? []).filter((f) => Boolean(f && f.id && isFolderWritable(f))),
);

type QspaceNode = {
  key: string;
  id: string | null;
  name: string;
  depth: number;
  hasChildren: boolean;
  disabled: boolean;
};

const expandedQspace = ref<Set<string>>(new Set(['qspace:root']));

const qspaceNodes = computed<QspaceNode[]>(() => {
  const writableIds = new Set(writableFolders.value.map((f) => f.id));
  const byParent = new Map<string | null, UnifiedMoveFolderNode[]>();
  for (const f of writableFolders.value) {
    const rawPid = f.parentId ?? null;
    const pid = rawPid && writableIds.has(rawPid) ? rawPid : null;
    const list = byParent.get(pid) ?? [];
    list.push(f);
    byParent.set(pid, list);
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name, locale.value === 'ru' ? 'ru' : 'en'));
  }

  const rootKids = byParent.get(null) ?? [];
  const out: QspaceNode[] = [
    {
      key: 'qspace:root',
      id: null,
      name: homeLabel.value,
      depth: 0,
      hasChildren: rootKids.length > 0,
      disabled: disabledQspaceSet.value.has('root') || disabledQspaceSet.value.has(''),
    },
  ];

  const walk = (parentId: string | null, depth: number, visited: Set<string>, parentDisabled: boolean) => {
    for (const child of byParent.get(parentId) ?? []) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      const key = `qspace:${child.id}`;
      const kids = byParent.get(child.id) ?? [];
      const isDisabled = parentDisabled || disabledQspaceSet.value.has(child.id);
      out.push({
        key,
        id: child.id,
        name: child.name,
        depth,
        hasChildren: kids.length > 0,
        disabled: isDisabled,
      });
      if (expandedQspace.value.has(key) && kids.length > 0) {
        walk(child.id, depth + 1, visited, isDisabled);
      }
    }
  };

  if (expandedQspace.value.has('qspace:root')) {
    walk(null, 1, new Set(), false);
  }
  return out;
});

function toggleQspaceExpand(key: string): void {
  const next = new Set(expandedQspace.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  expandedQspace.value = next;
}

type YandexNode = {
  key: string;
  path: string;
  name: string;
  depth: number;
  expandable: boolean;
  disabled: boolean;
};

const expandedYandex = ref<Set<string>>(new Set());
const loadingYandex = ref<Set<string>>(new Set());
const yandexChildren = ref<Record<string, YandexItem[]>>({});

async function loadYandexChildren(path: string): Promise<void> {
  if (path in yandexChildren.value || loadingYandex.value.has(path)) return;
  const nextLoading = new Set(loadingYandex.value);
  nextLoading.add(path);
  loadingYandex.value = nextLoading;
  try {
    const res = await yandexDisk.list(path, { limit: 200 });
    const dirs = (res?.items ?? [])
      .filter((item) => item.type === 'dir')
      .sort((a, b) => a.name.localeCompare(b.name, locale.value === 'ru' ? 'ru' : 'en'));
    yandexChildren.value = { ...yandexChildren.value, [path]: dirs };
  } catch {
    yandexChildren.value = { ...yandexChildren.value, [path]: [] };
  } finally {
    const done = new Set(loadingYandex.value);
    done.delete(path);
    loadingYandex.value = done;
  }
}

function toggleYandexExpand(path: string): void {
  const next = new Set(expandedYandex.value);
  if (next.has(path)) {
    next.delete(path);
    expandedYandex.value = next;
  } else {
    next.add(path);
    expandedYandex.value = next;
    void loadYandexChildren(path);
  }
}

const yandexNodes = computed<YandexNode[]>(() => {
  if (!props.yandexConnected) return [];
  const out: YandexNode[] = [];
  const walk = (path: string, name: string, depth: number, parentDisabled: boolean) => {
    const kids = yandexChildren.value[path];
    const isDisabled = parentDisabled || disabledYandexSet.value.has(path);
    out.push({
      key: `yandex:${path}`,
      path,
      name,
      depth,
      expandable: kids === undefined || kids.length > 0,
      disabled: isDisabled,
    });
    if (expandedYandex.value.has(path) && kids) {
      for (const dir of kids) {
        walk(dir.path, dir.name, depth + 1, isDisabled);
      }
    }
  };
  walk('/', t('yandexDisk'), 0, false);
  return out;
});

const selectedKey = ref<string | null>(null);
const selectedTarget = ref<SelectedTarget | null>(null);

function selectQspace(node: QspaceNode): void {
  if (node.disabled) return;
  selectedKey.value = node.key;
  selectedTarget.value = { kind: 'qspace', folderId: node.id };
}

function selectYandex(node: YandexNode): void {
  if (node.disabled) return;
  selectedKey.value = node.key;
  selectedTarget.value = { kind: 'yandex', path: node.path };
}

const isCrossStorage = computed(() => {
  if (!selectedTarget.value) return false;
  if (props.sourceOrigin === 'mixed') return true;
  return props.sourceOrigin !== selectedTarget.value.kind;
});

const confirmLabel = computed(() => {
  if (isCrossStorage.value) {
    return locale.value === 'ru' ? 'Скопировать сюда' : 'Copy here';
  }
  return locale.value === 'ru' ? 'Переместить сюда' : 'Move here';
});

function confirmSelection(): void {
  if (props.busy || !selectedTarget.value) return;
  if (selectedTarget.value.kind === 'qspace') {
    emit('select-qspace', selectedTarget.value.folderId);
  } else {
    emit('select-yandex', selectedTarget.value.path);
  }
}

function initSelectionOnOpen(): void {
  expandedQspace.value = new Set(['qspace:root']);
  expandedYandex.value = new Set();

  if (props.yandexConnected && props.initialYandexPath != null) {
    const p = props.initialYandexPath || '/';
    if (!disabledYandexSet.value.has(p)) {
      selectedKey.value = `yandex:${p}`;
      selectedTarget.value = { kind: 'yandex', path: p };
    } else {
      selectedKey.value = null;
      selectedTarget.value = null;
    }
    const nextExp = new Set<string>(['/']);
    expandedYandex.value = nextExp;
    void loadYandexChildren('/');
    return;
  }

  if (props.initialQspaceFolderId) {
    const found = writableFolders.value.find((f) => f.id === props.initialQspaceFolderId);
    if (found && !disabledQspaceSet.value.has(found.id)) {
      const byId = new Map(writableFolders.value.map((f) => [f.id, f]));
      const nextExp = new Set(expandedQspace.value);
      const visited = new Set<string>();
      let cur: UnifiedMoveFolderNode | undefined = found;
      while (cur?.parentId && !visited.has(cur.id)) {
        visited.add(cur.id);
        nextExp.add(`qspace:${cur.parentId}`);
        cur = byId.get(cur.parentId);
      }
      expandedQspace.value = nextExp;
      selectedKey.value = `qspace:${found.id}`;
      selectedTarget.value = { kind: 'qspace', folderId: found.id };
      return;
    }
  }

  if (props.sourceOrigin === 'yandex' && props.yandexConnected && !disabledYandexSet.value.has('/')) {
    selectedKey.value = 'yandex:/';
    selectedTarget.value = { kind: 'yandex', path: '/' };
    expandedYandex.value = new Set(['/']);
    void loadYandexChildren('/');
    return;
  }

  const firstEnabled = qspaceNodes.value.find((n) => !n.disabled);
  if (firstEnabled) {
    selectedKey.value = firstEnabled.key;
    selectedTarget.value = { kind: 'qspace', folderId: firstEnabled.id };
  } else {
    selectedKey.value = null;
    selectedTarget.value = null;
  }
}

const dialogEl = ref<HTMLElement | null>(null);
let previouslyFocused: HTMLElement | null = null;
let keyListenerAttached = false;

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && props.open && !props.busy) {
    event.preventDefault();
    event.stopPropagation();
    emit('close');
  }
}

function attachKeyListener(): void {
  if (keyListenerAttached) return;
  keyListenerAttached = true;
  window.addEventListener('keydown', onWindowKeydown, true);
}

function detachKeyListener(): void {
  if (!keyListenerAttached) return;
  keyListenerAttached = false;
  window.removeEventListener('keydown', onWindowKeydown, true);
}

let unregisterBack: (() => void) | null = null;

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      previouslyFocused = document.activeElement as HTMLElement | null;
      initSelectionOnOpen();
      attachKeyListener();
      if (!unregisterBack) {
        unregisterBack = registerBackHandler(() => {
          if (!props.busy) emit('close');
          return true;
        });
      }
      void nextTick(() => {
        const selectedEl = dialogEl.value?.querySelector<HTMLElement>('.ump-row.is-selected');
        (selectedEl ?? dialogEl.value)?.focus?.();
      });
    } else {
      detachKeyListener();
      unregisterBack?.();
      unregisterBack = null;
      if (previouslyFocused && typeof previouslyFocused.focus === 'function' && document.contains(previouslyFocused)) {
        previouslyFocused.focus();
      }
      previouslyFocused = null;
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  detachKeyListener();
  unregisterBack?.();
  unregisterBack = null;
});
</script>

<style scoped>
.ump-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1100;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: var(--ui-modal-scrim, rgba(6, 10, 8, 0.62));
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}
.ump-dialog {
  width: 100%;
  max-width: 440px;
  max-height: 78vh;
  max-height: 78dvh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 16px;
  background: var(--ui-glass-tint), var(--ui-modal-surface, var(--ui-surface-solid));
  border: 1px solid var(--ui-modal-border, rgba(255, 255, 255, 0.16));
  box-shadow: var(--ui-shadow);
  color: var(--ui-text);
  outline: none;
}
.ump-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px 12px 18px;
  border-bottom: 1px solid var(--ui-modal-divider, var(--ui-border));
  flex-shrink: 0;
}
.ump-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--ui-text);
}
.ump-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--ui-text-muted);
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}
.ump-close:hover:not(:disabled) {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}
.ump-body {
  flex: 1;
  min-height: 160px;
  overflow-y: auto;
  padding: 10px 12px 14px;
  scrollbar-width: thin;
  scrollbar-color: var(--ui-modal-scrollbar-thumb, rgba(68, 207, 110, 0.36)) transparent;
}
.ump-body::-webkit-scrollbar {
  width: 6px;
}
.ump-body::-webkit-scrollbar-track {
  background: transparent;
}
.ump-body::-webkit-scrollbar-thumb {
  background: var(--ui-modal-scrollbar-thumb, rgba(68, 207, 110, 0.36));
  border-radius: 999px;
}
.ump-body::-webkit-scrollbar-thumb:hover {
  background: var(--ui-modal-scrollbar-thumb-hover, rgba(68, 207, 110, 0.62));
}
.ump-section-label {
  padding: 4px 8px 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ui-text-secondary, var(--ui-text-muted));
}
.ump-section-yandex {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--ui-modal-divider, var(--ui-border));
}
.ump-tree {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ump-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding-right: 10px;
  border-radius: 9px;
  cursor: pointer;
  font-size: 13.5px;
  transition: background-color 0.14s ease, color 0.14s ease;
}
.ump-row:hover:not(.is-disabled) {
  background: var(--ui-glass-btn-hover);
}
.ump-row.is-selected {
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  font-weight: 600;
}
.ump-row.is-disabled {
  opacity: 0.42;
  cursor: not-allowed;
}
.ump-chev,
.ump-chev-gap {
  width: 24px;
  height: 24px;
  flex: none;
}
.ump-chev {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--ui-text-muted);
  cursor: pointer;
}
.ump-chev:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}
.ump-icon {
  flex: none;
  color: var(--ui-text-muted);
}
.ump-row.is-selected .ump-icon {
  color: var(--ui-brand);
}
.ump-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ump-loading {
  font-size: 11.5px;
  color: var(--ui-text-muted);
}
.ump-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--ui-modal-divider, var(--ui-border));
  flex-shrink: 0;
}
.ump-btn {
  padding: 8px 14px;
  border-radius: 9px;
  border: 1px solid var(--ui-modal-border, var(--ui-border));
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font: inherit;
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.14s ease, filter 0.14s ease;
}
.ump-btn:hover:not(:disabled) {
  background: var(--ui-glass-btn-hover);
}
.ump-btn-primary {
  border-color: transparent;
  background: var(--ui-modal-cta-bg, var(--ui-brand));
  color: var(--ui-modal-cta-on, #06180a);
  font-weight: 600;
}
.ump-btn-primary:hover:not(:disabled) {
  background: var(--ui-modal-cta-bg, var(--ui-brand));
  filter: brightness(1.06);
}
.ump-btn:disabled,
.ump-close:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.ump-close:focus-visible,
.ump-row:focus-visible,
.ump-chev:focus-visible,
.ump-btn:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}
@media (max-width: 640px) {
  .ump-foot {
    padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px));
  }
}
@media (prefers-reduced-motion: reduce) {
  .ump-row,
  .ump-btn,
  .ump-close {
    transition: none;
  }
}
</style>
