<template>
  <UiModal
    ref="modalRef"
    class="dashboard-modal gufp-dialog"
    backdrop-class="gufp-backdrop"
    :label="t('galleryUploadFolderPickerTitle')"
    tabindex="-1"
    data-gallery-upload-folder-picker
    @close="emit('close')"
  >
    <div class="gufp-content">
      <header class="dashboard-modal-head gufp-head">
        <h2 class="gufp-title">{{ t('galleryUploadFolderPickerTitle') }}</h2>
        <button type="button" class="dashboard-modal-close gufp-close" :aria-label="t('close')" data-gufp-close @click="emit('close')">
          <X :size="18" aria-hidden="true" />
        </button>
      </header>

      <div class="gufp-body">
        <div class="gufp-section-label">Q Space</div>
        <ul class="gufp-tree" role="tree" aria-label="Q Space">
          <li
            v-for="node in qspaceNodes"
            :key="node.key"
            class="gufp-row"
            :class="{ 'is-selected': selectedKey === node.key }"
            role="treeitem"
            tabindex="0"
            :aria-selected="selectedKey === node.key"
            :data-upload-folder-option="node.key"
            :style="{ paddingLeft: `${node.depth * 18 + 8}px` }"
            @click="selectQspace(node)"
            @keydown.enter.prevent="selectQspace(node)"
            @keydown.space.prevent="selectQspace(node)"
          >
            <button
              v-if="node.hasChildren"
              type="button"
              class="gufp-chev"
              :aria-label="expandedQspace.has(node.key) ? t('photosPickerCollapse') : t('photosPickerExpand')"
              @click.stop="toggleQspaceExpand(node.key)"
            >
              <ChevronDown v-if="expandedQspace.has(node.key)" :size="14" aria-hidden="true" />
              <ChevronRight v-else :size="14" aria-hidden="true" />
            </button>
            <span v-else class="gufp-chev-gap" aria-hidden="true"></span>
            <Folder :size="16" class="gufp-icon" aria-hidden="true" />
            <span class="gufp-name">{{ node.name }}</span>
          </li>
        </ul>

        <template v-if="yandexConnected">
          <div class="gufp-section-label gufp-section-yandex">{{ t('yandexDisk') }}</div>
          <ul class="gufp-tree" role="tree" :aria-label="t('yandexDisk')">
            <li
              v-for="node in yandexNodes"
              :key="node.key"
              class="gufp-row"
              :class="{ 'is-selected': selectedKey === node.key }"
              role="treeitem"
              tabindex="0"
              :aria-selected="selectedKey === node.key"
              :data-upload-folder-option="node.key"
              :style="{ paddingLeft: `${node.depth * 18 + 8}px` }"
              @click="selectYandex(node)"
              @keydown.enter.prevent="selectYandex(node)"
              @keydown.space.prevent="selectYandex(node)"
            >
              <button
                v-if="node.expandable"
                type="button"
                class="gufp-chev"
                :data-gufp-yandex-expand="node.path"
                :aria-label="expandedYandex.has(node.path) ? t('photosPickerCollapse') : t('photosPickerExpand')"
                @click.stop="toggleYandexExpand(node.path)"
              >
                <ChevronDown v-if="expandedYandex.has(node.path)" :size="14" aria-hidden="true" />
                <ChevronRight v-else :size="14" aria-hidden="true" />
              </button>
              <span v-else class="gufp-chev-gap" aria-hidden="true"></span>
              <Cloud v-if="node.path === '/'" :size="16" class="gufp-icon" aria-hidden="true" />
              <Folder v-else :size="16" class="gufp-icon" aria-hidden="true" />
              <span class="gufp-name">{{ node.name }}</span>
              <span v-if="loadingYandex.has(node.path)" class="gufp-loading">{{ t('loading') }}</span>
            </li>
          </ul>
        </template>
      </div>

      <footer class="dashboard-modal-actions gufp-foot">
        <button type="button" class="btn-ghost gufp-btn" data-gufp-cancel @click="emit('close')">
          {{ t('cancel') }}
        </button>
        <button
          type="button"
          class="btn-primary gufp-btn gufp-btn-primary"
          data-confirm-upload-folder
          :disabled="!selectedTarget"
          @click="confirmSelection"
        >
          {{ t('galleryUploadChooseFiles') }}
        </button>
      </footer>
    </div>
  </UiModal>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { ChevronDown, ChevronRight, Cloud, Folder, X } from '@lucide/vue';
import { yandexDisk, type YandexItem } from '../../api/yandexDisk';
import { useI18n } from '../../composables/useI18n';
import UiModal from '../ui/UiModal.vue';
import type { GalleryStorageFolder } from './GallerySidebar.vue';

