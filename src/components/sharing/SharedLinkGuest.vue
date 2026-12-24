<!-- A shared folder for somebody without an account: the explorer's own bar and section, with the
     name of the product where the sidebar would be. -->
<template>
  <div class="app-layout dashboard-view" data-testid="shared-guest">
    <div class="dashboard-app-shell explorer-app-shell dashboard-app-shell-public">
      <div class="dashboard-central-shell">
        <ExplorerHeadroomBar
          v-model:search-query="query"
          :view-mode="viewMode"
          :show-nav-arrows="false"
          :show-mobile-menu-button="false"
          :show-active-filters-strip="false"
          :search-placeholder="t('linkFeedSearch').replace('{name}', linkShare.title)"
          :search-custom-facet-groups="facets?.groups"
          :search-results-count="facets?.results ?? null"
          data-testid="shared-topbar"
          @update:view-mode="setViewMode"
          @toggle-search-facet="(group, option) => facets?.toggle(group, option)"
          @reset-search-filters="facets?.reset()"
        >
          <template #left-extra>
            <router-link to="/" class="guest-brand" aria-label="Q Space"><QSpaceMark class="guest-mark" /><span>Q Space</span></router-link>
          </template>
          <template #actions>
            <FeedLayoutToggle :mode="spacesLayout" @update:mode="setSpacesLayout" />
          </template>
          <template #right>
            <div :ref="(el) => { actions = el as HTMLElement | null; }" class="space-top-actions"></div>
          </template>
        </ExplorerHeadroomBar>
        <main class="app-main dashboard">
          <div class="dashboard-shell">
            <SharedLinkFeed :share="linkShare" :query="query" guest :actions-to="actions" @facets="facets = $event" @preview="(item, list) => emit('link-preview', item, list)" />
          </div>
        </main>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import type { PublicShareItemDto, PublicShareUnlockedResponse } from '../../api/shares';
import { useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { useI18n } from '../../composables/useI18n';
import ExplorerHeadroomBar from '../dashboard/ExplorerHeadroomBar.vue';
import type { FeedFacetsBinding } from '../dashboard/feedFacets';
import FeedLayoutToggle from '../dashboard/FeedLayoutToggle.vue';
import SharedLinkFeed from '../dashboard/SharedLinkFeed.vue';
import QSpaceMark from '../QSpaceMark.vue';

defineProps<{ linkShare: PublicShareUnlockedResponse }>();
const emit = defineEmits<{ 'link-preview': [item: PublicShareItemDto, list: PublicShareItemDto[]] }>();

const { t } = useI18n();
const { viewMode, spacesLayout, setViewMode, setSpacesLayout } = useExplorerLayoutPrefs();
const query = ref('');
const actions = ref<HTMLElement | null>(null);
const facets = shallowRef<FeedFacetsBinding | null>(null);
</script>

<style scoped>
.guest-brand { display: inline-flex; align-items: center; flex: none; gap: 8px; color: var(--ui-text); font-size: 15px; font-weight: 700; text-decoration: none; white-space: nowrap; }
.guest-mark { flex: none; width: 27px; height: 24px; }
.guest-brand:focus-visible { outline: 2px solid var(--ui-focus); outline-offset: 3px; border-radius: 8px; }
@media (max-width: 640px) {
  .guest-brand { justify-content: center; min-width: 44px; min-height: 44px; }
  .guest-brand span { display: none; }
}
</style>
