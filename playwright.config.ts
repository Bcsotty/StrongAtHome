import { defineConfig, devices } from '@playwright/test'

// @types/node is not installed in this project. Declare the single Node global this config reads;
// at runtime Playwright runs in Node, so the real process object is used.
declare const process: { env: Record<string, string | undefined> }

const channel = process.env.CI ? undefined : 'msedge'
const port = process.env.E2E_PORT ?? '4175'
if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
  throw new Error('E2E_PORT must be a port number between 1 and 65535.')
}
const url = `http://localhost:${port}/`

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: url,
    trace: 'on-first-retry',
  },
  webServer: {
    command: `npm run build && npx vite preview --port ${port} --strictPort`,
    url,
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
