import { defineConfig } from '@playwright/test';

// E2E_PORT runs the dev server on another port, so a worktree does not reuse a server started from elsewhere.
const port = Number(process.env.E2E_PORT) || 5199;

// Browser tests for the editor. `npm run test:e2e` starts the dev server if it is not running.
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: true,
  // CI runners are slower and a few timing-sensitive tests can miss there; a real failure fails all three tries
  retries: process.env.CI ? 2 : 0,
  // flaky-summary names the tests that passed only on a retry (and writes them to the GitHub job summary)
  reporter: [['list'], ['./e2e/flaky-summary.ts']],
  globalSetup: './e2e/global-setup.ts',
  use: { baseURL: `http://localhost:${port}`, viewport: { width: 1500, height: 900 }, acceptDownloads: true },
  webServer: { command: `npx vite --port ${port}`, url: `http://localhost:${port}`, reuseExistingServer: true, timeout: 60_000 },
});
