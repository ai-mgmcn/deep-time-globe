import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  // three.js is most of the bundle, and it is needed on the first frame, so one chunk is fine.
  build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 700 },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // main.ts only calls mount(); e2e covers it in a real browser.
      exclude: ['src/main.ts'],
      reporter: ['text', 'html'],
      thresholds: { statements: 95, branches: 95, functions: 95, lines: 95 },
    },
  },
});
