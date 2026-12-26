<template>
  <UiModal
    ref="dialog"
    class="dashboard-modal dashboard-add-dialog"
    :class="{ 'winter-enabled': winterVisible }"
    backdrop-class="dashboard-add-backdrop"
    :label="t('add')"
    data-add-dialog
    @close="emit('close')"
    @dragenter="onModalDragEnter"
    @dragover="onModalDragOver"
    @dragleave="onModalDragLeave"
    @drop="onModalDrop"
  >
    <div class="dashboard-add-body">
    <header class="dashboard-modal-head dashboard-add-head" data-sheet-handle>
      <h3>{{ t('add') }}</h3>
      <button
        type="button"
        class="dashboard-modal-close winter-toggle"
        :aria-label="t('winterTheme')"
        :title="t('winterTheme')"
        :aria-pressed="winterEnabled"
        @click="toggleWinter"
      >
        <Snowflake :size="19" aria-hidden="true" />
      </button>
      <button type="button" class="dashboard-modal-close" :aria-label="t('close')" @click="emit('close')">
        <X :size="18" aria-hidden="true" />
      </button>
    </header>

    <div class="dashboard-add-grid dashboard-add-grid-6" role="group" :aria-label="t('addCreate')">
      <button
        v-for="tile in createTiles"
        :key="tile.kind"
        type="button"
        class="dashboard-add-option"
        :class="{ active: expanded === tile.kind, 'is-disabled': Boolean(tileDisabledReason(tile.kind)) }"
        :aria-expanded="expanded === tile.kind"
        :aria-disabled="busy || Boolean(tileDisabledReason(tile.kind)) ? 'true' : undefined"
        :title="tileDisabledReason(tile.kind) || undefined"
        :data-add-create="tile.kind"
        :data-add-album-tile="tile.kind === 'album' ? '' : undefined"
        :disabled="busy || Boolean(tileDisabledReason(tile.kind))"
        @click="onCreateTile(tile.kind)"
      >
        <span class="dashboard-add-option-icon" aria-hidden="true">
          <component :is="tile.icon" :size="20" />
        </span>
        <strong>{{ tile.label }}</strong>
        <small v-if="tileDisabledReason(tile.kind)" class="dashboard-add-option-reason" data-add-disabled-reason>{{ tileDisabledReason(tile.kind) }}</small>
      </button>
    </div>

    <!-- Inline creation step unfolding cleanly under the 6 tiles. -->
    <Transition :css="false" mode="out-in" @enter="heightTransitionHooks.onEnter" @leave="heightTransitionHooks.onLeave">
      <div v-if="expanded === 'interactive-template'" key="template" class="dashboard-add-expand" data-add-expand="template">
        <div class="dashboard-add-grid dashboard-add-grid-4">
          <button type="button" class="dashboard-add-option" data-template-type="dnd-character" :disabled="busy" @click="emit('create-template', 'dnd-character', folderId)">
            <span class="dashboard-add-option-icon" aria-hidden="true"><Swords :size="20" /></span>
            <strong>{{ t('templateDnd') }}</strong>
          </button>
          <button type="button" class="dashboard-add-option" data-template-type="trello-board" :disabled="busy" @click="emit('create-template', 'trello-board', folderId)">
            <span class="dashboard-add-option-icon" aria-hidden="true"><SquareKanban :size="20" /></span>
            <strong>{{ t('templateKanban') }}</strong>
          </button>
          <button type="button" class="dashboard-add-option" data-template-type="wishlist" :disabled="busy" @click="emit('create-template', 'wishlist', folderId)">
            <span class="dashboard-add-option-icon" aria-hidden="true"><Gift :size="20" /></span>
            <strong>{{ t('templateWishlist') }}</strong>
          </button>
          <button type="button" class="dashboard-add-option" data-template-import="dnd-character" :disabled="busy" @click="emit('import-character', folderId)">
            <span class="dashboard-add-option-icon" aria-hidden="true"><FileInput :size="20" /></span>
            <strong>{{ t('templateImportCharacter') }}</strong>
          </button>
        </div>
      </div>

      <form v-else-if="namedStep" key="name" class="dashboard-add-expand dashboard-add-folder-form" :data-add-expand="expanded" @submit.prevent="submitName">
        <input
          ref="nameInput"
          v-model.trim="name"
          class="dashboard-modal-input"
          :placeholder="namePlaceholder"
          data-add-name
        />
        <div class="dashboard-add-form-actions">
          <UiButton type="button" class="btn-ghost" variant="ghost" data-add-name-cancel @click="cancelNamedStep">{{ t('cancel') }}</UiButton>
          <UiButton type="submit" class="btn-primary" variant="primary" data-add-name-create :disabled="busy || !name">{{ t('create') }}</UiButton>
        </div>
      </form>
    </Transition>

    <!-- Large Liquid Glass drag-and-drop upload dropzone directly below. -->
    <div class="dashboard-add-dropzone-section">
      <div
        class="dashboard-add-drop dashboard-add-dropzone"
        :class="{ over: dragOver && !uploadDisabledReason, 'is-disabled': Boolean(uploadDisabledReason) }"
        role="button"
        :tabindex="uploadDisabledReason ? -1 : 0"
        :aria-disabled="uploadDisabledReason ? 'true' : undefined"
        :title="uploadDisabledReason || undefined"
        data-add-drop
        @click="onDropzoneClick"
        @keydown.enter.prevent="onDropzoneClick"
        @keydown.space.prevent="onDropzoneClick"
        @dragenter.prevent.stop="onDragEnter"
        @dragover.prevent.stop="onDragOver"
        @dragleave.stop="onDragLeave"
        @drop.prevent.stop="onDrop"
      >
        <span class="dashboard-add-option-icon" aria-hidden="true">
          <UploadCloud :size="20" />
        </span>
        <span class="dashboard-add-drop-hint">{{ t('explorerDropZoneHint') }}</span>
        <small v-if="uploadDisabledReason" class="dashboard-add-option-reason" data-add-disabled-reason>{{ uploadDisabledReason }}</small>
        <input ref="input" type="file" multiple :accept="importAccept(importKind)" :disabled="busy || Boolean(uploadDisabledReason)" hidden data-add-input @change="onPicked" />
      </div>

      <ul v-if="entries.length" class="dashboard-add-files" data-add-files>
        <li v-for="entry in entries" :key="entry.id" :class="{ bad: isBad(entry) }" :data-add-file="entry.file.name">
          <span class="dashboard-add-file-state" aria-hidden="true">
            <CircleAlert v-if="isBad(entry)" :size="16" />
            <CircleCheck v-else-if="entry.check" :size="16" />
          </span>
          <span class="dashboard-add-file-main">
            <span class="dashboard-add-file-name">{{ entry.file.name }}</span>
            <span v-if="entry.asFile" class="dashboard-add-file-note">{{ t('importAsFile') }}</span>
            <span v-else-if="entry.check && !entry.check.ok" class="dashboard-add-file-note" data-add-problem>{{ problemText(entry.check.problem) }}</span>
          </span>
          <button v-if="isBad(entry)" type="button" class="dashboard-add-file-action" data-add-as-file @click="entry.asFile = true">{{ t('importAsFile') }}</button>
          <button type="button" class="dashboard-modal-close" :aria-label="t('removeFile')" @click="removeEntry(entry.id)">
            <X :size="14" aria-hidden="true" />
          </button>
        </li>
      </ul>

      <div v-if="entries.length" class="dashboard-modal-actions dashboard-modal-actions-row" data-add-actions>
        <UiButton class="btn-ghost" variant="ghost" @click="emit('close')">{{ t('cancel') }}</UiButton>
        <UiButton class="btn-primary" variant="primary" data-add-submit :disabled="busy || !readyCount || checking" @click="submit">
          {{ t('importRun').replace('{n}', String(readyCount)) }}
        </UiButton>
      </div>
    </div>
    </div>
  </UiModal>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch, type Component } from 'vue';