export type GalleryUploadDestination =
  | { kind: 'qspace'; folderId: string | null; label: string }
  | { kind: 'yandex'; path: string; label: string };

const props = withDefaults(defineProps<{
  folders?: readonly GalleryStorageFolder[];
  yandexConnected?: boolean;
  initialFolderId?: string | null;
  initialYandexPath?: string | null;
}>(), {
  folders: () => [],
  yandexConnected: false,
  initialFolderId: null,
  initialYandexPath: null,
});

const emit = defineEmits<{
  (e: 'confirm', target: GalleryUploadDestination): void;
  (e: 'close'): void;
}>();

const { t, locale } = useI18n();

const homeLabel = computed(() => {
  const translated = (t as (key: string) => string)('explorerHomeFolder');
  if (translated && translated !== 'explorerHomeFolder') return translated;
  return locale.value === 'ru' ? 'Домашняя' : 'Home';
});

const writableFolders = computed(() =>
  (props.folders ?? []).filter((f) => f && f.id && f.role !== 'read'),
);

type QspaceNode = {
  key: string;
  id: string | null;
  name: string;
  depth: number;
  hasChildren: boolean;
};

const expandedQspace = ref<Set<string>>(new Set(['qspace:root']));

const qspaceNodes = computed<QspaceNode[]>(() => {
  const byParent = new Map<string | null, GalleryStorageFolder[]>();
  for (const f of writableFolders.value) {
    const pid = f.parentId ?? null;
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
    },
  ];
  const walk = (parentId: string | null, depth: number, visited: Set<string>) => {
    for (const child of byParent.get(parentId) ?? []) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      const key = `qspace:${child.id}`;
      const kids = byParent.get(child.id) ?? [];
      out.push({
        key,
        id: child.id,
        name: child.name,
        depth,
        hasChildren: kids.length > 0,
      });
      if (expandedQspace.value.has(key) && kids.length > 0) {
        walk(child.id, depth + 1, visited);
      }
    }
  };
  if (expandedQspace.value.has('qspace:root')) {
    walk(null, 1, new Set());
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
  const walk = (path: string, name: string, depth: number) => {
    const kids = yandexChildren.value[path];
    out.push({
      key: `yandex:${path}`,
      path,
      name,
      depth,
      expandable: kids === undefined || kids.length > 0,
    });
    if (expandedYandex.value.has(path) && kids) {
      for (const dir of kids) {
        walk(dir.path, dir.name, depth + 1);
      }
    }
  };
  walk('/', t('yandexDisk'), 0);
  return out;
});

const selectedKey = ref<string>('qspace:root');
const selectedTarget = ref<GalleryUploadDestination | null>({
  kind: 'qspace',
  folderId: null,
  label: homeLabel.value,
});

function selectQspace(node: QspaceNode): void {
  selectedKey.value = node.key;
  selectedTarget.value = {
    kind: 'qspace',
    folderId: node.id,
    label: node.name,
  };
}

function selectYandex(node: YandexNode): void {
  selectedKey.value = node.key;
  selectedTarget.value = {
    kind: 'yandex',
    path: node.path,
    label: node.path === '/' ? t('yandexDisk') : `${t('yandexDisk')} / ${node.path.split('/').filter(Boolean).join(' / ')}`,
  };
}

function confirmSelection(): void {
  if (!selectedTarget.value) return;
  emit('confirm', selectedTarget.value);
}

const modalRef = ref<{ root: HTMLElement | null } | null>(null);
let previouslyFocused: HTMLElement | null = null;

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    emit('close');
  }
}

onMounted(() => {
  previouslyFocused = document.activeElement as HTMLElement | null;
  window.addEventListener('keydown', onWindowKeydown, true);
  if (props.yandexConnected && props.initialYandexPath !== null && props.initialYandexPath !== undefined) {
    const p = props.initialYandexPath || '/';
    selectedKey.value = `yandex:${p}`;
    selectedTarget.value = {
      kind: 'yandex',
      path: p,
      label: p === '/' ? t('yandexDisk') : `${t('yandexDisk')} / ${p.split('/').filter(Boolean).join(' / ')}`,
    };
    const nextExp = new Set(expandedYandex.value);
    nextExp.add('/');
    expandedYandex.value = nextExp;
    void loadYandexChildren('/');
  } else if (props.initialFolderId && props.initialFolderId !== 'root') {
    const found = writableFolders.value.find((f) => f.id === props.initialFolderId);
    if (found) {
      // Expand ancestors so pre-selected nested folder is visible
      const byId = new Map(writableFolders.value.map((f) => [f.id, f]));
      const nextExp = new Set(expandedQspace.value);
      let cur: GalleryStorageFolder | undefined = found;
      while (cur?.parentId) {
        nextExp.add(`qspace:${cur.parentId}`);
        cur = byId.get(cur.parentId);
      }
      expandedQspace.value = nextExp;
      selectedKey.value = `qspace:${found.id}`;
      selectedTarget.value = {
        kind: 'qspace',
        folderId: found.id,
        label: found.name,
      };
    }
  }
  void nextTick(() => {
    const rootEl = modalRef.value?.root;
    const selectedEl = rootEl?.querySelector<HTMLElement>('.gufp-row.is-selected');
    const dialogEl = rootEl?.querySelector<HTMLElement>('.ui-modal');
    (selectedEl ?? dialogEl)?.focus?.();
  });
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onWindowKeydown, true);
  if (previouslyFocused && typeof previouslyFocused.focus === 'function' && document.contains(previouslyFocused)) {
    previouslyFocused.focus();
  }
  previouslyFocused = null;
});
</script>

