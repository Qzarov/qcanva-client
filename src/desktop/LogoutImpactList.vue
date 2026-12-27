<script setup lang="ts">
import { computed } from 'vue';
import type { DriveLogoutImpact } from '../api/drive';
import { useI18n } from '../composables/useI18n';
import { formatBytes, formatFilesAndSize } from '../utils/deviceStatus';

/** Files that lose copies when this computer is disconnected (hub `logout-impact`): none left, or too few. */
const props = defineProps<{
  impact: DriveLogoutImpact;
  /** Another device is being removed, not this computer disconnected. */
  removing?: boolean;
  /** Id of the sentence that introduces the list, for the dialog's description. */
  introId?: string;
}>();
const { t, locale } = useI18n();

const groups = computed(() => [
  { id: 'zero', title: 'qcLogoutLosesZero' as const, data: props.impact.toZero },
  { id: 'below', title: 'qcLogoutLosesBelow' as const, data: props.impact.belowRequired },
].filter((g) => g.data.files > 0).map((g) => ({
  ...g,
  head: t(g.title).replace('{what}', formatFilesAndSize(g.data.files, g.data.bytes, locale.value, t)),
  // The hub sends at most 50 names per group; the rest is only counted.
  more: Math.max(0, g.data.files - g.data.sample.length),
})));
</script>

<template>
  <div class="impact" data-logout-impact>
    <p :id="introId" class="intro" role="alert">{{ t(removing ? 'qcLogoutLosesRemove' : 'qcLogoutLoses') }}</p>
    <div class="scroll" tabindex="0">
      <section v-for="g in groups" :key="g.id" :data-impact-group="g.id">
        <h3 class="head">{{ g.head }}</h3>
        <ul class="list">
          <li v-for="f in g.data.sample" :key="f.fileId" class="item" data-impact-file>
            <span class="name" data-impact-name :title="f.path">{{ f.name }}</span>
            <span class="meta">
              <span v-if="g.id === 'below'">{{ t('qcLogoutLosesCopies').replace('{have}', String(f.copiesAfter)).replace('{need}', String(f.required)) }}</span>
              <span v-if="f.trashed" data-impact-trashed>{{ t('qcLogoutLosesTrashed') }}</span>
              <span v-if="typeof f.sizeBytes === 'number'" data-impact-size>{{ formatBytes(f.sizeBytes) }}</span>
            </span>
          </li>
        </ul>
        <p v-if="g.more > 0" class="more" data-impact-more>{{ t('qcLogoutLosesMore').replace('{n}', String(g.more)) }}</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.impact { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.intro { margin: 0; font-size: 14px; line-height: 1.5; color: var(--ui-warning-foreground, var(--ui-warning)); }
.scroll { display: flex; flex-direction: column; gap: 12px; max-height: 40dvh; overflow-y: auto; padding: 10px 12px; border: 1px solid var(--ui-border); border-radius: var(--radius-sm, 8px); background: var(--ui-surface-subtle); }
.scroll:focus-visible { outline: 2px solid var(--ui-focus, currentColor); outline-offset: 2px; }
.head { margin: 0 0 6px; font-size: 13.5px; font-weight: 650; }
.list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; }
.item { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; font-size: 13px; }
.name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.meta { display: flex; gap: 8px; }
.meta, .more { flex: none; color: var(--ui-text-secondary, var(--ui-text-muted)); font-size: 12.5px; }
.more { margin: 6px 0 0; }
</style>