import {
  CircleAlert,
  CircleCheck,
  FileCode2,
  FileInput,
  FileText,
  FolderPlus,
  Gift,
  LayoutTemplate,
  Snowflake,
  SquareKanban,
  Swords,
  UploadCloud,
  Workflow,
  X,
} from '@lucide/vue';
import SpaceIcon from '../SpaceIcon.vue';
import { useFrostShake } from '../../composables/useFrostShake';
import { useWinterTheme } from '../../composables/useWinterTheme';
import { useI18n, type MessageKey } from '../../composables/useI18n';
import { hasDataTransferFiles } from '../../composables/useDriveDropzone';
import { heightTransitionHooks } from '../../dashboard/motion';
import { checkImportFile, importAccept, type ImportCheck, type ImportKind, type ImportProblem } from '../../dashboard/import-files';
import UiButton from '../ui/UiButton.vue';
import './winter-frost.css';
import UiModal from '../ui/UiModal.vue';

export type AddCreateKind = 'canvas' | 'html-document' | 'text-document';
export type AddDialogDisabledKey = 'folder' | 'doc' | 'canvas' | 'html' | 'board' | 'album' | 'upload';
export type AddDialogDisabledItems = Partial<Record<AddDialogDisabledKey, string>>;
type CreateTile = AddCreateKind | 'interactive-template' | 'folder' | 'album';
type TemplateType = 'dnd-character' | 'trello-board' | 'wishlist';

