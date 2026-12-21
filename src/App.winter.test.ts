// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import App from './App.vue';
import WinterSnowfall from './components/dashboard/WinterSnowfall.vue';
import { useWinterTheme } from './composables/useWinterTheme';

vi.mock('./composables/useWinterSnowdrift', () => ({
  useGlobalWinterSnowdrifts: vi.fn(),
}));

const StubPage = defineComponent({
  name: 'StubPage',
  render() {
    return h('div', { class: 'stub-page' });
  },
});

function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/settings', name: 'settings', component: StubPage },
      { path: '/downloads', name: 'downloads', component: StubPage },
      { path: '/s/:token', name: 'shared-link', component: StubPage },
      { path: '/drive', name: 'drive', component: StubPage },
      { path: '/admin', name: 'admin', component: StubPage },
      { path: '/home', name: 'home', component: StubPage },
      { path: '/files', name: 'files', component: StubPage },
      { path: '/media', name: 'media', component: StubPage },
      { path: '/canvas/:id', name: 'canvas', component: StubPage },
      { path: '/docs/:id', name: 'text-document', component: StubPage },
      { path: '/edit/html/:id', name: 'html-document', component: StubPage },
      { path: '/templates/:id', name: 'interactive-template', component: StubPage },
      { path: '/w/:token', name: 'public-wishlist', component: StubPage },
    ],
  });
}

describe('App ambient winter snowfall', () => {
  const { winterEnabled } = useWinterTheme();
  const initialWinter = winterEnabled.value;

  afterEach(() => {
    winterEnabled.value = initialWinter;
  });

  async function mountAppAt(path: string) {
    const router = createTestRouter();
    await router.push(path);
    await router.isReady();
    const wrapper = mount(App, {
      global: {
        plugins: [router],
        stubs: {
          ActivityJournal: true,
          ToastContainer: true,
          AppDialogHost: true,
          UploadConflictDialogHost: true,
        },
      },
    });
    await flushPromises();
    return { wrapper, router };
  }

  it('mounts ambient home snowfall on standalone routes and respects winter toggle', async () => {
    winterEnabled.value = true;
    const { wrapper, router } = await mountAppAt('/settings');

    try {
      for (const path of ['/settings', '/downloads', '/s/demo-token', '/drive', '/admin']) {
        await router.push(path);
        await flushPromises();
        const snow = wrapper.findComponent(WinterSnowfall);
        expect(snow.exists(), `expected ambient snow on ${path}`).toBe(true);
        expect(snow.props('home')).toBe(true);
      }

      winterEnabled.value = false;
      await nextTick();
      expect(wrapper.findComponent(WinterSnowfall).exists()).toBe(false);
    } finally {
      wrapper.unmount();
    }
  });

  it('skips ambient snowfall on routes that mount their own WinterSnowfall', async () => {
    winterEnabled.value = true;
    const { wrapper, router } = await mountAppAt('/home');

    try {
      const ownSnowPaths = [
        '/home',
        '/files',
        '/media',
        '/canvas/c-1',
        '/docs/d-1',
        '/edit/html/h-1',
        '/templates/t-1',
        '/w/wish-token',
      ];
      for (const path of ownSnowPaths) {
        await router.push(path);
        await flushPromises();
        expect(wrapper.findComponent(WinterSnowfall).exists(), `expected no duplicate ambient snow on ${path}`).toBe(false);
      }
    } finally {
      wrapper.unmount();
    }
  });
});
