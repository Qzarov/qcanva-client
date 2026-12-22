<script setup lang="ts">
import { defineAsyncComponent } from 'vue';
import { isDesktop, isStorageControlEnabled } from './bridge';
import type { StorageMenuEntry } from './storageRowId';

/**
 * «Keep on this computer» in the menu of a folder or album. This is only the door: in a browser, in the
 * Android app and with the storage control flag off it renders nothing and loads nothing, so those menus
 * stay exactly as they were. The item itself (and the storage data it needs) is loaded only in the desktop shell.
 */
defineProps<{
  /** The entries of a file-explorer menu (one of them: the folder or album under the cursor). */
  items?: ReadonlyArray<StorageMenuEntry>;
  /** Or an album of the gallery sidebar. */
  albumId?: string | null;
  /** Extra class of the host menu's own items. */
  itemClass?: string;
}>();
defineEmits<{ done: [] }>();

const enabled = isDesktop() && isStorageControlEnabled();
const Body = enabled ? defineAsyncComponent(() => import('./DesktopStorageMenuItemBody.vue')) : null;
</script>

<template>
  <component :is="Body" v-if="Body" :items="items" :album-id="albumId" :item-class="itemClass" @done="$emit('done')" />
</template>
