import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// In the light theme --ui-surface-subtle (#f4f6f3) is almost the page colour
// (#f5f7f4), so tiles waiting for a preview were invisible and a slow feed
// looked empty. The feed must use its own, visibly darker placeholder there.

const source = fs.readFileSync(path.resolve(__dirname, 'PhotosFeed.vue'), 'utf8');
const css = source.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] ?? '';

function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`));
  expect(match, `Missing CSS rule for ${selector}`).not.toBeNull();
  return match![1]!;
}

describe('PhotosFeed tile placeholder contrast', () => {
  it('derives the light-theme placeholder from the theme text and page colours', () => {
    const light = rule(":root[data-theme='light'] .pf");
    expect(light).toMatch(/--pf-placeholder:\s*color-mix\(in srgb, var\(--ui-text\) 8%, var\(--ui-page\)\)/);
  });

  it('paints pending tiles and the first-load skeleton with the placeholder colour', () => {
    expect(rule('.pf-nothumb')).toMatch(/background-color:\s*var\(--pf-placeholder/);
    expect(rule('.pf-feed-skeleton-tile')).toMatch(/var\(--pf-placeholder/);
  });

  it('keeps the dark theme on the shared subtle surface', () => {
    expect(rule('.pf')).toMatch(/--pf-placeholder:\s*var\(--ui-surface-subtle/);
  });
});
