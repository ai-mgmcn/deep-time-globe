import { defineConfig } from '@playwright/test';

const PORT = 5197;

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1280, height: 800 },
    channel: 'chrome',
    launchOptions: {
      // The real GPU is used when there is one. On a machine without a GPU, add
      // '--use-angle=swiftshader' and '--enable-unsafe-swiftshader', but expect only a few frames per second.
      args: ['--ignore-gpu-blocklist', '--js-flags=--expose-gc', '--enable-precise-memory-info'],
    },
  },
  webServer: {
    command: `npx vite --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
