import { defineConfig } from '@playwright/test';

const PORT = Number(process.env.GUIDE_V9_PORT || 4391);
export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.mjs/,
  timeout: 60000,
  fullyParallel: true,
  workers: 3,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'out/results.json' }]],
  outputDir: 'out/artifacts',
  use: { baseURL: `http://127.0.0.1:${PORT}`, timezoneId: 'Asia/Manila', locale: 'en-US', viewport: { width: 390, height: 844 } },
  webServer: { command: 'node serve.mjs', url: `http://127.0.0.1:${PORT}/index.html`, reuseExistingServer: false, timeout: 20000 },
});
