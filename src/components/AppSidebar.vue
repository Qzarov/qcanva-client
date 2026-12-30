<template>
  <SharedSidebarShell class="app-sidebar" aria-label="Primary navigation">
    <div class="sidebar-logo"><img v-if="planetEnabled()" :src="logoUrl()" class="q-brand-inline" alt="" />Canvas<span>.</span></div>
    <nav class="sidebar-nav" aria-label="Primary navigation">
      <router-link to="/" class="sidebar-item" :class="{ active: active === 'canvases' }">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <rect x="3" y="3" width="7" height="7" />
          <rect x="14" y="3" width="7" height="7" />
          <rect x="3" y="14" width="7" height="7" />
          <rect x="14" y="14" width="7" height="7" />
        </svg>
        Canvases
      </router-link>
      <router-link to="/html-docs" class="sidebar-item" :class="{ active: active === 'html' }">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14,2 14,8 20,8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </svg>
        HTML Docs
      </router-link>
      <router-link
        v-if="canManage"
        :to="{ name: 'settings', query: { section: 'html' } }"
        class="sidebar-item"
        :class="{ active: active === 'settings' }"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 0 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1A2 2 0 0 1 4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1A2 2 0 0 1 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.6V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l-.1-.1A2 2 0 0 1 19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.1a2 2 0 0 1 0 4H21a1.7 1.7 0 0 0-1.6 1Z" />
        </svg>
        Settings
      </router-link>
      <template v-if="isAdmin">
        <div class="sidebar-section-label">Admin</div>
        <router-link to="/admin" class="sidebar-item" :class="{ active: active === 'admin' }">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.07 4.93a10 10 0 0 1 0 14.14M4.93 4.93a10 10 0 0 0 0 14.14" />
          </svg>
          Admin
        </router-link>
      </template>
    </nav>
    <template #footer>
      <div v-if="canManage" class="sidebar-footer">
        <button class="sidebar-item" type="button" @click.stop="emit('logout')">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16,17 21,12 16,7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
          Sign out
        </button>
      </div>
    </template>
  </SharedSidebarShell>
</template>

<script setup lang="ts">
import { logoUrl, planetEnabled } from '../brand/planet';
import SharedSidebarShell from './SharedSidebarShell.vue';

withDefaults(defineProps<{
  active?: 'canvases' | 'html' | 'settings' | 'admin';
  canManage?: boolean;
  isAdmin?: boolean;
}>(), {
  active: 'html',
  canManage: false,
  isAdmin: false,
});

const emit = defineEmits<{ logout: [] }>();
</script>
