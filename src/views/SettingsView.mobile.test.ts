// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import SettingsView from './SettingsView.vue';
import { useI18n } from '../composables/useI18n';

const route = reactive({ query: {} as Record<string, string | undefined> });
const replace = vi.fn((to: { query: Record<string, string | undefined> }) => {
  route.query = to.query;
});

vi.mock('vue-router', () => ({
  useRoute: () => route,
  useRouter: () => ({ replace }),
}));

vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  getCurrentUser: vi.fn(() => ({ id: 'u1', name: 'Ada', email: 'ada@example.com' })),
  htmlDocuments: {
    settings: vi.fn().mockResolvedValue({ model: 'openai/gpt-4.1-mini', hasOpenRouterKey: true }),
    updateSettings: vi.fn().mockResolvedValue({}),
  },
}));

const readRepoFile = (relPath: string) => readFileSync(resolve(process.cwd(), relPath), 'utf8');

function mountSettingsView() {
  return mount(SettingsView, {
    global: {
      stubs: {
        RouterLink: { template: '<a><slot /></a>' },
        AccountMenu: true,
        ThemeSelector: true,
        HubOverrideField: true,
        PlanSettingsPanel: true,
        TagsSettingsPanel: true,
        ContactsSettingsPanel: true,
        DriveDevicesView: true,
        McpTokensPanel: true,
      },
    },
  });
}