const TILE_DISABLED_KEY: Record<CreateTile, AddDialogDisabledKey> = {
  canvas: 'canvas',
  'text-document': 'doc',
  'html-document': 'html',
  'interactive-template': 'board',
  folder: 'folder',
  album: 'album',
};

const props = withDefaults(defineProps<{
  /** Own folders (kept for prop compatibility). */
  folders: ReadonlyArray<{ id: string; name: string; depth: number }>;
  /** Current destination folder ID, or Unsorted (''). */
  initialFolderId?: string;
  /** Optional explicit destination folder display name (unused; no caption shown). */
  targetFolderName?: string;
  /** Optional initial import kind when opened from a specific import action. */
  initialImport?: ImportKind;
  /** Optional map of disabled creation/upload keys to human-readable reasons. */
  disabledItems?: AddDialogDisabledItems;
  busy?: boolean;
}>(), {
  disabledItems: () => ({}),
});

const emit = defineEmits<{
  close: [];
  create: [kind: AddCreateKind, folderId: string, title: string];
  'create-template': [templateType: TemplateType, folderId: string];
  'import-character': [folderId: string];
  'create-folder': [name: string, folderId: string];
  'create-album': [name: string];
  import: [kind: ImportKind, files: File[], folderId: string];
}>();

const { t } = useI18n();
useFrostShake();
const { winterEnabled, winterVisible, toggleWinter } = useWinterTheme();

const folderId = computed(() => props.initialFolderId || '');

const expanded = ref<'' | CreateTile>('');
const namedStep = computed(() => expanded.value !== '' && expanded.value !== 'interactive-template');
const importKind = computed<ImportKind>(() => props.initialImport || 'file');
const dialog = ref<{ root: HTMLElement | null } | null>(null);
const input = ref<HTMLInputElement | null>(null);
const nameInput = ref<HTMLInputElement | null>(null);
const name = ref('');
const dragOver = ref(false);

const namePlaceholder = computed(() => {
  if (expanded.value === 'folder') return t('groupNameTitle');
  if (expanded.value === 'album') return t('spaceNamePlaceholder');
  return t('itemName');
});

watch(nameInput, (el) => el?.focus());
watch(expanded, () => {
  if (namedStep.value) void nextTick(() => nameInput.value?.focus());
});

type Entry = { id: number; file: File; check: ImportCheck | null; asFile: boolean; run: number };
const entries = ref<Entry[]>([]);
let nextId = 0;

const createTiles = computed<Array<{ kind: CreateTile; label: string; icon: Component }>>(() => [
  { kind: 'canvas', label: t('canvas'), icon: Workflow },
  { kind: 'text-document', label: t('document'), icon: FileText },
  { kind: 'html-document', label: 'HTML', icon: FileCode2 },
  { kind: 'interactive-template', label: t('addTemplate'), icon: LayoutTemplate },
  { kind: 'folder', label: t('group'), icon: FolderPlus },
  { kind: 'album', label: t('photosKeyAlbum'), icon: SpaceIcon },
]);

const PROBLEM_TEXT: Record<ImportProblem, MessageKey> = {
  empty: 'importProblemEmpty',
  notJson: 'importProblemNotJson',
  notCanvas: 'importProblemNotCanvas',
  notHtml: 'importProblemNotHtml',
  notText: 'importProblemNotText',
};
const problemText = (problem: ImportProblem) => t(PROBLEM_TEXT[problem]);
const isBad = (entry: Entry) => !entry.asFile && entry.check !== null && !entry.check.ok;
const checking = computed(() => entries.value.some((entry) => !entry.asFile && entry.check === null));
const readyCount = computed(() => entries.value.filter((entry) => entry.asFile || entry.check?.ok).length);

function disabledReasonFor(key: AddDialogDisabledKey): string {
  const raw = props.disabledItems?.[key];
  return typeof raw === 'string' ? raw.trim() : '';
}

function tileDisabledReason(kind: CreateTile): string {
  return disabledReasonFor(TILE_DISABLED_KEY[kind]);
}

const uploadDisabledReason = computed(() => disabledReasonFor('upload'));

