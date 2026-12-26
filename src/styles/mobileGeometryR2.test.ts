// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.resolve(ROOT, rel), 'utf8');

describe('Wave 4 Round 2 mobile geometry & 44x44px hitboxes', () => {
  it('enforces 44x44px circular DOM boxes on card-manage & subfolder-card-menu in 07-folder-navigation.css', () => {
    const css = read('src/styles/07-folder-navigation.css');
    expect(css).toMatch(/\.subfolder-card-menu\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;[^}]*border-radius:\s*999px;/s);
    expect(css).toMatch(/\[data-mobile-tile-cols='3'\]\s*\.card-manage[\s\S]*?width:\s*44px;[^}]*height:\s*44px;[^}]*padding:\s*6px;[^}]*background-clip:\s*content-box;/s);
  });

  it('enforces 44x44px circular sidebar buttons in 19-explorer-redesign.css and GallerySidebar.vue', () => {
    const explorerCss = read('src/styles/19-explorer-redesign.css');
    expect(explorerCss).toMatch(/\.sb-brand-mini[\s\S]*?\.tree-alb-add-btn\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;[^}]*border-radius:\s*999px;/s);
    expect(explorerCss).toMatch(/\.tree-twisty,[\s\S]*?width:\s*44px;[^}]*height:\s*44px;[^}]*border-radius:\s*999px;/s);

    const galleryVue = read('src/components/photos/GallerySidebar.vue');
    expect(galleryVue).toMatch(/@media\s*\(max-width:\s*960px\),\s*\(pointer:\s*coarse\)[\s\S]*?\.gs-row-main\s*\{[^}]*min-height:\s*44px;/s);
    expect(galleryVue).toMatch(/\.tree-alb-add-btn,[\s\S]*?\.gs-more-btn\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;[^}]*border-radius:\s*999px;/s);
  });

  it('prevents FloatingMultiselectBar .fmb-actions from overflowing into .fmb-clear at 360px', () => {
    const fmb = read('src/components/dashboard/FloatingMultiselectBar.vue');
    expect(fmb).toMatch(/\.fmb-bar\.is-compact\s+\.fmb-actions\s*\{[^}]*flex:\s*1 1 0%;[^}]*min-width:\s*0;[^}]*overflow-x:\s*auto;/s);
  });

  it('enforces 44x44px circular search & filter controls in ExplorerInlineSearch.vue and ActiveFiltersStrip.vue', () => {
    const search = read('src/components/dashboard/ExplorerInlineSearch.vue');
    expect(search).toMatch(/\.s2-clear-btn,\s*\.s2-fpop-close\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;[^}]*border-radius:\s*999px;/s);
    expect(search).toMatch(/\.s2-filter-btn\s*\{[^}]*height:\s*44px;[^}]*min-width:\s*44px;[^}]*border-radius:\s*999px;/s);

    const afs = read('src/components/dashboard/ActiveFiltersStrip.vue');
    expect(afs).toMatch(/\.afs-chip\s*\{[^}]*min-height:\s*44px;[^}]*border-radius:\s*999px;/s);
    expect(afs).toMatch(/\.afs-chip-remove\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;[^}]*border-radius:\s*999px;/s);
    expect(afs).toMatch(/\.afs-reset-btn\s*\{[^}]*min-height:\s*44px;[^}]*border-radius:\s*999px;/s);
  });

  it('enforces 44x44px circular wishlist spoil-eye button and AppDialogHost / ExplorerHeadroomBar polish', () => {
    const wl = read('src/styles/21-wishlist-board.css');
    expect(wl).toMatch(/\[data-testid='wl-spoil-eye'\]\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;[^}]*border-radius:\s*999px;/s);

    const dialog = read('src/components/AppDialogHost.vue');
    expect(dialog).toMatch(/\.app-dialog-field\s*\{[^}]*min-height:\s*46px;[^}]*border-radius:\s*999px;[^}]*font-size:\s*16px;/s);
    expect(dialog).toMatch(/\.app-dialog-actions button\s*\{[^}]*min-height:\s*46px;[^}]*border-radius:\s*999px;/s);
    expect(dialog).toContain('--ui-modal-winter-padding-top-mobile: 28px;');

    const headroom = read('src/components/dashboard/ExplorerHeadroomBar.vue');
    expect(headroom).toMatch(/\.sb-expand-btn\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;[^}]*border-radius:\s*999px;[^}]*border:\s*1px solid var\(--ui-glass-border\);/s);
  });
});
