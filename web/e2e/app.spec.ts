import { expect, test } from '@playwright/test';
import { collectProblems, sampleCanvas, waitForEarthView } from './helpers';

test('loads, draws a real globe and reports nothing wrong', async ({ page }) => {
  const problems = collectProblems(page);
  await page.goto('/');
  await expect(page.locator('.panel')).toBeVisible();
  await expect(page.locator('.status')).toHaveCount(0);
  await page.waitForTimeout(800);
  const { distinct } = await sampleCanvas(page);
  expect(distinct).toBeGreaterThan(25); // sky, ocean, land, glow: not a blank canvas
  expect(problems).toEqual([]);
});

test('starts by itself, and the clock runs back towards today', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.play')).toHaveText('Pause');
  const first = await page.locator('.age').textContent();
  await page.waitForTimeout(2500);
  const later = await page.locator('.age').textContent();
  expect(later).not.toBe(first);
  const number = (s: string | null) => Number((s ?? '').replace(/\D+/g, ' ').trim().split(' ')[0]);
  expect(number(later)).toBeLessThan(number(first));
});

test('a moment shows that time, and Play moves on from there', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Snowball Earth' }).click();
  await expect(page.locator('.event-title')).toHaveText(/Snowball Earth/i);
  await expect(page.locator('.caution')).toBeVisible();
  await expect(page.locator('.age')).toContainText('700 million');
  await page.waitForTimeout(500);
  expect(await page.locator('.age').textContent()).toContain('700 million');
  await page.getByRole('button', { name: 'Play' }).click();
  await page.waitForTimeout(500);
  const before = await sampleCanvas(page);
  await page.waitForTimeout(4000);
  const after = await sampleCanvas(page);
  expect(after.signature).not.toBe(before.signature);
});

test('a short trip at the fast speed runs all the way to today and offers a replay', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('radio', { name: 'Fast' }).click();
  await page.locator('.slider').fill('30');
  await expect(page.locator('.age')).toHaveText('30 million years ago');
  await expect(page.locator('.play')).toHaveText('Play');
  await page.locator('.play').click();
  await expect(page.locator('.play')).toHaveText('Replay', { timeout: 30_000 });
  await expect(page.locator('.age')).toHaveText('Today');
  await page.locator('.play').click();
  await expect(page.locator('.play')).toHaveText('Pause');
});

test('pause really pauses and speed changes keep the place', async ({ page }) => {
  await page.goto('/');
  await page.locator('.play').click();
  await expect(page.locator('.play')).toHaveText('Resume');
  const frozen = await page.locator('.age').textContent();
  await page.waitForTimeout(1200);
  expect(await page.locator('.age').textContent()).toBe(frozen);
  await page.getByRole('radio', { name: 'Calm' }).click();
  expect(await page.locator('.age').textContent()).toBe(frozen);
  await expect(page.getByRole('radio', { name: 'Calm' })).toHaveAttribute('aria-checked', 'true');
});

test('dragging turns the globe and the wheel zooms it', async ({ page }) => {
  await page.goto('/');
  await waitForEarthView(page);
  await page.locator('.play').click(); // hold time still so only the camera changes
  await page.waitForTimeout(600);
  const before = await sampleCanvas(page);
  await page.mouse.move(640, 300);
  await page.mouse.down();
  await page.mouse.move(520, 340, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const dragged = await sampleCanvas(page);
  expect(dragged.signature).not.toBe(before.signature);
  await page.mouse.move(640, 300);
  await page.mouse.wheel(0, -600);
  await page.waitForTimeout(300);
  expect((await sampleCanvas(page)).signature).not.toBe(dragged.signature);
});

test('the coastline toggle changes the picture', async ({ page }) => {
  await page.goto('/');
  await waitForEarthView(page);
  await page.locator('.play').click();
  await page.waitForTimeout(500);
  const off = await sampleCanvas(page);
  await page.getByRole('button', { name: /today's coastlines/i }).click();
  await page.waitForTimeout(300);
  expect((await sampleCanvas(page)).signature).not.toBe(off.signature);
});

test('works on a phone-sized screen without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const problems = collectProblems(page);
  await page.goto('/');
  await expect(page.locator('.panel')).toBeVisible();
  const layout = await page.evaluate(() => {
    const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      panel: box('.panel').toJSON(),
      play: box('.play').toJSON(),
      readoutBottom: box('.readout').bottom,
      toolbar: box('.toolbar').toJSON(),
      brandBottom: box('.brand h1').bottom,
      width: window.innerWidth,
      height: window.innerHeight,
    };
  });
  expect(layout.overflow).toBeLessThanOrEqual(0);
  expect(layout.panel.left).toBeGreaterThanOrEqual(0);
  expect(layout.panel.right).toBeLessThanOrEqual(layout.width);
  expect(layout.panel.bottom).toBeLessThanOrEqual(layout.height);
  expect(layout.play.right).toBeLessThanOrEqual(layout.width);
  expect(layout.readoutBottom).toBeLessThan(layout.panel.top);
  expect(layout.toolbar.right).toBeLessThanOrEqual(layout.width);
  expect(layout.toolbar.top).toBeGreaterThanOrEqual(layout.brandBottom); // the two pills sit under the title, not on it
  expect(problems).toEqual([]);
});

test('respects a preference for reduced motion', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:5197/');
  await expect(page.locator('.play')).toHaveText('Play');
  await context.close();
});