watch(
  () => props.disabledItems,
  () => {
    if (expanded.value && tileDisabledReason(expanded.value)) {
      expanded.value = '';
      name.value = '';
    }
  },
  { deep: true },
);

const onCreateTile = (next: CreateTile) => {
  if (props.busy || tileDisabledReason(next)) return;
  if (expanded.value === next) {
    expanded.value = '';
    name.value = '';
    return;
  }
  name.value = '';
  expanded.value = next;
};

const cancelNamedStep = () => {
  expanded.value = '';
  name.value = '';
};

const submitName = () => {
  const kind = expanded.value;
  if (props.busy || !name.value || !namedStep.value || tileDisabledReason(kind as CreateTile)) return;
  if (kind === 'folder') emit('create-folder', name.value, folderId.value);
  else if (kind === 'album') emit('create-album', name.value);
  else emit('create', kind as AddCreateKind, folderId.value, name.value);
};

const onDropzoneClick = () => {
  if (props.busy || uploadDisabledReason.value) return;
  input.value?.click();
};

const check = async (entry: Entry) => {
  entry.check = null;
  const run = ++entry.run;
  const result = await checkImportFile(importKind.value, entry.file);
  const live = entries.value.find((item) => item.id === entry.id);
  if (live && live.run === run) live.check = result;
};

const addFiles = (files: File[]) => {
  if (!files.length) return;
  const added = files.map((file) => ({ id: nextId++, file, check: null, asFile: false, run: 0 }));
  entries.value = [...entries.value, ...added];
  added.forEach((entry) => void check(entries.value.find((item) => item.id === entry.id)!));
};

const isUntypedSyntheticDrag = (event: DragEvent) => {
  const dt = event.dataTransfer;
  if (!dt) return true;
  return (!dt.types || dt.types.length === 0) && (!dt.files || dt.files.length === 0) && (!dt.items || dt.items.length === 0);
};

const onDragEnter = (event: DragEvent) => {
  if (props.busy || uploadDisabledReason.value) return;
  if (!isUntypedSyntheticDrag(event) && !hasDataTransferFiles(event)) return;
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  dragOver.value = true;
};

const onDragOver = (event: DragEvent) => {
  if (props.busy || uploadDisabledReason.value) return;
  if (!isUntypedSyntheticDrag(event) && !hasDataTransferFiles(event)) return;
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  dragOver.value = true;
};

const onDragLeave = (event: DragEvent) => {
  const current = event.currentTarget as HTMLElement | null;
  const related = event.relatedTarget as Node | null;
  if (!current || !related || !current.contains(related)) {
    dragOver.value = false;
  }
};

