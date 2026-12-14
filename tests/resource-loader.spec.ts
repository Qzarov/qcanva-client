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
      const mark = loader.locator('.startup-mark');
      const logo = loader.locator('.startup-whole');
      const facet = loader.locator('.startup-left');
      if (reduced) {
        await expect(mark).toHaveCSS('animation-name', 'none');
        await expect(logo).toHaveCSS('animation-name', 'none');
        await expect(logo).toHaveCSS('opacity', '1');
        await expect(facet).toBeHidden();
      } else {
        await expect(mark).toHaveCSS('animation-iteration-count', 'infinite');
        await expect(mark).toHaveCSS('animation-duration', '4.8s');
        // Use the same subtree as the startup handoff, including the rotating parent.
        const { pivot, frames } = await mark.evaluate(el => {
          const whole = el.querySelector('.startup-whole')!;
          const left = el.querySelector('.startup-left')!;
          const animations = el.getAnimations({ subtree: true });
          const turn = el.getAnimations()[0]!;
          if (!animations.includes(turn)) throw new Error('The handoff skipped the rotating mark');
          for (const a of animations) a.pause();
          const style = getComputedStyle(el);
          const pivot = style.transformOrigin.split(' ').map(x => parseFloat(x) / parseFloat(style.width));
          const frames = [0, .05, .1, .3, .5, .55, .6, .8, 1].map(fraction => {
            for (const a of animations) a.currentTime = 4800 * fraction;
            const translation = new DOMMatrix(getComputedStyle(left).transform);
            return {
              x: translation.e / parseFloat(style.width),
              y: translation.f / parseFloat(style.width),
              tilt: translation.b,
              face: Number(getComputedStyle(left).opacity),
              logo: Number(getComputedStyle(whole).opacity),
              rotation: new DOMMatrix(style.transform).a,
            };
          });
          return { pivot, frames };
        });
        expect(pivot[0]).toBeCloseTo(.5, 3);
        expect(pivot[1]).toBeCloseTo(.6296, 3);
        expect(frames[0].logo).toBe(1);
        expect(frames[1].x).toBeLessThan(0);
        expect(frames[1].x).toBeGreaterThan(-.15);
        for (const i of [2, 3, 4]) {
          expect(frames[i].face).toBe(1);
          expect(frames[i].x).toBeCloseTo(-.15, 3);
          expect(frames[i].y).toBeCloseTo(-.09, 3);
          expect(frames[i].tilt).toBe(0);
        }
        expect(frames[5].x).toBeCloseTo(frames[1].x, 3);
        for (const i of [6, 7, 8]) expect(frames[i].logo).toBe(1);
        // Halfway through either turn the mark is upside down.
        for (const i of [3, 7]) expect(frames[i].rotation).toBeCloseTo(-1);
        for (const i of [0, 2, 4, 6, 8]) expect(frames[i].rotation).toBeCloseTo(1);
        expect(frames[8]).toEqual(frames[0]);
      }
    } finally {
      release();
    }
    await expect(page.locator('.ProseMirror')).toBeVisible();
    await expect(loader).toHaveCount(0);
  });
}
