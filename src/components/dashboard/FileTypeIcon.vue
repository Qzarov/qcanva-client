<!-- A file's icon on a tile: its extension on the colour of its kind. No extension: a plain page. -->
<template>
  <span v-if="label" class="file-type" :class="`is-${family}`" :style="{ fontSize: `${size * 0.6}px`, '--tone': toneOfFamily(family) }" :data-file-type="label.toLowerCase()">{{ label }}</span>
  <FileIcon v-else :size="size" aria-hidden="true" />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { File as FileIcon } from '@lucide/vue';
import { familyOfExtension, toneOfFamily } from '../../dashboard/file-family';

const props = withDefaults(defineProps<{ name: string; size?: number }>(), { size: 15 });

const extension = computed(() => /[^.]\.([\p{L}\p{N}]{1,8})$/u.exec(props.name)?.[1]?.toLowerCase() ?? '');
/** Five letters fit; a longer extension keeps its beginning. */
const label = computed(() => extension.value.slice(0, 5).toUpperCase());
const family = computed(() => familyOfExtension(extension.value));
</script>

<style scoped>
.file-type {
  display: inline-grid;
  place-items: center;
  box-sizing: border-box;
  min-width: 2.6em;
  height: 1.75em;
  padding: 0 0.45em;
  border-radius: 0.42em;
  background: var(--tone);
  color: #fff;
  font-weight: 800;
  line-height: 1;
  letter-spacing: 0.01em;
  text-shadow: none;
  white-space: nowrap;
}
</style>
