import { defineConfig, devices } from '@playwright/test'

// @types/node is not installed in this project. Declare the single Node global this config reads;
// at runtime Playwright runs in Node, so the real process object is used.
declare const process: { env: Record<string, string | undefined> }

const channel = process.env.CI ? undefined : 'msedge'

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4175/',
    trace: 'on-first-retry',
  },
  webServer: {
    command: 'npm run build && npx vite preview --port 4175 --strictPort',
    url: 'http://localhost:4175/',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  projects: [
    {
      name: 'iphone',
      use: { ...devices['iPhone 13'], browserName: 'chromium', channel },
    },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], channel },
    },
  ],
})
