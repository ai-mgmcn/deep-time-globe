import { expect, test, type Page } from '@playwright/test';
import { collectProblems, sampleCanvas, waitForEarthView } from './helpers';

/** How many pixels of the globe look like glowing lava (strong orange). */
async function lavaPixels(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        requestAnimationFrame(() => {
          const canvas = document.querySelector('canvas.globe') as HTMLCanvasElement;
          const copy = document.createElement('canvas');
          copy.width = 160;
          copy.height = 100;
          const ctx = copy.getContext('2d')!;
          ctx.drawImage(canvas, 0, 0, 160, 100);
          const { data } = ctx.getImageData(0, 0, 160, 100);
          let count = 0;
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i]!;
            const g = data[i + 1]!;
            const b = data[i + 2]!;
            if (r > 190 && r - b > 130 && g < 215 && g > 25) count++;
          }
          resolve(count);
        });
      }),
  );
}

/** How many pixels of the globe look like ice or snow (bright and a little blue), in the top half and the bottom half. */
async function whitePixels(page: Page): Promise<{ top: number; bottom: number }> {
  return page.evaluate(
    () =>
      new Promise<{ top: number; bottom: number }>((resolve) => {
        requestAnimationFrame(() => {
          const canvas = document.querySelector('canvas.globe') as HTMLCanvasElement;
          const copy = document.createElement('canvas');
          copy.width = 160;
          copy.height = 100;
          const ctx = copy.getContext('2d')!;
          ctx.drawImage(canvas, 0, 0, 160, 100);
          const { data } = ctx.getImageData(0, 0, 160, 100);
          let top = 0;
          let bottom = 0;
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i]!;
            const g = data[i + 1]!;
            const b = data[i + 2]!;
            if (r > 185 && g > 195 && b > 205 && b - r < 45) {
              if (i / 4 < (160 * 100) / 2) top++;
              else bottom++;
            }
          }
          resolve({ top, bottom });
        });
      }),
  );
}

async function openMoment(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name, exact: true }).click();
  await page.waitForTimeout(2500);
}

test('the terrain file is served and the ground changes the picture', async ({ page }) => {
  const problems = collectProblems(page);
  const terrain = page.waitForResponse((response) => response.url().endsWith('/data/relief.bin'));
  await page.goto('/');
  expect((await terrain).status()).toBe(200);
  await waitForEarthView(page);
  await openMoment(page, 'Dinosaur days');
  const withTerrain = await sampleCanvas(page);
  await page.locator('[data-layer="relief"]').click();
  await expect(page.locator('[data-layer="relief"]')).toHaveAttribute('aria-pressed', 'false');
  await page.waitForTimeout(500);
  const flat = await sampleCanvas(page);
  expect(flat.signature).not.toBe(withTerrain.signature);
  expect(problems).toEqual([]);
});

test('Snowball Earth is named and frozen, and the ice goes when the switch is off', async ({ page }) => {
  const problems = collectProblems(page);
  await page.goto('/');
  await waitForEarthView(page);
  await openMoment(page, 'Snowball Earth');
  await expect(page.locator('.climate-tag')).toContainText('Snowball Earth');
  const frozen = await sampleCanvas(page);
  await page.locator('[data-layer="climate"]').click();
  await expect(page.locator('.climate-tag')).toHaveCount(0);
  await page.waitForTimeout(500);
  const thawed = await sampleCanvas(page);
  expect(thawed.signature).not.toBe(frozen.signature);
  await page.locator('[data-layer="climate"]').click();
  await expect(page.locator('.climate-tag')).toContainText('Snowball Earth');
  expect(problems).toEqual([]);
});

test('lava glows on the provinces while they erupt, and only then', async ({ page }) => {
  const problems = collectProblems(page);
  await page.goto('/');
  await waitForEarthView(page);
  await openMoment(page, 'Fire along the seam');
  await expect(page.locator('.climate-tag')).toContainText('Lava floods');
  expect(await lavaPixels(page)).toBeGreaterThan(8);
  await page.locator('[data-layer="climate"]').click();
  await page.waitForTimeout(500);
  expect(await lavaPixels(page)).toBe(0);
  await page.locator('[data-layer="climate"]').click();
  await openMoment(page, 'Dinosaur days');
  await expect(page.locator('.climate-tag')).toHaveCount(0);
  expect(await lavaPixels(page)).toBe(0);
  expect(problems).toEqual([]);
});

test('the story moments name an ice age or a lava flood beside them', async ({ page }) => {
  await page.goto('/');
  await waitForEarthView(page);
  await openMoment(page, 'Forests that became coal');
  await expect(page.locator('.climate-tag')).toContainText('Late Paleozoic');
  await openMoment(page, 'After the dinosaurs');
  await expect(page.locator('.climate-tag')).toContainText('Deccan');
});

test('the other planets are solid: nothing shows through them', async ({ page }) => {
  const problems = collectProblems(page);
  await page.goto('/');
  await waitForEarthView(page);
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await page.waitForFunction(() => document.querySelector('.drift')?.getAttribute('data-view') === 'space', undefined, { timeout: 15_000 });
  await page.waitForTimeout(500);
  const { distinct } = await sampleCanvas(page);
  expect(distinct).toBeGreaterThan(25);
  expect(problems).toEqual([]);
});

test('there is no ice anywhere in a warm time, and the Late Paleozoic ice is in the south only', async ({ page }) => {
  const problems = collectProblems(page);
  await page.goto('/');
  await waitForEarthView(page);
  await openMoment(page, 'Dinosaur days');
  const warm = await whitePixels(page);
  expect(warm.top + warm.bottom).toBeLessThan(25);
  await openMoment(page, 'Forests that became coal');
  const cold = await whitePixels(page);
  expect(cold.bottom).toBeGreaterThan(150);
  expect(cold.top).toBeLessThan(40);
  expect(problems).toEqual([]);
});

test('Snowball Earth shows ice only in patches, not as a band round the world', async ({ page }) => {
  await page.goto('/');
  await waitForEarthView(page);
  await openMoment(page, 'Snowball Earth');
  const { top, bottom } = await whitePixels(page);
  expect(top + bottom).toBeGreaterThan(20);
  // A frozen band would cover a large part of the 16,000 sampled pixels.
  expect(top + bottom).toBeLessThan(1500);
});
