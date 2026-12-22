import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The desktop shell reaches other people's files in exactly one place each: one import and one use. Everything
 * else lives in `src/desktop/`. This keeps the four shared files easy to merge and to read.
 */
const root = resolve(__dirname, '..');
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8');
const lines = (rel: string, needle: RegExp) => read(rel).split('\n').filter((l) => needle.test(l));

const HOOKS: Array<{ file: string; use: RegExp; imp: RegExp }> = [
  { file: 'App.vue', use: /<DesktopShellHost\b/, imp: /^import DesktopShellHost from '\.\/desktop\/DesktopShellHost\.vue';$/ },
  {
    file: 'components/dashboard/ExplorerContextMenu.vue',
    use: /<DesktopStorageMenuItem\b/,
    imp: /^import DesktopStorageMenuItem from '\.\.\/\.\.\/desktop\/DesktopStorageMenuItem\.vue';$/,
  },
  {
    file: 'components/photos/GallerySidebar.vue',
    use: /<DesktopStorageMenuItem\b/,
    imp: /^import DesktopStorageMenuItem from '\.\.\/\.\.\/desktop\/DesktopStorageMenuItem\.vue';$/,
  },
  {
    file: 'components/AccountMenu.vue',
    use: /\binterceptLogout\(/,
    imp: /^import \{ interceptLogout \} from '\.\.\/desktop\/logoutIntercept';$/,
  },
];

describe('the desktop shell touches shared files once each', () => {
  for (const h of HOOKS) {
    it(`${h.file}: one import and one use, on one line each`, () => {
      expect(lines(h.file, h.use)).toHaveLength(1);
      expect(lines(h.file, h.imp)).toHaveLength(1);
      // the use is a single line: a tag or a call, not a block
      const use = lines(h.file, h.use)[0]!;
      expect(use.trim().endsWith('/>') || use.trim().endsWith(';') || use.includes('return')).toBe(true);
    });
  }

  it('App.vue registers the host in its components list (the only edit of an existing line)', () => {
    expect(lines('App.vue', /components: \{[^}]*\bDesktopShellHost\b[^}]*\}/)).toHaveLength(1);
  });

  it.each([
    'views/DashboardView.vue',
    'router/index.ts',
    'components/ui/UiModal.vue',
    'composables/useWinterTheme.ts',
  ])('%s knows nothing about the desktop shell', (rel) => {
    expect(read(rel)).not.toMatch(/DesktopShellHost|DesktopStorageMenuItem|logoutIntercept|connectOffer/);
  });
});
