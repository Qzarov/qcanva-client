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
        await expect(mark).toHaveCSS('animation-duration', '2.4s');
        await expect(facet).toHaveCSS('animation-duration', '4.8s');
        // Use the same subtree as the startup handoff, including the rotating parent.
        const { pivot, frames, angles } = await mark.evaluate(el => {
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
            return {
              x: translation.e / parseFloat(style.width),
              y: translation.f / parseFloat(style.width),
              tilt: translation.b,
              face: Number(getComputedStyle(left).opacity),
              logo: Number(getComputedStyle(whole).opacity),
            };
          });
          // Sample every 48ms, including the first frame of the next cycle.
          const angles = Array.from({ length: 102 }, (_, i) => {
            turn.currentTime = i * 48;
            const rotation = new DOMMatrix(style.transform);
            return Math.atan2(rotation.b, rotation.a) * 180 / Math.PI;
          });
          return { pivot, frames, angles };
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
        for (const frame of frames) expect(Math.max(frame.logo, frame.face)).toBe(1);

        // Unwrap the ±180° boundary. A stopped or reversed step fails the speed range.
        const steps = angles.slice(1).map((angle, i) => (angle - angles[i] + 360) % 360);
        for (const i of [0, 50, 100]) expect(angles[i]).toBeCloseTo(0, 2);
        expect(steps.slice(0, 100).reduce((sum, step) => sum + step, 0)).toBeCloseTo(720, 2);
        // Average speed is 150°/s. The two pulses vary from 75°/s to 200°/s.
        const speeds = steps.map(step => step / .048);
        expect(Math.min(...speeds)).toBeGreaterThan(70);
        expect(Math.max(...speeds)).toBeLessThan(205);
        for (const i of [9, 59]) expect(speeds[i]).toBeLessThan(85);
        for (const i of [34, 84]) expect(speeds[i]).toBeGreaterThan(195);
        for (const i of [9, 59, 100]) {
          expect(Math.abs(speeds[i] - speeds[i - 1])).toBeLessThan(8);
        }
      }
    } finally {
      release();
    }
    await expect(page.locator('.ProseMirror')).toBeVisible();
    await expect(loader).toHaveCount(0);
  });
}
