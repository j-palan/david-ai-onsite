import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.engine-status')).toHaveText('Ready', { timeout: 60000 });
  await expect(page.locator('.clip-row')).toHaveCount(112);
});

test('emotion and duration filtering retain honest empty states', async ({ page }) => {
  await page.getByRole('combobox', { name: 'Emotion', exact: true }).selectOption('angry');
  await expect(page.locator('.clip-row')).toHaveCount(4);
  await page.locator('.duration-filter > summary').click();
  await page.getByRole('spinbutton', { name: 'Min duration (s)' }).fill('100');
  await page.getByRole('button', { name: 'Apply duration' }).click();
  await expect(page.getByRole('heading', { name: 'No matching clips' })).toBeVisible();
  await page
    .locator('.filter-toolbar')
    .getByRole('button', { name: 'Clear filters', exact: true })
    .click();
  await expect(page.locator('.clip-row')).toHaveCount(112);
  await page.getByRole('combobox', { name: 'Emotion', exact: true }).selectOption('unknown');
  await expect(page.locator('.clip-row')).toHaveCount(80);
});

test('collections and manifest exports preserve full source data', async ({ page }) => {
  await page.locator('.duration-filter > summary').click();
  await page.getByRole('spinbutton', { name: 'Min duration (s)' }).fill('10');
  await page.getByRole('spinbutton', { name: 'Max duration (s)' }).fill('15');
  await page.getByRole('button', { name: 'Apply duration' }).click();
  await expect(page.locator('.clip-row')).toHaveCount(6);
  await page.getByRole('checkbox', { name: 'Select all results', exact: true }).check();
  await page.getByRole('button', { name: 'Save collection', exact: true }).click();
  await page.getByRole('textbox', { name: 'Collection name' }).fill('Training candidates');
  await page.getByRole('button', { name: 'Create collection', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Training candidates', exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator('.clip-row')).toHaveCount(112);
  await page
    .getByRole('button', { name: 'Open collection Training candidates', exact: true })
    .click();
  await expect(page.locator('.clip-row')).toHaveCount(6);
  await page.getByRole('button', { name: 'Export dataset', exact: true }).click();
  await page.getByRole('radio', { name: /JSONL manifest/ }).check();
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download dataset', exact: true }).click();
  const download = await downloadEvent;
  const rows = (await readFile((await download.path())!, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  expect(rows).toHaveLength(6);
  for (const row of rows) {
    expect(row.duration).toBeGreaterThanOrEqual(10);
    expect(row.duration).toBeLessThanOrEqual(15);
    expect(row.transcript).toBeTruthy();
    expect(row.source_content_hash).toHaveLength(64);
    expect(row).not.toHaveProperty('split');
    expect(row.source_split).toBe('dev-clean');
  }
});

test('inspect a clip, preview audio, and use it as an audio query', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Search audio', exact: true }).fill('a dog barking');
  await page.getByRole('combobox', { name: 'Search mode' }).selectOption('audio');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.locator('.clip-row').first().locator('.clip-text')).toHaveText('Dog');
  await page
    .locator('.clip-row')
    .first()
    .getByRole('button', { name: 'Play Dog', exact: true })
    .click();
  const audio = page.locator('audio');
  await expect
    .poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime))
    .toBeGreaterThan(0);
  await page
    .locator('.clip-row')
    .first()
    .getByRole('button', { name: /^Inspect clip/ })
    .click();
  await expect(page.getByRole('dialog', { name: 'Clip details' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recording', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Find similar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Similar clips' })).toBeVisible();
});

test('simplified export dialog has no duration or split assignment controls', async ({ page }) => {
  await page.locator('.clip-row').first().getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Export dataset', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export dataset' });
  await expect(dialog.getByRole('radio')).toHaveCount(3);
  await expect(dialog.getByRole('spinbutton')).toHaveCount(0);
  await expect(dialog.getByText(/Assign train|Exact duration/)).toHaveCount(0);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(
    results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.failureSummary) })),
  ).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Export dataset', exact: true })).toBeFocused();
});

test('desktop table is immediately visible and controls are accessible', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const bounds = await page.locator('.table-scroll').boundingBox();
  expect(bounds!.y).toBeLessThan(380);
  await page.getByRole('button', { name: 'Sort by duration', exact: true }).click();
  await expect(page.locator('th[aria-sort="ascending"]')).toBeVisible();
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(
    results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.failureSummary) })),
  ).toEqual([]);
  await page.screenshot({ path: 'test-results/desktop.png', fullPage: false });
});

test('mobile navigation, filters, and table fit the viewport', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const size of [
    { width: 375, height: 812 },
    { width: 812, height: 375 },
  ]) {
    await page.setViewportSize(size);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy();
  }
  await page.setViewportSize({ width: 375, height: 812 });
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(
    results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.failureSummary) })),
  ).toEqual([]);
  await page.screenshot({ path: 'test-results/mobile.png', fullPage: false });
});
