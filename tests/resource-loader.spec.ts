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
      const vortex = loader.locator('.startup-vortex');
      if (reduced) {
        await expect(mark).toHaveCSS('animation-name', 'none');
        await expect(logo).toHaveCSS('animation-name', 'none');
        await expect(logo).toHaveCSS('opacity', '1');
        await expect(facet).toBeHidden();
        await expect(vortex).toBeHidden();
      } else {
        await expect(mark).toHaveCSS('animation-iteration-count', 'infinite');
        await expect(mark).toHaveCSS('animation-duration', '2.4s');
        await expect(vortex).toBeVisible();
        await expect(facet).toBeHidden();
        await expect(vortex.locator('.blade-body')).toHaveCount(3);
        // Use the same subtree as the startup handoff, including the rotating parent.
        const { pivot, frames } = await mark.evaluate(el => {
          const whole = el.querySelector('.startup-whole')!;
          const blades = Array.from(el.querySelectorAll<SVGPathElement>('.blade-body'));
          const animations = el.getAnimations({ subtree: true });
          const turn = el.getAnimations()[0]!;
          if (!animations.includes(turn)) throw new Error('The handoff skipped the rotating mark');
          for (const a of animations) a.pause();
          const style = getComputedStyle(el);
          const pivot = style.transformOrigin.split(' ').map(x => parseFloat(x) / parseFloat(style.width));
          // Sample both turns plus the start of the next cycle, every 24ms.
          const frames = Array.from({ length: 102 }, (_, i) => {
            for (const a of animations) a.currentTime = i * 24;
            const tips = blades.map(blade => blade.getPointAtLength(0).x);
            const bounds = blades[0].getBBox();
            const rotation = new DOMMatrix(style.transform);
            return {
              angle: Math.atan2(rotation.b, rotation.a) * 180 / Math.PI,
              tips,
              outerEdge: bounds.y + bounds.height,
              logo: Number(getComputedStyle(whole).opacity),
            };
          });
          return { pivot, frames };
        });
        expect(pivot[0]).toBeCloseTo(.5, 3);
        expect(pivot[1]).toBeCloseTo(.6296, 3);
        for (const i of [0, 100]) {
          expect(frames[i].angle).toBeCloseTo(0, 2);
          expect(frames[i].logo).toBe(1);
          expect(frames[i].outerEdge).toBeCloseTo(132);
        }
        // The straight edge actually bows outward while the three tips spiral in.
        expect(frames[50].outerEdge).toBeGreaterThan(240);
        expect(frames[50].logo).toBe(0);
        for (const tip of frames[50].tips) expect(tip - frames[0].tips[0]).toBeGreaterThan(40);

        // Unwrap the ±180° boundary, then compare spread to angular speed.
        const steps = frames.slice(1).map((frame, i) => (frame.angle - frames[i].angle + 360) % 360);
        // One complete turn at maximum curvature, then a second as the blades close.
        expect(frames[50].angle).toBeCloseTo(0, 2);
        expect(steps.slice(0, 50).reduce((sum, step) => sum + step, 0)).toBeCloseTo(360, 2);
        expect(steps.slice(0, 100).reduce((sum, step) => sum + step, 0)).toBeCloseTo(720, 2);
        const speeds = steps.map(step => step / .024);
        expect(Math.min(...speeds)).toBeGreaterThan(80);
        expect(Math.max(...speeds)).toBeLessThan(605);
        expect(speeds[0]).toBeLessThan(90);
        expect(speeds[10]).toBeGreaterThan(130);
        expect(speeds[50]).toBeGreaterThan(595);
        expect(Math.abs(speeds[100] - speeds[99])).toBeLessThan(4);
        const rest = frames[0].tips[0];
        const range = frames[50].tips[0] - rest;
        // Maintain a broad vortex for at least 240ms on either side of peak speed.
        for (const i of [40, 60]) expect((frames[i].tips[0] - rest) / range).toBeGreaterThan(.9);
        for (let i = 1; i < 100; i++) {
          const speed = (speeds[i - 1] + speeds[i]) / 2;
          const normalized = (speed - 82.76) / (600 - 82.76);
          const expectedBend = 1 - (1 - normalized) ** 2;
          for (const tip of frames[i].tips) {
            const bend = (tip - rest) / range;
            expect(Math.abs(bend - expectedBend)).toBeLessThan(.025);
          }
        }
      }
    } finally {
      release();
    }
    await expect(page.locator('.ProseMirror')).toBeVisible();
    await expect(loader).toHaveCount(0);
  });
}
