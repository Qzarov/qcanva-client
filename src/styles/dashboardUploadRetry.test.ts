import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/styles/14-dashboard-dialogs.css', 'utf8');

describe('dashboard upload «Retry»', () => {
  it('is at least 44px to the finger on a phone', () => {
    expect(css).toMatch(/@media \(max-width: 768px\) \{\s*\.dashboard-upload-retry \{[^}]*min-height: 44px;/);
  });
});
