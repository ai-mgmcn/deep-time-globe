import type { Page } from '@playwright/test';

/** Console noise that is not about our code. */
const IGNORED = [/GPU stall/, /GL Driver Message/, /\[vite\]/, /Automatic fallback to software WebGL/];

export function collectProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    const text = message.text();
    if ((message.type() === 'error' || message.type() === 'warning') && !IGNORED.some((re) => re.test(text))) {
      problems.push(`[${message.type()}] ${text}`);
    }
  });
  page.on('pageerror', (error) => problems.push(`[pageerror] ${error.message}`));
  return problems;
}

/** Counts the distinct colours in a grid of pixels sampled from the globe canvas, read inside the frame that drew it. */
export async function sampleCanvas(page: Page): Promise<{ distinct: number; signature: string }> {
  return page.evaluate(
    () =>
      new Promise<{ distinct: number; signature: string }>((resolve) => {
        requestAnimationFrame(() => {
          const canvas = document.querySelector('canvas.globe') as HTMLCanvasElement;
          const copy = document.createElement('canvas');
          copy.width = 64;
          copy.height = 64;
          const ctx = copy.getContext('2d')!;
          ctx.drawImage(canvas, 0, 0, 64, 64);
          const { data } = ctx.getImageData(0, 0, 64, 64);
          const seen = new Set<number>();
          let signature = 0;
          for (let i = 0; i < data.length; i += 4) {
            const key = (data[i]! >> 3) * 1024 + (data[i + 1]! >> 3) * 32 + (data[i + 2]! >> 3);
            seen.add(key);
            signature = (signature * 31 + key) >>> 0;
          }
          resolve({ distinct: seen.size, signature: String(signature) });
        });
      }),
  );
}

/** The app opens in the solar-system view and glides in to Earth; wait until it has arrived. */
export async function waitForEarthView(page: Page): Promise<void> {
  await page.waitForFunction(() => document.querySelector('.drift')?.getAttribute('data-view') === 'earth', undefined, { timeout: 15_000 });
}
