import { isJsonCanvasPreviewEnabled } from '../navigation/jsonCanvasFlag';
import { defineAsyncComponent, defineComponent, h } from 'vue';
import { landingsEnabled } from '../landing/intent';
import { callbackPath, captureCallback } from '../utils/telegramAuth';
import { createRouter, createWebHistory } from 'vue-router';
import { getCurrentUser, isAuthenticated, isPasswordAccess } from '../api/client';
import { isPublicSectionEnabled } from '../navigation/publicSectionFlag';
import { translateLegacyDashboardQuery } from '../navigation/resourceUrls';
import { tabsEnabled } from '../tabs/flag';
import { ensureTabsFor, showTab } from '../tabs/registry';
import { readAppBack } from '../navigation/appBack';

captureCallback();

const productLanding = () => import('../views/ProductLanding.vue');
const driveView = () => import('../views/DriveView.vue');
const dashboardView = () => import('../views/DashboardView.vue');
const textDocumentView = () => import('../views/TextDocumentView.vue');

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
    // ----- Canonical hierarchical Explorer namespaces (T-051) -----
    {
      path: '/home',
      name: 'home',
      component: dashboardView,
      meta: { explorerAuth: true },
    },
    {
      path: '/dashboard',
      name: 'dashboard',
      meta: { explorerAuth: true },
      redirect: (to) => translateLegacyDashboardQuery(to.query as Record<string, unknown>),
    },
    {
      path: '/files/:pathMatch(.+\\.[mM][dD])',
      name: 'files-markdown',
      component: textDocumentView,
      meta: { requiresAuth: true },
    },
    {
      path: '/files/:pathMatch(.+\\.[mM][aA][rR][kK][dD][oO][wW][nN])',
      name: 'files-markdown-long',
      component: textDocumentView,
      meta: { requiresAuth: true },
    },
    {
      path: '/files',
      name: 'files',
      component: dashboardView,
      meta: { requiresAuth: true },
    },
    {
      path: '/files/:pathMatch(.*)*',
      name: 'files-path',
      component: dashboardView,
      meta: { requiresAuth: true },
    },
    {
      path: '/clouds/:provider/:pathMatch(.+\\.[mM][dD])',
      name: 'cloud-markdown',
      component: textDocumentView,
      meta: { requiresAuth: true },
    },
    {
      path: '/clouds/:provider/:pathMatch(.+\\.[mM][aA][rR][kK][dD][oO][wW][nN])',
      name: 'cloud-markdown-long',
      component: textDocumentView,
      meta: { requiresAuth: true },
    },
    {
      path: '/clouds/:provider',
      name: 'clouds',
      component: dashboardView,
      meta: { requiresAuth: true },
    },
    {
      path: '/clouds/:provider/:pathMatch(.*)*',
      name: 'clouds-path',
      component: dashboardView,
      meta: { requiresAuth: true },
    },
    {
      path: '/spaces',
      name: 'spaces',
      // `/albums` is the legacy spelling: same screen, the address stays as typed.
      alias: '/albums',
      component: dashboardView,
      meta: { requiresAuth: true },
    },
    {
      path: '/spaces/:albumKey/:pathMatch(.*)*',
      name: 'spaces-path',
      alias: '/albums/:albumKey/:pathMatch(.*)*',
      component: dashboardView,
      meta: { requiresAuth: true },
    },
    {
      path: '/shared',
      name: 'shared',
      component: dashboardView,
      meta: { requiresAuth: true },
    },
    {
      path: '/shared/:pathMatch(.*)*',
      name: 'shared-path',
      component: dashboardView,
      meta: { requiresAuth: true },
    },
    // «Мои ссылки» is folded into Spaces: the link filter is pre-selected.
    {
      path: '/my-links',
      name: 'my-links',
      redirect: { path: '/spaces', query: { access: 'link' } },
    },
    {
      path: '/media',
      name: 'media',
      component: dashboardView,
      meta: { requiresAuth: true },
    },
    {
      path: '/media/spaces/:albumKey',
      name: 'media-space',
      component: dashboardView,
      meta: { requiresAuth: true },
    },
    {
      path: '/media/people',
      name: 'media-people',
      component: dashboardView,
      meta: { requiresAuth: true },
    },
    {
      path: '/media/people/:personId',
      name: 'media-person',
      component: dashboardView,
      meta: { requiresAuth: true },
    },
    {
      path: '/trash',
      name: 'trash',
      component: dashboardView,
      meta: { requiresAuth: true },
    },
    {
      path: '/drive',
      name: 'drive',
      component: landingsEnabled ? driveEntry : driveView,
      meta: { requiresAuth: true },
      beforeEnter: (to) => {
        if (to.query.view === 'photos') {
          return { name: 'media' };
        }
      },
    },
    {
      // The trash is in the dashboard now.
      path: '/drive/trash',
      name: 'drive-trash',
      redirect: { name: 'trash' },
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
      redirect: { name: 'home', query: { type: 'html' } },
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
    ...(isJsonCanvasPreviewEnabled() ? [{
      path: '/preview/canvas/:id',
      name: 'canvas-file',
      component: () => import('../views/DriveCanvasFileView.vue'),
      meta: { requiresAuth: true },
    }] : []),
    {
      path: '/docs/file/:key',
      name: 'markdown-file',
      component: textDocumentView,
    },
    {
      path: '/docs/:id',
      name: 'text-document',
      component: textDocumentView,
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
  const needsExplorerAuth = Boolean(to.meta.explorerAuth) && !isPublicSectionEnabled();
  const needsAuth = Boolean(to.meta.requiresAuth) || needsExplorerAuth;
  if (needsAuth && (!isAuthenticated() || (to.name === 'mcp-authorize' && isPasswordAccess()))) {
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
  readAppBack();
  if (!tabsEnabled()) return;
  // Tab mode: the list of open tabs is per user and survives a restart; a
  // sign-in as someone else switches to their list.
  ensureTabsFor(getCurrentUser()?.id ?? null);
  showTab(to);
});

export default router;
