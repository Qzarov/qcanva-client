import { expect, test } from '@playwright/test';

for (const theme of ['dark', 'light'] as const) {
  test(`startup is visible before Vue and only runs once (${theme})`, async ({ page }) => {
    const reduced = theme === 'light';
    await page.setViewportSize(reduced ? { width: 360, height: 640 } : { width: 1200, height: 800 });
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await page.addInitScript(value => localStorage.setItem('qcanva:theme:v1', value), theme);

    let resume!: () => void;
    const hold = new Promise<void>(resolve => { resume = resolve; });
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.hostname === 'fonts.googleapis.com') {
        await hold;
        return route.abort();
      }
      if (request.resourceType() === 'script' && url.pathname !== '/theme-bootstrap.js') await hold;
      await route.continue();
    });

    await page.goto('/login', { waitUntil: 'commit' });
    const startup = page.locator('#q-startup');
    try {
      await expect(startup).toBeVisible();
      await expect(startup).toHaveCSS('pointer-events', 'none');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(startup.locator('.startup-whole')).toHaveCSS('animation-name', reduced ? 'none' : 'startup-reveal');
      await expect(startup.getByRole('img', { name: 'QSpace' })).toHaveText('QSpace');
      await expect(startup.locator('.startup-letters')).toHaveCSS('animation-name', reduced ? 'none' : 'startup-letter-phase');
      await expect(page.locator('#app')).toBeEmpty();
    } finally {
      resume();
    }
    await expect(page.locator('.auth-card')).toBeVisible();
    await expect(startup).toHaveCount(0);
    await page.locator('a[href="/register"]').click();
    await expect(page).toHaveURL(/\/register$/);
    await expect(startup).toHaveCount(0);
  });
}
