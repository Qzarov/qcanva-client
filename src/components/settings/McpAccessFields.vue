<template>
  <fieldset class="mcp-field">
    <legend class="mcp-label">{{ t('mcpActions') }}</legend>
    <label v-for="action in ACTIONS" :key="action.key" class="mcp-check">
      <input
        type="checkbox"
        :checked="action.key === 'read' || form.actions.includes(action.key)"
        :disabled="action.key === 'read'"
        :data-mcp-action="action.key"
        @change="toggleAction(action.key)"
      />
      <span>{{ t(action.label) }}</span>
      <small v-if="action.hint">{{ t(action.hint) }}</small>
    </label>
  </fieldset>

  <fieldset class="mcp-field">
    <legend class="mcp-label">{{ t('mcpScope') }}</legend>
    <label class="mcp-check mcp-scope-option">
      <input v-model="form.scopeKind" type="radio" value="all" data-mcp-scope="all" />
      <span>{{ t('mcpScopeAll') }}</span>
    </label>
    <label class="mcp-check mcp-scope-option">
      <input v-model="form.scopeKind" type="radio" value="limited" data-mcp-scope="limited" />
      <span>{{ t('mcpScopeLimited') }}</span>
    </label>
    <div v-if="form.scopeKind === 'limited'" class="mcp-scope-picker">
      <div class="mcp-scope-column">
        <span class="mcp-label">{{ t('mcpScopeFolders') }}</span>
        <small class="mcp-hint">{{ t('mcpScopeFoldersHint') }}</small>
        <div class="mcp-pick-list">
          <label v-for="folder in folderRows" :key="folder.id" class="mcp-check" :style="{ paddingLeft: `${folder.depth * 18}px` }">
            <input type="checkbox" :checked="form.folders.includes(folder.id)" :data-mcp-folder="folder.id" @change="toggle(form.folders, folder.id)" />
            <FolderIcon :size="15" aria-hidden="true" /><span>{{ folder.name }}</span>
          </label>
        </div>
      </div>
      <div class="mcp-scope-column">
        <span class="mcp-label">{{ t('mcpScopeResources') }}</span>
        <input v-model="resourceQuery" class="dashboard-modal-input" :placeholder="t('mcpScopeSearch')" data-mcp-resource-search />
        <div class="mcp-pick-list">
          <label v-for="resource in shownResources" :key="resource.key" class="mcp-check">
            <input type="checkbox" :checked="isPicked(resource)" :data-mcp-resource="resource.key" @change="toggleResource(resource)" />
            <span class="mcp-type">{{ typeLabel(resource) }}</span><span>{{ resource.title }}</span>
          </label>
        </div>
      </div>
    </div>
  </fieldset>

  <fieldset v-if="!editing || editing.canExtend === true" class="mcp-field">
    <legend class="mcp-label">{{ t(editing ? 'mcpExtend' : 'mcpLifetime') }}</legend>
    <div class="mcp-segments" :class="{ 'is-extension': editing }" role="radiogroup">
      <button
        v-for="days in editing ? [0, ...LIFETIMES] : LIFETIMES"
        :key="days"
        type="button"
        role="radio"
        :aria-checked="form.days === days"
        :class="{ active: form.days === days }"
        :data-mcp-days="days"
        @click="form.days = days"
      >{{ days ? (editing ? '+' : '') + days + ' ' + t('mcpDays') : t('mcpNoExtension') }}</button>
    </div>
  </fieldset>
  <small v-if="loadFailed && form.scopeKind === 'limited'" role="alert">{{ t('mcpPickerFailed') }}</small>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, toRef } from 'vue';
import { Folder as FolderIcon } from '@lucide/vue';
import {
  canvas, htmlDocuments, interactiveTemplates, resourceFolders, textDocuments,
  type McpTokenRecord, type McpTokenAction, type McpTokenResourceType, type ResourceFolderSummary,
} from '../../api/client';
import { useI18n } from '../../composables/useI18n';
import { ACTIONS, type McpAccess } from './mcpAccess';

const props = defineProps<{ form: McpAccess; editing?: McpTokenRecord | null }>();
const form = toRef(props, 'form');
const { t } = useI18n();
const loadFailed = ref(false);
/** `templateType` tells a board from a character sheet: both are interactive templates to a token. */
type PickResource = { key: string; type: McpTokenResourceType; id: string; title: string; templateType?: string };

const LIFETIMES = [7, 30, 90, 365] as const;
const folders = ref<ResourceFolderSummary[]>([]);
const resources = ref<PickResource[]>([]);
const resourceQuery = ref('');

/** Folders as a tree, parents first, with their depth. */
const folderRows = computed(() => {
  const all = folders.value;
  const ids = new Set(all.map((folder) => folder.id));
  const rows: { id: string; name: string; depth: number }[] = [];
  const walk = (parentId: string | null, depth: number) => {
    for (const folder of all
      .filter((entry) => (entry.parentId && ids.has(entry.parentId) ? entry.parentId : null) === parentId)
      .sort((a, b) => a.name.localeCompare(b.name))) {
      rows.push({ id: folder.id, name: folder.name, depth });
      walk(folder.id, depth + 1);
    }
  };
  walk(null, 0);
  if (props.editing?.scope.kind === 'limited') {
    for (const folder of props.editing.scope.folders) {
      if (!ids.has(folder.id)) rows.push({ id: folder.id, name: folder.name || folder.id, depth: 0 });
    }
  }
  return rows;
});

