import { expect, test } from '@playwright/test';
import { collectProblems } from './helpers';

/**
 * Mounts and tears the whole app down again and again in a real browser, with
 * real WebGL, and checks that nothing is left behind.
 */
test('repeated mount and dispose frees the GPU, the heap and the page', async ({ page }) => {
  const problems = collectProblems(page);
  await page.goto('/');
  await expect(page.locator('.panel')).toBeVisible();

  const result = await page.evaluate(async () => {
    const modulePath = '/src/app.ts';
    const { mount } = (await import(/* @vite-ignore */ modulePath)) as typeof import('../src/app');
    const settle = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const heap = () => (performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize;
    const collect = async () => {
      for (let i = 0; i < 3; i++) {
        (window as unknown as { gc: () => void }).gc();
        await new Promise((r) => setTimeout(r, 30));
      }
    };
    const canvasesBefore = document.querySelectorAll('canvas').length;
    const gpuWhileRunning: number[] = [];
    const gpuAfter: Array<{ geometries: number; textures: number }> = [];

    const cycle = async () => {
      const root = document.createElement('div');
      root.style.cssText = 'position:fixed;inset:0;width:800px;height:600px;visibility:hidden';
      document.body.append(root);
      const handle = mount(root, { autoplay: true });
      await handle.ready;
      await settle();
      // Use the newer parts too: tap land to follow it, go to the solar system and back.
      const canvas = root.querySelector('canvas')!;
      for (const [fx = 0.5, fy = 0.5] of [[0.5, 0.5], [0.45, 0.45], [0.55, 0.45]] as number[][]) {
        const init = { clientX: 800 * fx, clientY: 600 * fy, pointerId: 1, bubbles: true };
        canvas.dispatchEvent(new PointerEvent('pointerdown', init));
        canvas.dispatchEvent(new PointerEvent('pointerup', init));
      }
      root.querySelector<HTMLButtonElement>('.space-toggle')?.click();
      await settle();
      root.querySelector<HTMLButtonElement>('.space-toggle')?.click();
      await settle();
      gpuWhileRunning.push(handle.diagnostics().gpu?.geometries ?? -1);
      handle.dispose();
      gpuAfter.push(handle.diagnostics().gpu ?? { geometries: -1, textures: -1 });
      root.remove();
    };

    for (let i = 0; i < 4; i++) await cycle(); // warm up caches and JIT
    await collect();
    const start = heap();
    for (let i = 0; i < 24; i++) await cycle();
    await collect();
    const end = heap();
    return {
      growthMB: (end - start) / 1048576,
      gpuWhileRunning,
      gpuAfter,
      canvasesLeft: document.querySelectorAll('canvas').length - canvasesBefore,
    };
  });

  // Each cycle decodes ~2.5 MB of map data plus meshes; leaking even one in ten would show up here.
  expect(result.growthMB).toBeLessThan(6);
  expect(result.gpuWhileRunning.every((n) => n > 0)).toBe(true);
  expect(result.gpuAfter.every((s) => s.geometries === 0 && s.textures === 0)).toBe(true);
  expect(result.canvasesLeft).toBe(0);
  // Chrome complains in the console once more than ~16 WebGL contexts are alive at the same time.
  expect(problems.filter((p) => /too many|context/i.test(p))).toEqual([]);
  expect(problems).toEqual([]);
});

test('no animation frames keep running after dispose', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.panel')).toBeVisible();
  const result = await page.evaluate(async () => {
    const modulePath = '/src/app.ts';
    const { mount } = (await import(/* @vite-ignore */ modulePath)) as typeof import('../src/app');
    const root = document.createElement('div');
    root.style.cssText = 'position:fixed;inset:0;width:400px;height:300px;visibility:hidden';
    document.body.append(root);
    let requested = 0;
    let cancelled = 0;
    const handle = mount(root, {
      autoplay: true,
      scheduler: {
        request: (callback) => {
          requested += 1;
          return requestAnimationFrame(callback);
        },
        cancel: (id) => {
          cancelled += 1;
          cancelAnimationFrame(id);
        },
      },
    });
    await handle.ready;
    await new Promise((r) => setTimeout(r, 300));
    const whileRunning = requested;
    handle.dispose();
    const atDispose = requested;
    await new Promise((r) => setTimeout(r, 500));
    root.remove();
    return { whileRunning, extraAfterDispose: requested - atDispose, cancelled, running: handle.diagnostics().running };
  });
  expect(result.whileRunning).toBeGreaterThan(5); // it really was drawing
  expect(result.extraAfterDispose).toBe(0); // and it stopped for good
  expect(result.cancelled).toBeGreaterThanOrEqual(1);
  expect(result.running).toBe(false);
});
