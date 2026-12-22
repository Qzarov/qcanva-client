<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue';
import { isDesktop, isStorageControlEnabled } from './bridge';
import { storageRowIdOf, type StorageMenuEntry } from './storageRowId';

/**
 * «Keep on this computer» in the menu of a folder or album. This is only the door: in a browser, in the
 * Android app and with the storage control flag off it renders nothing and loads nothing, so those menus
 * stay exactly as they were. The item itself (and the storage data it needs) is loaded only in the desktop shell.
 */
const props = defineProps<{
  /** The entries of a file-explorer menu (one of them: the folder or album under the cursor). */
  items?: ReadonlyArray<StorageMenuEntry>;
  /** Or an album of the gallery sidebar. */
  albumId?: string | null;
  /** Extra class of the host menu's own items. */
  itemClass?: string;
}>();
defineEmits<{ done: [] }>();

// The body (and the storage data it asks for) is loaded only for one Q Space folder or album: not for a file, a
// Yandex Disk entry, an empty place or a multiple selection, so those menus cost nothing.
const single = computed(() => (props.albumId ? true : props.items?.length === 1)
  && storageRowIdOf(props.items?.[0], props.albumId) !== null);
const enabled = isDesktop() && isStorageControlEnabled();
const Body = enabled ? defineAsyncComponent(() => import('./DesktopStorageMenuItemBody.vue')) : null;
</script>

<template>
  <component :is="Body" v-if="Body && single" :items="items" :album-id="albumId" :item-class="itemClass" @done="$emit('done')" />
</template>
