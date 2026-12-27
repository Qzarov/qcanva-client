// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./popup-dialogs.css', import.meta.url), 'utf8');

describe('question dialogs in a very low window', () => {
  it('keep 120px for the text and let the whole body scroll', () => {
    expect(css).toMatch(/@media \(max-height: 460px\) \{\s*\.ui-modal \.dlg-fit-root \{ flex: none; \}\s*\.ui-modal \.dlg-fit-root > \.dlg-fit-scroll \{ flex: none; max-height: 120px; \}/);
  });

  it('puts the list of files at risk first there, so that it is seen before the destructive button', () => {
    expect(css).toMatch(/\.ui-modal \.dlg-fit-scroll > \[data-logout-impact\] \{ order: -1; \}/);
  });
});
