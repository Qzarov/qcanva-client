import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@vue/compiler-sfc';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Files whose raw `addEventListener('pointermove' | 'mousemove', ...)` calls are
 * strictly active drag/resize gestures attached inside a `pointerdown` or
 * `mousedown` handler and detached on `pointerup` / `mouseup`.
 *
 * Every ambient or hover-driven pointer listener in `src/` MUST route through
 * `src/ui/topLayerGuard.ts` (`isPointerAllowedForElement`,
 * `addAmbientPointerListener`, or `hasActiveTopOverlay`) so background snowdrifts,
 * baubles, garlands, tooltips, hover grips, and future interactive elements never
 * react to the mouse underneath open modals, right-click context menus (ПКМ),
 * dropdowns, popovers, or sticky headers.
 */
const ACTIVE_DRAG_SESSION_ALLOWLIST = new Set([
  'src/components/ActivityJournal.vue',
  'src/components/board/BoardEditor.vue',
  'src/components/dashboard/DashboardSidebar.vue',
  'src/components/photos/DrivePhotos.vue',
  'src/components/photos/PhotoViewer.vue',
  'src/components/photos/PhotosFeed.vue',
  'src/components/explorer/PrioritySortBar.vue',
  'src/components/wishlist/WishlistBoard.vue',
  'src/composables/useDashboardMarquee.ts',
  'src/composables/useDashboardResourceDrag.ts',
  'src/composables/useStorageDrag.ts',
  'src/composables/useTextDocumentOutline.ts',
]);

const AMBIENT_POINTER_LISTENER_RE =
  /\.addEventListener\(\s*['"](?:pointermove|mousemove|pointerover|mouseover|pointerenter|mouseenter)['"]/g;

const TOP_LAYER_GUARD_IMPORT_RE = /from\s+['"][^'"]*ui\/topLayerGuard['"]/;
const TOP_LAYER_GUARD_CALL_RE =
  /\b(?:isPointerAllowedForElement|addAmbientPointerListener|hasActiveTopOverlay)\s*\(/;

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full));
      continue;
    }
    if (!entry.name.endsWith('.ts') && !entry.name.endsWith('.vue')) continue;
    if (
      entry.name.endsWith('.test.ts')
      || entry.name.endsWith('.spec.ts')
      || entry.name.endsWith('.d.ts')
    ) {
      continue;
    }
    results.push(full);
  }
  return results;
}

/**
 * Strips CSS block comments and checks selector headers inside `<style scoped>`
 * for `:global(...) <descendant>` (`B-066`: Vue's scoped compiler appends
 * `[data-v-xxx]` to the descendant outside `:global(...)`, silently breaking
 * global/teleported/root selector chains).
 */
function findBrokenScopedGlobalSelectors(cssContent: string): string[] {
  const stripped = cssContent.replace(/\/\*[\s\S]*?\*\//g, '');
  const broken: string[] = [];
  const headerRe = /([^{}]+)\{/g;
  let match: RegExpExecArray | null;
  while ((match = headerRe.exec(stripped)) !== null) {
    const rawHeader = match[1]?.trim() ?? '';
    if (!rawHeader || rawHeader.startsWith('@')) continue;
    for (const part of rawHeader.split(',')) {
      const sel = part.trim();
      if (/:global\([^)]+\)\s+[.#a-zA-Z\[*:>~+]/.test(sel)) {
        broken.push(sel);
      }
    }
  }
  return broken;
}

describe('topLayerGuard architectural lint', () => {
  it('wires installTopLayerObserver in App.vue and top-layer-guard.css in main.ts', () => {
    const appContent = fs.readFileSync(path.join(SRC_ROOT, 'App.vue'), 'utf8');
    const mainContent = fs.readFileSync(path.join(SRC_ROOT, 'main.ts'), 'utf8');

    expect(appContent).toMatch(/installTopLayerObserver\s*\(/);
    expect(mainContent).toMatch(/['"]\.\/styles\/top-layer-guard\.css['"]/);
  });

  it('requires every ambient/hover pointer listener in src/ to guard via src/ui/topLayerGuard.ts', () => {
    const violations: string[] = [];

    for (const fullPath of collectSourceFiles(SRC_ROOT)) {
      const relFromSrc = path.relative(SRC_ROOT, fullPath).replace(/\\/g, '/');
      const relFromRepo = `src/${relFromSrc}`;

      if (relFromRepo === 'src/ui/topLayerGuard.ts') continue;
      if (ACTIVE_DRAG_SESSION_ALLOWLIST.has(relFromRepo)) continue;

      const content = fs.readFileSync(fullPath, 'utf8');
      const matchingLines: string[] = [];

      AMBIENT_POINTER_LISTENER_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = AMBIENT_POINTER_LISTENER_RE.exec(content)) !== null) {
        const lineNum = content.slice(0, match.index).split(/\r?\n/).length;
        const snippet = match[0].replace(/\s+/g, ' ').trim();
        matchingLines.push(`${relFromRepo}:${lineNum} -> ${snippet}`);
      }

      if (matchingLines.length === 0) continue;

      const importsGuard = TOP_LAYER_GUARD_IMPORT_RE.test(content);
      const callsGuard = TOP_LAYER_GUARD_CALL_RE.test(content);
      if (!importsGuard || !callsGuard) {
        violations.push(
          ...matchingLines.map(
            (loc) =>
              `${loc} (missing topLayerGuard: use isPointerAllowedForElement / addAmbientPointerListener)`,
          ),
        );
      }
    }

    expect(violations).toEqual([]);
  });

  it('keeps ACTIVE_DRAG_SESSION_ALLOWLIST tight and restricted to real pointerdown/mousedown drag files', () => {
    const staleOrInvalid: string[] = [];

    for (const relFromRepo of ACTIVE_DRAG_SESSION_ALLOWLIST) {
      const fullPath = path.resolve(SRC_ROOT, '..', relFromRepo);
      if (!fs.existsSync(fullPath)) {
        staleOrInvalid.push(`${relFromRepo}: file no longer exists`);
        continue;
      }
      const content = fs.readFileSync(fullPath, 'utf8');
      AMBIENT_POINTER_LISTENER_RE.lastIndex = 0;
      if (!AMBIENT_POINTER_LISTENER_RE.test(content)) {
        staleOrInvalid.push(`${relFromRepo}: no longer attaches pointermove/mousemove`);
        continue;
      }
      if (!/\b(?:pointerdown|mousedown|pointerup|mouseup)\b/i.test(content)) {
        staleOrInvalid.push(`${relFromRepo}: missing pointerup/mouseup drag session lifecycle`);
      }
    }

    expect(staleOrInvalid).toEqual([]);
  });

  it('forbids broken :global(...) descendant selectors inside <style scoped> across all .vue files (B-066)', () => {
    const violations: string[] = [];

    for (const fullPath of collectSourceFiles(SRC_ROOT)) {
      if (!fullPath.endsWith('.vue')) continue;
      const relFromRepo = `src/${path.relative(SRC_ROOT, fullPath).replace(/\\/g, '/')}`;
      const source = fs.readFileSync(fullPath, 'utf8');
      const { descriptor } = parse(source, { filename: relFromRepo });

      descriptor.styles.forEach((styleBlock, idx) => {
        if (!styleBlock.scoped) return;
        for (const sel of findBrokenScopedGlobalSelectors(styleBlock.content)) {
          violations.push(`${relFromRepo} <style scoped #${idx + 1}> -> ${sel}`);
        }
      });
    }

    expect(violations).toEqual([]);
  });
});