test('tells the person when the data cannot be loaded, and recovers', async ({ page }) => {
  await page.route('**/data/drift.bin', (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('.status.error')).toContainText('could not be loaded');
  await page.unroute('**/data/drift.bin');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.panel')).toBeVisible();
  await expect(page.locator('.status')).toHaveCount(0);
});

test('keyboard: space plays and pauses', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.play')).toHaveText('Pause');
  await page.locator('body').click({ position: { x: 5, y: 400 } });
  await page.keyboard.press('Space');
  await expect(page.locator('.play')).toHaveText('Resume');
  await page.keyboard.press('Space');
  await expect(page.locator('.play')).toHaveText('Pause');
});

/** Taps points on the globe until `count` pieces of land are followed (open sea does nothing). */
async function followLand(page: import('@playwright/test').Page, count: number): Promise<void> {
  const spots: Array<[number, number]> = [[0.5, 0.43], [0.42, 0.5], [0.58, 0.38], [0.46, 0.62], [0.6, 0.55], [0.36, 0.42], [0.54, 0.3], [0.5, 0.55], [0.4, 0.35], [0.62, 0.45]];
  for (const [fx, fy] of spots) {
    if ((await page.locator('.follow-item').count()) >= count) return;
    await page.mouse.click(1280 * fx, 800 * fy);
    await page.waitForTimeout(150);
  }
  await expect(page.locator('.follow-item')).toHaveCount(count);
}

test('tap land on the globe to follow it, and let it go again', async ({ page }) => {
  const problems = collectProblems(page);
  await page.goto('/');
  await waitForEarthView(page);
  await page.locator('.play').click(); // hold time still
  await expect(page.locator('.follow-hint')).toBeVisible();
  const before = await sampleCanvas(page);
  await followLand(page, 1);
  await expect(page.locator('.follow-count')).toHaveText('Following 1 piece of land');
  await expect(page.locator('.follow-label').first()).toHaveText('Spot 1');
  await expect(page.locator('.follow-hint')).toBeHidden();
  await page.waitForTimeout(1500); // the glow and the dimming ease in
  expect((await sampleCanvas(page)).signature).not.toBe(before.signature);
  await page.getByRole('button', { name: 'Stop following Spot 1' }).click();
  await expect(page.locator('.follow-item')).toHaveCount(0);
  await expect(page.locator('.follow-hint')).toBeVisible();
  expect(problems).toEqual([]);
});

test('follow several pieces at once and clear them all', async ({ page }) => {
  await page.goto('/');
  await waitForEarthView(page);
  await page.locator('.play').click();
  await followLand(page, 3);
  await expect(page.locator('.follow-count')).toHaveText('Following 3 pieces of land');
  await page.getByRole('button', { name: 'Clear all' }).click();
  await expect(page.locator('.follow-item')).toHaveCount(0);
});

test('dragging a tap is not a pick: turning the globe leaves the selection alone', async ({ page }) => {
  await page.goto('/');
  await waitForEarthView(page);
  await page.locator('.play').click();
  await page.mouse.move(400, 400);
  await page.mouse.down();
  await page.mouse.move(520, 440, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('.follow-item')).toHaveCount(0);
});

test('followed land stays followed when time is dragged back, and the card follows the age', async ({ page }) => {
  await page.goto('/');
  await waitForEarthView(page);
  await page.locator('.play').click();
  await followLand(page, 2);
  await expect(page.locator('.follow-moved').first()).toContainText('from where it is today');
  const early = await page.locator('.follow-where').first().textContent();
  await page.locator('.slider').fill('600');
  await expect(page.locator('.follow-item')).toHaveCount(2);
  await expect(page.locator('.follow-where').first()).not.toHaveText(early ?? '');
});

