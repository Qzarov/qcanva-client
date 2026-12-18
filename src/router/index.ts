import { defineAsyncComponent, defineComponent, h } from 'vue';
import { landingsEnabled } from '../landing/intent';
import { callbackPath, captureCallback } from '../utils/telegramAuth';
import { createRouter, createWebHistory } from 'vue-router';
import { getCurrentUser, isAuthenticated, isPasswordAccess } from '../api/client';
import { tabsEnabled } from '../tabs/flag';
import { ensureTabsFor, showTab } from '../tabs/registry';

captureCallback();

const productLanding = () => import('../views/ProductLanding.vue');
const driveView = () => import('../views/DriveView.vue');

// Vue Router caches resolved lazy routes. Pick the view on each mount so
// signing in from the landing can open the explorer in the same session.
const driveEntry = defineComponent({
  name: 'DriveEntry',
  setup() {
    if (isAuthenticated()) {
      const Drive = defineAsyncComponent(driveView);
      return () => h(Drive);
    }
    const Landing = defineAsyncComponent(productLanding);
    return () => h(Landing, { intent: 'drive' });
  },
});

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: callbackPath, name: 'telegramCallback', component: () => import('../views/TelegramCallback.vue') },
    {
      path: '/login',
      name: 'login',
      component: () => import('../views/LoginView.vue'),
    },
    {
      path: '/register',
      name: 'register',
      component: () => import('../views/RegisterView.vue'),
    },
    {
      path: '/',
      name: 'landing',
      component: landingsEnabled ? productLanding : () => import('../views/LandingView.vue'),
      props: landingsEnabled ? { intent: 'photos' } : false,
    },
    ...(landingsEnabled ? [
      { path: '/photos', name: 'landing-photos', component: productLanding, props: { intent: 'photos' } },
      { path: '/workspace', name: 'landing-workspace', component: productLanding, props: { intent: 'workspace' } },
      { path: '/for/drive', name: 'landing-drive', component: productLanding, props: { intent: 'drive' } },
    ] : []),
    {
      path: '/dashboard',
      name: 'dashboard',
      component: () => import('../views/DashboardView.vue'),
    },
    {
      path: '/drive',
      name: 'drive',
      component: landingsEnabled ? driveEntry : driveView,
      meta: { requiresAuth: true },
      beforeEnter: (to) => {
        if (to.query.view === 'photos') {
          return { name: 'dashboard', query: { activity: 'gallery' } };
        }
      },
    },
    {
      // The trash is in the dashboard now.
      path: '/drive/trash',
      name: 'drive-trash',
      redirect: { name: 'dashboard', query: { section: 'trash' } },
      meta: { requiresAuth: true },
    },
    {
      // Q Control is a section of Settings now.
      path: '/drive/devices',
      name: 'drive-devices',
      redirect: { name: 'settings', query: { section: 'devices' } },
      meta: { requiresAuth: true },
    },
    {
      path: '/drive/:folderId',
      name: 'drive-folder',
      component: () => import('../views/DriveView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/html-docs',
      name: 'html-docs',
      redirect: { name: 'dashboard', query: { type: 'html' } },
      meta: { requiresAuth: true },
    },
    {
      path: '/edit/html/:id',
      name: 'html-document',
      component: () => import('../views/HtmlDocumentView.vue'),
    },
    {
      path: '/settings',
      name: 'settings',
      component: () => import('../views/SettingsView.vue'),
      meta: { requiresAuth: true },
    },
    // Old addresses, kept working: the MCP guide and the back's login-token
    // notice link to /mcp.
    { path: '/html-settings', redirect: { name: 'settings', query: { section: 'html' } } },
    {
      path: '/docs/file/:key',
      name: 'markdown-file',
      component: () => import('../views/TextDocumentView.vue'),
    },
    {
      path: '/docs/:id',
      name: 'text-document',
      component: () => import('../views/TextDocumentView.vue'),
    },
    {
      path: '/templates/:id',
      name: 'interactive-template',
      component: () => import('../views/BoardTemplateView.vue'),
      meta: { requiresAuth: true },
    },
    {
      // The public wishlist: anonymous guests book gifts here, so no auth guard.
      path: '/w/:token',
      name: 'public-wishlist',
      component: () => import('../views/PublicWishlistView.vue'),
    },
    {
      path: '/mcp/authorize',
      name: 'mcp-authorize',
      component: () => import('../views/McpAuthorizeView.vue'),
      meta: { requiresAuth: true },
    },
    { path: '/mcp', redirect: { name: 'settings', query: { section: 'mcp' } } },
    {
      path: '/admin',
      name: 'admin',
      component: () => import('../views/AdminView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/plugins',
      name: 'plugins',
      component: () => import('../views/PluginsView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/downloads',
      name: 'downloads',
      component: () => import('../views/DownloadsView.vue'),
    },
    {
      path: '/s/:token',
      name: 'shared-link',
      component: () => import('../views/SharedView.vue'),
    },
    {
      path: '/canvas/:id',
      name: 'canvas',
      component: () => import('../views/CanvasView.vue'),
    },
  ],
});

router.beforeEach((to) => {
  if (to.meta.requiresAuth && (!isAuthenticated() || (to.name === 'mcp-authorize' && isPasswordAccess()))) {
    if (landingsEnabled && to.name === 'drive' && Object.keys(to.query).every(key => key.startsWith('utm_'))) {
      return;
    }
    if (to.name === 'interactive-template' && typeof to.query.st === 'string' && to.query.st.trim()) {
      return;
    }
    return { name: 'login', query: { redirect: to.fullPath } };
  }
});

// A baseline reset on every successful navigation. Dashboard/document/canvas views set
// their own reactive title once mounted (useDocumentTitle); every other
// route (login, admin, ...) has none of its own, and without this reset it
// would otherwise keep showing whatever the PREVIOUS page's tab title was.
router.afterEach((to, _from, failure) => {
  if (failure) return;
  document.title = 'QCanva';
  if (!tabsEnabled()) return;
  // Tab mode: the list of open tabs is per user and survives a restart; a
  // sign-in as someone else switches to their list.
  ensureTabsFor(getCurrentUser()?.id ?? null);
  showTab(to);
});

export default router;