const shownResources = computed(() => {
  const query = resourceQuery.value.trim().toLowerCase();
  const choices = [...resources.value];
  if (props.editing?.scope.kind === 'limited') {
    const known = new Set(choices.map(entry => entry.key));
    for (const { type, id, title } of props.editing.scope.resources) {
      const key = `${type}:${id}`;
      if (!known.has(key)) choices.push({ key, type, id, title: title || id });
    }
  }
  const picked = choices.filter((resource) => isPicked(resource));
  const matches = query
    ? choices.filter((resource) => !isPicked(resource) && resource.title.toLowerCase().includes(query)).slice(0, 30)
    : [];
  return [...picked, ...matches];
});

const isPicked = (resource: PickResource) =>
  form.value.resources.some((entry) => entry.type === resource.type && entry.id === resource.id);

function toggle(list: string[], value: string) {
  const index = list.indexOf(value);
  if (index >= 0) list.splice(index, 1);
  else list.push(value);
}

function toggleAction(action: McpTokenAction) {
  if (action === 'read') return;
  toggle(form.value.actions, action);
}

function toggleResource(resource: PickResource) {
  const index = form.value.resources.findIndex((entry) => entry.type === resource.type && entry.id === resource.id);
  if (index >= 0) form.value.resources.splice(index, 1);
  else form.value.resources.push({ type: resource.type, id: resource.id });
}

const typeLabel = (resource: PickResource) => {
  if (resource.type === 'canvas') return t('canvas');
  if (resource.type === 'html-document') return 'HTML';
  if (resource.type === 'interactive-template') return t(resource.templateType === 'trello-board' ? 'mcpTypeBoard' : resource.templateType === 'wishlist' ? 'mcpTypeWishlist' : 'mcpTypeSheet');
  return t('document');
};

async function loadPickers() {
  const [folderList, canvases, htmlList, textList, templateList] = await Promise.all([
    resourceFolders.list(),
    canvas.list(),
    htmlDocuments.list(),
    textDocuments.list(),
    // Boards and character sheets; a failure here must not empty the whole picker.
    interactiveTemplates.list().catch(() => ({ templates: [] as { id: string; title?: string; templateType?: string }[] })),
  ]);
  folders.value = [...folderList.own, ...folderList.shared];
  const entry = (type: McpTokenResourceType, item: { id: string; title?: string }) => ({
    key: `${type}:${item.id}`,
    type,
    id: item.id,
    title: item.title || item.id,
  });
  const seen = new Set<string>();
  resources.value = [
    ...[...canvases.own, ...canvases.shared].map((item) => entry('canvas', item)),
    ...htmlList.documents.map((item) => entry('html-document', item)),
    ...textList.documents.map((item) => entry('text-document', item)),
    ...templateList.templates.map((item) => ({ ...entry('interactive-template', item), templateType: item.templateType })),
  ].filter((item) => (seen.has(item.key) ? false : (seen.add(item.key), true)));
}

onMounted(() => loadPickers().catch(() => { loadFailed.value = true; }));
</script>

<style scoped>
.mcp-label { font-size: 11px; font-weight: 600; color: var(--ui-text-secondary); text-transform: uppercase; letter-spacing: 0.05em; }
.mcp-field { display: grid; gap: 6px; margin: 0; padding: 0; border: 0; min-width: 0; }
.mcp-check { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 4px 0; cursor: pointer; color: var(--ui-text); }
.mcp-scope-option { flex-wrap: nowrap; }
.mcp-scope-option input { flex: none; }
.mcp-check span { overflow-wrap: anywhere; min-width: 0; }
.mcp-check input { accent-color: var(--color-brands); }
.mcp-check small, .mcp-hint { color: var(--ui-text-secondary); font-size: 12px; }
.mcp-scope-picker { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr)); gap: 14px; margin-top: 6px; }
.mcp-scope-column { display: grid; gap: 6px; align-content: start; min-width: 0; }
.mcp-pick-list { max-height: 240px; overflow-y: auto; padding: 6px 10px; border: 1px solid var(--ui-glass-border); border-radius: 14px; background: var(--ui-glass-btn-bg); box-shadow: inset 0 1px 0 var(--ui-glass-highlight); }
.mcp-type { font-size: 11px; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--ui-glass-border); color: var(--ui-text-secondary); }
.mcp-segments { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 3px; border: 1px solid var(--ui-glass-border); border-radius: 999px; background: var(--ui-glass-btn-bg); box-shadow: inset 0 1px 0 var(--ui-glass-highlight); width: fit-content; }
.mcp-segments button { min-height: 32px; padding: 0 14px; border: 1px solid transparent; border-radius: 999px; background: transparent; color: var(--ui-text-secondary); font: inherit; font-size: 13px; cursor: pointer; }
.mcp-segments button:hover:not(.active) { background: var(--ui-glass-btn-hover); }
.mcp-segments button.active { border-color: var(--ui-glass-accent-border); background: var(--ui-glass-accent-bg); color: var(--ui-glass-accent-text); box-shadow: var(--ui-glass-accent-glow); }
@media (max-width: 640px) {
  .mcp-segments { width: 100%; border-radius: 16px; }
  .mcp-segments button { flex: 1 0 40%; min-height: 40px; }
  .mcp-segments.is-extension { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .mcp-segments.is-extension button:first-child { grid-column: 1 / -1; }
  .mcp-check { min-height: 40px; }
}
</style>