test('followed land is labelled only with a number', async ({ page }) => {
  await page.goto('/');
  await waitForEarthView(page);
  await followLand(page, 1);
  // Nothing on the page uses emoji flags (they are built from regional-indicator symbols).
  const flagCount = await page.evaluate(() => (document.body.innerText.match(/[\u{1F1E6}-\u{1F1FF}]/gu) ?? []).length);
  expect(flagCount).toBe(0);
  expect(await page.locator('.follow-label').allTextContents()).toEqual(expect.arrayContaining([expect.stringMatching(/^Spot \d+$/)]));
});

test('zoom out to the solar system and come back to Earth', async ({ page }) => {
  const problems = collectProblems(page);
  await page.goto('/');
  await waitForEarthView(page);
  await page.locator('.play').click(); // hold time still
  const earth = await sampleCanvas(page);
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await expect(page.locator('.drift')).toHaveAttribute('data-view', 'space', { timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Back to Earth' })).toBeVisible();
  await expect(page.locator('.scale-note')).toBeVisible();
  await expect(page.getByRole('button', { name: /today's coastlines/i })).toBeHidden();
  expect((await sampleCanvas(page)).signature).not.toBe(earth.signature);
  await page.getByRole('button', { name: 'Back to Earth' }).click();
  await expect(page.locator('.drift')).toHaveAttribute('data-view', 'earth', { timeout: 10_000 });
  expect(problems).toEqual([]);
});

test('zooming out past the end of the wheel range leaves Earth for space', async ({ page }) => {
  await page.goto('/');
  await waitForEarthView(page);
  await page.mouse.move(400, 400);
  for (let i = 0; i < 16; i++) {
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(40);
  }
  await expect(page.locator('.drift')).toHaveAttribute('data-view', /moving|space/, { timeout: 5_000 });
});

test('the controls can be tucked away and still play and pause', async ({ page }) => {
  await page.goto('/');
  await waitForEarthView(page);
  await expect(page.locator('.panel-body')).toBeVisible();
  await page.getByRole('button', { name: 'Hide the controls' }).click();
  await expect(page.locator('.panel-body')).toBeHidden();
  await expect(page.locator('.mini-play')).toBeVisible();
  await page.locator('.mini-play').click();
  await expect(page.locator('.mini-play')).toHaveAttribute('aria-label', 'Resume');
  await page.getByRole('button', { name: 'Show the controls' }).click();
  await expect(page.locator('.panel-body')).toBeVisible();
  await expect(page.locator('.play')).toHaveText('Resume');
});

test('on a wide screen the controls sit beside the globe, not on top of it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await waitForEarthView(page);
  const { panel, width } = await page.evaluate(() => ({ panel: document.querySelector('.panel')!.getBoundingClientRect().toJSON(), width: window.innerWidth }));
  expect(panel.left).toBeGreaterThan(width * 0.65); // the globe is centred, about 480px wide
  expect(panel.right).toBeLessThanOrEqual(width);
});

test('the arrow keys turn the globe once it has focus', async ({ page }) => {
  await page.goto('/');
  await waitForEarthView(page);
  await page.locator('.play').click();
  await page.locator('canvas.globe').focus();
  await page.waitForTimeout(300);
  const before = await sampleCanvas(page);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(600);
  expect((await sampleCanvas(page)).signature).not.toBe(before.signature);
});

for (const [name, size] of [
  ['a short phone', { width: 375, height: 667 }],
  ['a short laptop', { width: 1280, height: 560 }],
] as const) {
  test(`the controls stay on the screen on ${name}, with room to scroll inside`, async ({ page }) => {
    await page.setViewportSize(size);
    const problems = collectProblems(page);
    await page.goto('/');
    await expect(page.locator('.panel')).toBeVisible();
    await waitForEarthView(page);
    const box = await page.evaluate(() => {
      const panel = document.querySelector('.panel')!.getBoundingClientRect();
      const body = document.querySelector('.panel-body') as HTMLElement;
      return { top: panel.top, bottom: panel.bottom, height: window.innerHeight, scrolls: getComputedStyle(body).overflowY, overflow: document.documentElement.scrollWidth - window.innerWidth };
    });
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(box.height);
    expect(box.scrolls).toBe('auto');
    expect(box.overflow).toBeLessThanOrEqual(0);
    expect(problems).toEqual([]);
  });
}
