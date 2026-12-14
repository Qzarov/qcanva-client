import { expect, test } from '@playwright/test';
import { setupTextDocMocks } from './text-doc-fixtures';

for (const reduced of [false, true]) {
  test(`the document loader covers a pending request (${reduced ? 'static' : 'looping'})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await setupTextDocMocks(page);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/text-documents/reg-doc', async route => {
      await pending;
      await route.fallback();
    });

    await page.goto('/docs/reg-doc', { waitUntil: 'commit' });
    const loader = page.locator('.resource-loader');
    try {
      await expect(loader).toBeVisible();
      await expect(page.locator('#q-startup')).toHaveCount(0);
      await expect(loader).toHaveRole('status');
      await expect(loader).toHaveCSS('pointer-events', 'none');
      const logo = loader.locator('.startup-whole');
      const facet = loader.locator('.startup-left');
      if (reduced) {
        await expect(logo).toHaveCSS('animation-name', 'none');
        await expect(logo).toHaveCSS('opacity', '1');
        await expect(facet).toBeHidden();
      } else {
        await expect(logo).toHaveCSS('animation-iteration-count', 'infinite');
        // Seek the live CSS animations, without sleeping through two whole cycles.
        const frames = await loader.evaluate(el => {
          const whole = el.querySelector('.startup-whole')!;
          const left = el.querySelector('.startup-left')!;
          const animations = [whole, left].map(img => img.getAnimations()[0]!);
          for (const a of animations) a.pause();
          return [0, .22, .48, .79, 1].map(fraction => {
            for (const a of animations) a.currentTime = Number(a.effect!.getTiming().duration) * fraction;
            return {
              face: getComputedStyle(left).transform,
              visible: Number(getComputedStyle(left).opacity),
              logo: Number(getComputedStyle(whole).opacity),
              rotation: new DOMMatrix(getComputedStyle(whole).transform).a,
            };
          });
        });
        expect(frames[0].visible).toBeGreaterThan(0);
        expect(frames[1].logo).toBe(1);
        expect(frames[2].rotation).not.toBe(frames[1].rotation);
        expect(frames[3].rotation).toBeCloseTo(frames[1].rotation);
        expect(frames[4].face).not.toBe(frames[1].face);
        expect(frames[4]).toEqual(frames[0]);
      }
    } finally {
      release();
    }
    await expect(page.locator('.ProseMirror')).toBeVisible();
    await expect(loader).toHaveCount(0);
  });
}