<style scoped>
.gufp-content {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.gufp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 12px;
  margin-bottom: 10px;
  border-bottom: 1px solid var(--ui-modal-divider, var(--ui-border));
}
.gufp-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--ui-text);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gufp-close {
  flex: none;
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
}
.gufp-close:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}
.gufp-body {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 160px;
  max-height: min(52dvh, 420px);
  overflow-x: hidden;
  overflow-y: auto;
  padding: 2px 0 8px;
}
@supports not selector(::-webkit-scrollbar) {
  .gufp-body {
    scrollbar-width: thin;
    scrollbar-color: var(--ui-modal-scrollbar-thumb, rgba(68, 207, 110, 0.36)) transparent;
  }
}
.gufp-body::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}
.gufp-body::-webkit-scrollbar-button {
  display: none;
  width: 0;
  height: 0;
}
.gufp-body::-webkit-scrollbar-track {
  background: transparent;
  margin-block: 6px;
}
.gufp-body::-webkit-scrollbar-corner {
  background: transparent;
}
.gufp-body::-webkit-scrollbar-thumb {
  background: var(--ui-modal-scrollbar-thumb, rgba(68, 207, 110, 0.36));
  border-radius: 999px;
}
.gufp-body::-webkit-scrollbar-thumb:hover {
  background: var(--ui-modal-scrollbar-thumb-hover, rgba(68, 207, 110, 0.62));
}
.gufp-section-label {
  padding: 4px 8px 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ui-text-secondary, var(--ui-text-muted));
}
.gufp-section-yandex {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--ui-modal-divider, var(--ui-border));
}
.gufp-tree {
  list-style: none;
  margin: 0;
  padding: 0;
  min-width: 0;
  overflow-x: hidden;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.gufp-row {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  min-height: 36px;
  padding-right: 10px;
  overflow: hidden;
  border-radius: 9px;
  cursor: pointer;
  font-size: 13.5px;
}
.gufp-row:hover {
  background: var(--ui-glass-btn-hover);
}
.gufp-row.is-selected {
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  font-weight: 600;
}
.gufp-chev,
.gufp-chev-gap {
  width: 24px;
  height: 24px;
  flex: none;
}
.gufp-chev {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--ui-text-muted);
  cursor: pointer;
}
.gufp-icon {
  flex: none;
  color: var(--ui-text-muted);
}
.gufp-row.is-selected .gufp-icon {
  color: var(--ui-brand);
}
.gufp-name {
  flex: 1 1 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gufp-loading {
  flex: none;
  font-size: 11.5px;
  color: var(--ui-text-muted);
}
.gufp-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 10px;
  padding-top: 12px;
  border-top: 1px solid var(--ui-modal-divider, var(--ui-border));
}
.gufp-btn {
  padding: 8px 14px;
  border-radius: 9px;
  border: 1px solid var(--ui-modal-border, var(--ui-border));
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font: inherit;
  font-size: 13.5px;
  cursor: pointer;
}
.gufp-btn:hover:not(:disabled) {
  background: var(--ui-glass-btn-hover);
}
.gufp-btn-primary {
  border-color: transparent;
  background: var(--ui-modal-cta-bg, var(--ui-brand));
  color: var(--ui-modal-cta-on, var(--ui-brand-on));
  font-weight: 600;
}
.gufp-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.gufp-close:focus-visible,
.gufp-row:focus-visible,
.gufp-chev:focus-visible,
.gufp-btn:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}
@media (prefers-reduced-motion: reduce) {
  .gufp-row,
  .gufp-btn,
  .gufp-close {
    transition: none;
  }
}
</style>

<style>
.ui-modal-backdrop.gufp-backdrop {
  z-index: 1100;
}
.ui-modal.gufp-dialog[data-gallery-upload-folder-picker] {
  width: min(440px, 100%);
}
@media (max-width: 640px) {
  .ui-modal.gufp-dialog[data-gallery-upload-folder-picker] {
    width: 100%;
  }
}
</style>
