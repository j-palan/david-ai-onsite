import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Search engine ready')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('.clip-row')).toHaveCount(72);
});

test('search, play, save and follow a sound', async ({ page }) => {
  await page.getByRole('button', { name: 'A dog barking', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Search results' })).toBeVisible();
  await expect(page.locator('.clip-row').first().getByRole('heading')).toHaveText('Dog');
  await page
    .locator('.clip-row')
    .first()
    .getByRole('button', { name: 'Play Dog', exact: true })
    .click();
  const audio = page.locator('audio');
  await expect(audio).toBeVisible();
  await expect
    .poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime))
    .toBeGreaterThan(0);
  await page
    .locator('.clip-row')
    .first()
    .getByRole('button', { name: 'Save Dog', exact: true })
    .click();
  await expect(
    page.locator('.clip-row').first().getByRole('button', { name: 'Unsave Dog', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  const sourceId = await audio.getAttribute('src');
  await page.locator('.clip-row').first().getByRole('button', { name: 'Find similar' }).click();
  await expect(page.getByRole('heading', { name: 'Follow the sound' })).toBeVisible();
  await expect(page.locator('.clip-row').first().getByRole('heading')).toHaveText('Dog');
  expect(await audio.getAttribute('src')).toEqual(sourceId);
  await page.getByRole('button', { name: 'Saved clips' }).click();
  await expect(page.locator('.clip-row')).toHaveCount(1);
  await page.reload();
  await page.getByRole('button', { name: 'Saved clips' }).click();
  await expect(page.locator('.clip-row')).toHaveCount(1);
});

test('combined sound search, transcript search, and filters', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Describe the audio' }).fill('a dog barking');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.locator('.clip-row').first().getByRole('heading')).toHaveText('Dog');
  await page.getByRole('button', { name: 'Speech', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Describe the audio' })
    .fill('a merchant with three daughters');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.locator('.clip-row').first().getByRole('heading')).toContainText(
    'merchant who had three daughters',
  );
  await page.getByRole('combobox', { name: 'Filter audio type' }).selectOption('sound');
  await expect(page.getByText('No clips in this view.')).toBeVisible();
  await page.getByRole('button', { name: 'Reset view' }).click();
  await expect(page.locator('.clip-row')).toHaveCount(72);
  await page.keyboard.press('/');
  await expect(page.getByRole('textbox')).toBeFocused();
});

test('desktop accessibility and screenshot', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(
    results.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => ({ target: n.target, message: n.failureSummary })),
    })),
  ).toEqual([]);
  await page.screenshot({ path: 'test-results/desktop.png', fullPage: false });
});

test('mobile and landscape stay within viewport with reduced motion', async ({ page }) => {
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
