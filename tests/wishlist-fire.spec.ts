/** The fire of a wish with and without WebGL: the CPU has to draw what the shader draws, and draw it fast. */
import { expect, test } from '@playwright/test';
import { open } from './support/wishlist-dnd';

const MODULES = ['/src/composables/useWishlistFireShader.ts', '/src/composables/wishlistFireSoftware.ts'];

for (const dpr of [1, 2]) {
  for (const isLight of [false, true]) {
    test(`the CPU draws the same flames as the shader (${dpr}x, ${isLight ? 'light' : 'dark'})`, async ({ page }) => {
      await open(page);
      const frames = await page.evaluate(async ([shaderUrl, softwareUrl, ratio, light]) => {
        const shader = await import(/* @vite-ignore */ shaderUrl as string);
        const software = await import(/* @vite-ignore */ softwareUrl as string);
        const engine = shader.getSharedFireShaderEngine();
        const [padX, padBot] = [30, 20];
        const still = { waveActive: false, waveBoost: 0, headPos: 0, tailPos: 0, converge: 0, inflow: 0, cornerPower: 1, enclose: 1, flare: 0, pop: 0 };
        const wave = (phase: number) => ({ ...still, waveActive: true, ...shader.computeWishlistWaveTimeline(phase, true, true), cornerPower: phase > 0.8 ? 0.6 : 0 });
        const shots: Record<string, object> = {
          calm: still, flare: { ...still, flare: 0.8 }, pop1: { ...still, pop: 0.15 }, pop2: { ...still, pop: 0.5 },
          wave15: wave(0.15), wave30: wave(0.3), wave45: wave(0.45), wave60: wave(0.6), wave75: wave(0.75), wave88: wave(0.88),
          big30: { ...wave(0.3), h: 560 }, big75: { ...wave(0.75), h: 560 },
        };
        const canvas = (cw: number, ch: number) => {
          const el = document.createElement('canvas');
          el.width = cw * (ratio as number);
          el.height = ch * (ratio as number);
          const ctx = el.getContext('2d', { willReadFrequently: true })!;
          ctx.setTransform(ratio as number, 0, 0, ratio as number, 0, 0);
          return { el, ctx };
        };
        const sheet = document.createElement('div');
        sheet.id = 'fire-sheet';
        sheet.style.cssText = `position:fixed;inset:0;z-index:99999;overflow:auto;background:${light ? '#eef' : '#1c1f26'};display:grid;grid-template-columns:repeat(2,390px);align-content:start`;
        document.body.append(sheet);
        return Object.entries(shots).map(([name, shot], i) => {
          const params = { w: 330, h: 190, padX, padBot, nowSec: 12.3 + i * 1.7, seed: 0.6 + i * 1.7, baubleX: 21, baubleY: 25, isLight: light, ...shot };
          const [cw, ch] = [params.w + padX * 2, params.h + 72];
          const [a, b] = [canvas(cw, ch), canvas(cw, ch)];
          engine.renderTo2D(a.ctx, cw, ch, ratio, params);
          let ms = Infinity;
          for (let run = 0; run < 8; run += 1) {
            const from = performance.now();
            software.renderFireInSoftware(b.ctx, cw, ch, ratio, params);
            ms = Math.min(ms, performance.now() - from);
          }
          for (const { el } of [a, b]) {
            el.style.cssText = `width:${cw}px;height:${ch}px`;
            sheet.append(el);
          }
          const [p, q] = [a, b].map(({ el, ctx }) => ctx.getImageData(0, 0, el.width, el.height).data) as [Uint8ClampedArray, Uint8ClampedArray];
          let both = 0;
          let either = 0;
          let off = 0;
          for (let k = 0; k < p.length; k += 4) {
            const [x, y] = [p[k + 3]! > 128, q[k + 3]! > 128];
            if (x && y) {
              both += 1;
              off += (Math.abs(p[k]! - q[k]!) + Math.abs(p[k + 1]! - q[k + 1]!) + Math.abs(p[k + 2]! - q[k + 2]!)) / 3;
            }
            if (x || y) either += 1;
          }
          return { name, pixels: either, overlap: Number((both / Math.max(1, either)).toFixed(3)), color: Number((off / Math.max(1, both)).toFixed(1)), ms: Number(ms.toFixed(1)) };
        });
      }, [...MODULES, dpr, isLight] as const);
      if (process.env.SHOT_DIR) {
        await page.setViewportSize({ width: 800, height: 3900 });
        await page.locator('#fire-sheet').screenshot({ path: `${process.env.SHOT_DIR}/fire-${dpr}x-${isLight ? 'light' : 'dark'}.png` });
        console.log(JSON.stringify(frames));
      }
      for (const frame of frames) {
        expect(frame.pixels, frame.name).toBeGreaterThan(20);
        expect(frame.overlap, `${frame.name}: same shape`).toBeGreaterThan(0.85);
        expect(frame.color, `${frame.name}: same colours`).toBeLessThan(20);
      }
    });
  }
}

test('without WebGL a wish still catches fire: the wave runs around the card and ends in the bauble', async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext as (...args: unknown[]) => unknown;
    (HTMLCanvasElement.prototype as any).getContext = function getContext(...args: unknown[]) {
      return /webgl/.test(String(args[0])) ? null : real.apply(this, args);
    };
  });
  const wish = (i: number, priority: string) => ({ id: `w-${i}`, title: `Желание ${i}`, description: 'Короткое', url: null, imageUrl: null, priority, allowMultiple: false, fulfilled: false, archivedAt: null, order: i });
  await open(page, { role: 'owner', viewerMode: 'owner', items: [wish(0, 'normal'), ...[1, 2, 3, 4, 5].map((i) => wish(i, 'high'))] });
  await page.route('**/api/interactive-templates/wl-1/wishlist/items/*', (route) => route.fulfill({ json: wish(0, 'high') }));
  /** Lit pixels outside the bauble corner, and in it. */
  const lit = (id: string) => page.locator(`.wl-card[data-item-id="${id}"] .wl-flame-canvas`).evaluate((el) => {
    const canvas = el as HTMLCanvasElement;
    const count = { wave: 0, bauble: 0 };
    if (!canvas.width) return count;
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 3; i < data.length; i += 4) {
      if (data[i]! < 128) continue;
      const at = (i - 3) / 4;
      if (at % canvas.width < 90 && at / canvas.width < 110) count.bauble += 1;
      else count.wave += 1;
    }
    return count;
  });
  await expect.poll(async () => (await lit('w-1')).bauble).toBeGreaterThan(20);
  expect(await lit('w-0')).toEqual({ wave: 0, bauble: 0 });

  const card = page.locator('.wl-card[data-item-id="w-0"]');
  await card.hover();
  await page.evaluate(() => {
    const gaps: number[] = [];
    (window as any).__gaps = gaps;
    let before = performance.now();
    const tick = (now: number) => {
      gaps.push(now - before);
      before = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await card.locator('[data-testid="wl-hot-toggle"]').click();
  await expect.poll(async () => (await lit('w-0')).wave, { timeout: 6000 }).toBeGreaterThan(1500);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/live.png` });
  await expect.poll(async () => {
    const now = await lit('w-0');
    return now.wave === 0 && now.bauble > 20;
  }, { timeout: 12000 }).toBe(true);
  if (process.env.SHOT_DIR) console.log('GAPS', await page.evaluate(() => { const g = ((window as any).__gaps as number[]).slice(2).sort((a, b) => a - b); return { n: g.length, p50: g[g.length >> 1], p95: g[Math.floor(g.length * 0.95)], max: g.at(-1) }; }));
});
