import { expect, test, type Page } from '@playwright/test';
import { setupTextDocMocks } from './text-doc-fixtures';

// The editable page title is a UiTextarea; its scoped base style (font: inherit,
// surface background, visible border) must not override the document title look.
async function getTitleStyle(page: Page) {
  return page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('.text-doc-paper .text-doc-title-page-input');
    if (!el) throw new Error('.text-doc-title-page-input not found');
    const cs = getComputedStyle(el);
    return {
      fontSize: cs.fontSize,
      fontWeight: cs.fontWeight,
      backgroundColor: cs.backgroundColor,
      borderTopColor: cs.borderTopColor,
    };
  });
}

const TRANSPARENT = 'rgba(0, 0, 0, 0)';

test('desktop page title is large, bold and frameless', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setupTextDocMocks(page, { title: 'Big title' });
  await page.goto('/docs/reg-doc');
  await expect(page.locator('.text-doc-title-page-input')).toBeVisible();

  const style = await getTitleStyle(page);
  expect(style.fontSize).toBe('34px');
  expect(style.fontWeight).toBe('750');
  expect(style.backgroundColor).toBe(TRANSPARENT);
  expect(style.borderTopColor).toBe(TRANSPARENT);

  await page.locator('.text-doc-title-page-input').click();
  const focused = await getTitleStyle(page);
  expect(focused.backgroundColor).toBe(TRANSPARENT);
  expect(focused.borderTopColor).toBe(TRANSPARENT);
});

test('mobile page title keeps its own 24px size', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setupTextDocMocks(page, { title: 'Big title' });
  await page.goto('/docs/reg-doc');
  await expect(page.locator('.text-doc-title-page-input')).toBeVisible();

  const style = await getTitleStyle(page);
  expect(style.fontSize).toBe('24px');
  expect(style.fontWeight).toBe('750');
  expect(style.backgroundColor).toBe(TRANSPARENT);
  expect(style.borderTopColor).toBe(TRANSPARENT);

  await page.locator('.text-doc-title-page-input').click();
  const focused = await getTitleStyle(page);
  expect(focused.fontSize).toBe('24px');
  expect(focused.backgroundColor).toBe(TRANSPARENT);
  expect(focused.borderTopColor).toBe(TRANSPARENT);
});