describe('SettingsView mobile UX & safe-area CSS invariants', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    route.query = {};
    useI18n().setLocale('ru');
  });

  it('gives every Settings nav tab a concise mobile label in both ru and en', async () => {
    const wrapper = mountSettingsView();
    await flushPromises();

    const ruShorts = wrapper.findAll('.settings-nav-short').map((el) => el.text().trim());
    expect(ruShorts).toEqual(['Общие', 'Тариф', 'Теги', 'Контакты', 'Q Control', 'MCP', 'HTML']);
    for (const label of ruShorts) {
      expect(label.length).toBeGreaterThan(0);
      expect(label.length).toBeLessThanOrEqual(12);
    }

    useI18n().setLocale('en');
    await flushPromises();

    const enShorts = wrapper.findAll('.settings-nav-short').map((el) => el.text().trim());
    expect(enShorts).toEqual(['General', 'Plan', 'Tags', 'Contacts', 'Q Control', 'MCP', 'HTML']);
    for (const label of enShorts) {
      expect(label.length).toBeGreaterThan(0);
      expect(label.length).toBeLessThanOrEqual(12);
    }
  });

  it('uses horizontal scroll pills (no flex: 1 1 0 cramping) and safe-area clearances in SettingsView.vue', () => {
    const sfc = readRepoFile('src/views/SettingsView.vue');

    expect(sfc).toMatch(/\.settings-page\s*\{[^}]*padding-bottom:\s*max\(24px,\s*env\(safe-area-inset-bottom,\s*0px\)\);/);
    expect(sfc).toMatch(/\.settings-topbar\s*\{[^}]*padding-top:\s*max\(12px,\s*env\(safe-area-inset-top,\s*0px\)\);/);

    const mobileBlock = sfc.slice(sfc.indexOf('@media (max-width: 760px)'));
    expect(mobileBlock).toMatch(/\.settings-back\s*\{\s*min-width:\s*44px;\s*min-height:\s*44px;\s*\}/);
    expect(mobileBlock).toMatch(/\.settings-nav\s*\{[^}]*display:\s*flex;[^}]*overflow-x:\s*auto;[^}]*gap:\s*4px;[^}]*-webkit-overflow-scrolling:\s*touch;[^}]*scroll-snap-type:\s*x proximity;/);
    expect(mobileBlock).toMatch(/\.settings-nav-item\s*\{[^}]*flex:\s*0\s+0\s+auto;[^}]*min-height:\s*44px;[^}]*padding:\s*0\s+14px;/);
    expect(mobileBlock).not.toMatch(/\.settings-nav-item\s*\{[^}]*flex:\s*1\s+1\s+0/);
  });

  it('19-explorer-redesign.css applies top safe-area, fixes double bottom inset on tabbar, and enforces mobile touch targets', () => {
    const css = readRepoFile('src/styles/19-explorer-redesign.css');

    expect(css).toMatch(/\.explorer-headroom\s+\.ws-header\s*\{[^}]*height:\s*calc\(50px\s*\+\s*env\(safe-area-inset-top,\s*0px\)\);[^}]*padding:\s*env\(safe-area-inset-top,\s*0px\)\s+14px\s+0;/);
    expect(css).toMatch(/\.dashboard-view\s+\.dashboard-sidebar\.explorer-sidebar\.mobile-open[\s\S]*?\{[^}]*padding-top:\s*env\(safe-area-inset-top,\s*0px\);/);

    const tabbarMatch = css.match(/\.dashboard-view\.is-android-app\s+\.explorer-mobile-tabbar\.mobile-tabbar\s*\{[^}]*\}/);
    expect(tabbarMatch?.[0]).toContain('bottom: calc(10px + env(safe-area-inset-bottom, 0px));');
    expect(tabbarMatch?.[0]).toContain('padding: 4px 6px;');
    expect(tabbarMatch?.[0]).not.toMatch(/padding:[^;]*safe-area-inset-bottom/);

    const tabItemMatch = css.match(/\.dashboard-view\.is-android-app\s+\.explorer-mobile-tabbar\s+\.m-tab\s*\{[^}]*\}/);
    expect(tabItemMatch?.[0]).toContain('min-height: 44px;');
    expect(tabItemMatch?.[0]).toContain('font-size: 11px;');

    expect(css).toMatch(/\.dashboard-view:not\(\.is-android-app\)\s+\.fab-create,\s*\.dashboard-view:not\(\.is-android-app\)\s+\.dashboard-fab\s*\{[^}]*bottom:\s*calc\(20px\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\);[^}]*width:\s*52px;[^}]*height:\s*52px;/);
    expect(css).toMatch(/\.dashboard-view\.is-android-app\s+\.fab-create,\s*\.dashboard-view\.is-android-app\s+\.dashboard-fab\s*\{[^}]*bottom:\s*calc\(74px\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\);[^}]*width:\s*52px;[^}]*height:\s*52px;/);

    expect(css).toMatch(/@media\s*\(max-width:\s*720px\),\s*\(pointer:\s*coarse\)\s*\{[\s\S]*\.dashboard-view\s+\.icon-btn,\s*\.dashboard-view\s+\.explorer-headroom-controls\s+\.dashboard-icon-button\s*\{[^}]*min-width:\s*44px;[^}]*min-height:\s*44px;/);
    expect(css).toMatch(/\.dashboard-view\.is-android-app\s+\.dashboard-central-shell\s+\.app-main:not\(\.app-main-gallery\)\s*>\s*\.dashboard-shell:not\(\.dashboard-shell-gallery\)\s*\{[^}]*padding-bottom:\s*calc\(136px\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\);/);
  });

  it('13-dashboard-actions.css moves selection bar to bottom thumb zone on mobile/touch and blocks coarse callouts', () => {
    const css = readRepoFile('src/styles/13-dashboard-actions.css');

    expect(css).toMatch(/@media\s*\(pointer:\s*coarse\)\s*\{[\s\S]*:is\(\.subfolder-card,\s*\.canvas-card,\s*\.dashboard-recent-card,\s*\.exp-row\)\s*\{[^}]*-webkit-touch-callout:\s*none;[^}]*user-select:\s*none;/);
    expect(css).toMatch(/@media\s*\(max-width:\s*720px\),\s*\(pointer:\s*coarse\)\s*\{[\s\S]*\.dashboard-selection-bar\s*\{[^}]*position:\s*fixed;[^}]*top:\s*auto;[^}]*bottom:\s*calc\(16px\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\);[^}]*z-index:\s*340;[^}]*gap:\s*6px;[^}]*padding:\s*6px\s+8px;/);
    expect(css).toMatch(/\.dashboard-view\.is-android-app\s+\.dashboard-selection-bar,\s*\.is-android-app\s+\.dashboard-selection-bar\s*\{[^}]*bottom:\s*calc\(74px\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\);/);
    expect(css).toMatch(/@media\s*\(max-width:\s*720px\),\s*\(pointer:\s*coarse\)\s*\{[\s\S]*\.dashboard-selection-icon\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/);
    expect(css).toMatch(/@media\s*\(max-width:\s*720px\),\s*\(pointer:\s*coarse\)\s*\{[\s\S]*\.dashboard-selection-bar-enter-from,\s*\.dashboard-selection-bar-leave-to\s*\{[^}]*transform:\s*translate\(-50%,\s*12px\);/);
    expect(css).toMatch(/\.is-android-app\s+\.dashboard-download-status\s*\{[^}]*bottom:\s*calc\(76px\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\);/);
  });

  it('03-dashboard-shell.css & 07-folder-navigation.css expose subfolder and card menu buttons cleanly on touch', () => {
    const shellCss = readRepoFile('src/styles/03-dashboard-shell.css');
    const folderCss = readRepoFile('src/styles/07-folder-navigation.css');

    expect(shellCss).toMatch(/\.dashboard-recent-card\s*\{[^}]*position:\s*relative;/);
    expect(shellCss).toMatch(/\.dashboard-recent-card\s+\.card-manage\s*\{/);

    expect(folderCss).toMatch(/\.subfolder-card\s*\{[^}]*position:\s*relative;[^}]*cursor:\s*pointer;/);
    expect(folderCss).toMatch(/\.subfolder-card\s+\.subfolder-card-menu\s*\{[^}]*position:\s*absolute;/);
    expect(folderCss).toMatch(/@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)\s*\{[\s\S]*\.subfolder-card:not\(:hover\):not\(:focus-within\)\s+\.subfolder-card-menu\s*\{[^}]*opacity:\s*0;/);
    expect(folderCss).toMatch(/@media\s*\(max-width:\s*720px\),\s*\(pointer:\s*coarse\)\s*\{[\s\S]*opacity:\s*1;[\s\S]*pointer-events:\s*auto;[\s\S]*\.dashboard-view\s+\.card-manage::after,\s*\.dashboard-view\s+\.subfolder-card\s+\.subfolder-card-menu::after\s*\{[^}]*inset:\s*-5px;/);
  });
});
