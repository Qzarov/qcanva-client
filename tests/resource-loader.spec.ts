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
        await expect(mark).toHaveCSS('animation-timing-function', 'linear');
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
          const frames = [0, .1, .18, .3, .5, .58, .68, .8, .99, 1, 1.01, .005, .015, .665, .675].map(fraction => {
            for (const a of animations) a.currentTime = 4800 * fraction;
            const translation = new DOMMatrix(getComputedStyle(left).transform);
            const rotation = new DOMMatrix(style.transform);
            return {
              fraction,
              x: translation.e / parseFloat(style.width),
              y: translation.f / parseFloat(style.width),
              tilt: translation.b,
              face: Number(getComputedStyle(left).opacity),
              logo: Number(getComputedStyle(whole).opacity),
              cos: rotation.a,
              sin: rotation.b,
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
        // Check both axes during assembly, around the loop boundary and at the layer swap.
        for (const frame of frames) {
          const angle = frame.fraction * 4 * Math.PI;
          expect(frame.cos).toBeCloseTo(Math.cos(angle), 3);
          expect(frame.sin).toBeCloseTo(Math.sin(angle), 3);
          expect(Math.max(frame.logo, frame.face)).toBe(1);
        }
      }
    } finally {
      release();
    }
    await expect(page.locator('.ProseMirror')).toBeVisible();
    await expect(loader).toHaveCount(0);
  });
}