const onModalDragEnter = (event: DragEvent) => {
  if (props.busy || uploadDisabledReason.value) return;
  if (importKind.value !== 'file' || !hasDataTransferFiles(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  dragOver.value = true;
};

const onModalDragOver = (event: DragEvent) => {
  if (props.busy || uploadDisabledReason.value) return;
  if (importKind.value !== 'file' || !hasDataTransferFiles(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  dragOver.value = true;
};

const onModalDragLeave = (event: DragEvent) => {
  if (importKind.value !== 'file') return;
  const current = event.currentTarget as HTMLElement | null;
  const related = event.relatedTarget as Node | null;
  if (!current || !related || !current.contains(related)) {
    dragOver.value = false;
  }
};

const onModalDrop = (event: DragEvent) => {
  if (props.busy || uploadDisabledReason.value) {
    dragOver.value = false;
    return;
  }
  if (importKind.value !== 'file' || !hasDataTransferFiles(event)) {
    dragOver.value = false;
    return;
  }
  event.preventDefault();
  onDrop(event);
};

const onPicked = (event: Event) => {
  const target = event.target as HTMLInputElement;
  const files = Array.from(target.files || []);
  target.value = '';
  if (props.busy || uploadDisabledReason.value || !files.length) return;
  if (importKind.value === 'file') {
    emit('import', 'file', files, folderId.value);
    return;
  }
  addFiles(files);
};

const onDrop = (event: DragEvent) => {
  dragOver.value = false;
  if (props.busy || uploadDisabledReason.value) return;
  const files = Array.from(event.dataTransfer?.files || []);
  if (!files.length) return;
  if (importKind.value === 'file') {
    emit('import', 'file', files, folderId.value);
    return;
  }
  addFiles(files);
};

const removeEntry = (id: number) => {
  entries.value = entries.value.filter((entry) => entry.id !== id);
};

const submit = () => {
  if (props.busy || uploadDisabledReason.value) return;
  const asKind = entries.value.filter((entry) => !entry.asFile && entry.check?.ok).map((entry) => entry.file);
  const asFiles = entries.value.filter((entry) => entry.asFile).map((entry) => entry.file);
  if (asKind.length) emit('import', importKind.value, asKind, folderId.value);
  if (asFiles.length) emit('import', 'file', asFiles, folderId.value);
};

onMounted(() => {
  void nextTick(() => dialog.value?.root?.querySelector<HTMLElement>('button')?.focus());
});
</script>

<style scoped>
.dashboard-add-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
}
.dashboard-add-head {
  margin-bottom: 0;
  gap: 6px;
}
.winter-toggle {
  margin-inline-start: auto;
}
.winter-toggle[aria-pressed="true"] {
  color: var(--ui-glass-accent-text, var(--color-brands));
  background: var(--ui-glass-accent-bg, color-mix(in srgb, var(--color-brands) 14%, transparent));
}
.dashboard-add-grid-6 {
  grid-template-columns: repeat(6, minmax(0, 1fr));
}
.dashboard-add-grid-4 {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.dashboard-add-option {
  aspect-ratio: auto;
  min-height: 108px;
}
.dashboard-add-option.is-disabled {
  opacity: 0.48;
  cursor: not-allowed;
}
.dashboard-add-option-reason {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 10.5px;
  line-height: 1.2;
  color: var(--ui-text-secondary);
}
@media (max-width: 740px) {
  .dashboard-add-grid {
    gap: 8px;
  }
  .dashboard-add-option {
    padding-inline: 4px;
  }
  .dashboard-add-option strong {
    max-width: 100%;
    font-size: 12px;
  }
}
@media (max-width: 679px) {
  .dashboard-add-body {
    gap: 10px;
  }
  .dashboard-add-head {
    padding-bottom: 8px;
  }
  .dashboard-add-grid-6 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .dashboard-add-grid-4 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .dashboard-add-option {
    padding-block: 6px;
    gap: 6px;
    min-height: 88px;
  }
}
@media (max-width: 349px) {
  .dashboard-add-grid-6 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.dashboard-add-form-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.dashboard-add-option-icon {
  display: inline-grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  border: 1px solid var(--ui-glass-accent-border, color-mix(in srgb, var(--color-brands, #44cf6e) 40%, transparent));
  background: var(--ui-glass-accent-bg, color-mix(in srgb, var(--color-brands, #44cf6e) 14%, transparent));
  color: var(--ui-glass-accent-text, var(--color-brands, #44cf6e));
}
.dashboard-add-dropzone-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dashboard-add-dropzone {
  min-height: 112px;
  padding: 20px 16px;
  border-radius: 16px;
  border: 1.5px dashed var(--ui-glass-border, var(--ui-border));
  background: var(--ui-glass-btn-bg, var(--ui-surface-subtle));
  box-shadow: var(--ui-glass-inset-highlight, none);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  text-align: center;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}
.dashboard-add-dropzone:hover:not(.is-disabled),
.dashboard-add-dropzone.over:not(.is-disabled) {
  border-color: var(--ui-glass-accent-border, var(--color-brands));
  background: var(--ui-glass-accent-tint, transparent), var(--ui-glass-accent-bg, color-mix(in srgb, var(--color-brands) 12%, transparent));
  box-shadow: var(--ui-glass-accent-shadow, none);
}
.dashboard-add-dropzone.is-disabled {
  opacity: 0.48;
  cursor: not-allowed;
}
.dashboard-add-drop-hint {
  font-size: 13px;
  font-weight: 600;
  color: var(--ui-text);
}
@media (max-width: 560px) {
  .dashboard-add-folder-form {
    grid-template-columns: minmax(0, 1fr);
  }
  .dashboard-add-form-actions {
    justify-content: flex-end;
  }
}
</style>

<style>
.ui-modal.dashboard-add-dialog[data-add-dialog] {
  display: flex;
  flex-direction: column;
  gap: 0;
  overflow: hidden;
  padding: 0;
  width: min(800px, 100%);
  position: relative;
}
.ui-modal.dashboard-add-dialog[data-add-dialog].winter-enabled > .ui-modal-body {
  padding-top: 40px;
}
@media (max-width: 679px) {
  .ui-modal.dashboard-add-dialog[data-add-dialog].winter-enabled > .ui-modal-body {
    padding-top: 28px;
  }
}
@media (max-width: 640px) {
  .ui-modal.dashboard-add-dialog[data-add-dialog] {
    width: 100%;
  }
}
</style>
