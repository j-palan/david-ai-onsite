import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Search engine ready')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('.clip-row')).toHaveCount(112);
});

test('source emotion filters distinguish annotated anger from unlabelled data', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Angry speech · annotated' }).click();
  await expect(page.locator('.clip-row')).toHaveCount(4);
  await expect(page.locator('.emotion-tag')).toHaveCount(4);
  await page.getByRole('spinbutton', { name: 'Min duration (s)' }).fill('100');
  await expect(page.getByText('No clips meet these requirements.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear metadata filters' }).click();
  await expect(page.locator('.clip-row')).toHaveCount(112);
  await page.getByLabel('Emotion · source label').selectOption('unknown');
  await expect(page.locator('.clip-row')).toHaveCount(80);
  await expect(page.locator('.emotion-tag')).toHaveCount(0);
});

test('duration curation, named collection persistence, and portable manifest export', async ({
  page,
}) => {
  await page.getByRole('button', { name: '10–15 second speech' }).click();
  await expect(page.getByRole('status', { name: 'Loading clips' })).toHaveCount(0);
  await expect
    .poll(async () => {
      const count = await page.locator('.clip-row').count();
      return count > 0 && count <= 8;
    })
    .toBeTruthy();
  await expect(page.locator('.clip-row').first()).toBeVisible();
  const count = await page.locator('.clip-row').count();
  expect(count).toBeGreaterThan(0);
  expect(count).toBeLessThanOrEqual(8);
  await page.getByRole('button', { name: `Select ${count} results`, exact: true }).click();
  await page.getByRole('button', { name: 'Save collection', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Collection name' })
    .fill('Ten second training candidates');
  await page.getByRole('button', { name: 'Create collection', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Ten second training candidates', exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator('.clip-row')).toHaveCount(112);
  await page
    .getByRole('button', { name: 'Open collection Ten second training candidates', exact: true })
    .click();
  await expect(page.locator('.clip-row')).toHaveCount(count);
  await page.getByRole('button', { name: 'Export dataset', exact: true }).click();
  await page.getByLabel('Export format').selectOption('jsonl');
  await page.getByLabel('Assign train / validation / test splits').check();
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download dataset', exact: true }).click();
  const download = await downloadEvent;
  const rows = (await readFile((await download.path())!, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  expect(rows).toHaveLength(count);
  for (const row of rows) {
    expect(row.duration).toBeGreaterThanOrEqual(10);
    expect(row.duration).toBeLessThanOrEqual(15);
    expect(row.source_content_hash).toHaveLength(64);
    expect(['train', 'validation', 'test']).toContain(row.split);
    expect(row.audio_path).toMatch(/^audio\//);
  }
});

test('audio search, playback and filtered audio-to-audio retrieval', async ({ page }) => {
  await page.getByRole('button', { name: 'A dog barking', exact: true }).click();
  await expect(page.locator('.clip-row').first().getByRole('heading')).toHaveText('Dog');
  await page
    .locator('.clip-row')
    .first()
    .getByRole('button', { name: 'Play Dog', exact: true })
    .click();
  const audio = page.locator('audio');
  await expect
    .poll(() => audio.evaluate((el: HTMLAudioElement) => el.currentTime))
    .toBeGreaterThan(0);
  const source = await audio.getAttribute('src');
  await page.getByLabel('Audio type', { exact: true }).selectOption('sound');
  await page.locator('.clip-row').first().getByRole('button', { name: 'Find similar' }).click();
  await expect(page.getByRole('heading', { name: 'Acoustically similar' })).toBeVisible();
  await expect(page.locator('.clip-row').first().getByRole('heading')).toHaveText('Dog');
  expect(await audio.getAttribute('src')).toEqual(source);
  await page.getByRole('button', { name: 'Explore data' }).click();
  await page.keyboard.press('/');
  await expect(page.getByRole('textbox', { name: 'Describe the audio' })).toBeFocused();
});

test('export transformations have explicit validation and accessible dialogs', async ({ page }) => {
  await page.getByRole('button', { name: 'Angry speech · annotated' }).click();
  await expect(page.locator('.clip-row')).toHaveCount(4);
  await page.getByRole('button', { name: 'Select 4 results', exact: true }).click();
  await page.getByRole('button', { name: 'Export dataset', exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Exact duration (s)' }).fill('10');
  await expect(page.getByRole('button', { name: 'Download dataset', exact: true })).toBeDisabled();
  await expect(page.getByRole('alert')).toContainText('shorter than 10s');
  const violations = (
    await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  ).violations;
  expect(
    violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.failureSummary) })),
  ).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Export dataset', exact: true })).toBeFocused();
});

test('desktop metadata controls and accessibility', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.getByText('Quality and format options', { exact: true }).click();
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(
    results.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => ({ target: n.target, message: n.failureSummary })),
    })),
  ).toEqual([]);
  await page.getByText('Quality and format options', { exact: true }).click();
  await page.screenshot({ path: 'test-results/desktop.png', fullPage: false });
});

test('mobile curation and landscape remain within viewport', async ({ page }) => {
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
    results.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => ({ target: n.target, message: n.failureSummary })),
    })),
  ).toEqual([]);
  await page.screenshot({ path: 'test-results/mobile.png', fullPage: false });
});
