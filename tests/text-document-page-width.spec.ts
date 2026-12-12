import { expect, test, type Page } from '@playwright/test';
import { setupTextDocMocks } from './text-doc-fixtures';

const SHORT_MARKDOWN = 'Hi\n';

async function setupShortDocMocks(page: Page) {
  await setupTextDocMocks(page, { title: 'Hi' });
  await page.route('http://localhost:3001/api/text-documents/reg-doc/markdown', async (route) => {
    await route.fulfill({
      json: {
        markdown: SHORT_MARKDOWN,
        revision: 1,
        title: 'Hi',
      },
    });
  });
}

async function getShellMetrics(page: Page) {
  return page.evaluate(() => {
    const shell = document.querySelector<HTMLElement>('.text-doc-editor-shell');
    if (!shell) {
      throw new Error('.text-doc-editor-shell not found');
    }
    const rect = shell.getBoundingClientRect();
    const maxWidth = Number.parseFloat(getComputedStyle(shell).maxWidth);
    return {
      width: rect.width,
      maxWidth,
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    };
  });
}

test('desktop reading column keeps 920px width in editor, source mode, and while typing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setupShortDocMocks(page);
  await page.goto('/docs/reg-doc');
  await expect(page.locator('.ProseMirror')).toBeVisible();

  const editorMetrics = await getShellMetrics(page);
  const expectedWidth = Number.isFinite(editorMetrics.maxWidth) ? editorMetrics.maxWidth : 920;
  expect(expectedWidth).toBe(920);
  expect(Math.abs(editorMetrics.width - expectedWidth)).toBeLessThanOrEqual(2);

  await page.locator('.ProseMirror').click();
  await page.keyboard.type('Short text');
  const afterEditorTyping = await getShellMetrics(page);
  expect(Math.abs(afterEditorTyping.width - expectedWidth)).toBeLessThanOrEqual(2);
  expect(Math.abs(afterEditorTyping.width - editorMetrics.width)).toBeLessThanOrEqual(2);

  await page.locator('[data-text-doc-mode="source"]').click();
  const sourceInput = page.locator('[data-text-doc-source-input]');
  await expect(sourceInput).toBeVisible();

  const sourceMetrics = await getShellMetrics(page);
  expect(Math.abs(sourceMetrics.width - expectedWidth)).toBeLessThanOrEqual(2);

  await sourceInput.click();
  await page.keyboard.type(' more text');
  const afterSourceTyping = await getShellMetrics(page);
  expect(Math.abs(afterSourceTyping.width - expectedWidth)).toBeLessThanOrEqual(2);
  expect(Math.abs(afterSourceTyping.width - sourceMetrics.width)).toBeLessThanOrEqual(2);
});

test('narrow viewport (390px) fills available width without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setupShortDocMocks(page);
  await page.goto('/docs/reg-doc');
  await expect(page.locator('.ProseMirror')).toBeVisible();

  const editorMetrics = await getShellMetrics(page);
  expect(Math.abs(editorMetrics.width - editorMetrics.clientWidth)).toBeLessThanOrEqual(2);
  expect(editorMetrics.scrollWidth).toBeLessThanOrEqual(editorMetrics.clientWidth);

  await page.locator('[data-text-doc-mode="source"]').click();
  await expect(page.locator('[data-text-doc-source-input]')).toBeVisible();

  const sourceMetrics = await getShellMetrics(page);
  expect(Math.abs(sourceMetrics.width - sourceMetrics.clientWidth)).toBeLessThanOrEqual(2);
  expect(sourceMetrics.scrollWidth).toBeLessThanOrEqual(sourceMetrics.clientWidth);
});
