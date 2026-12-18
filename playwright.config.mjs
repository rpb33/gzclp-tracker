import { defineConfig, devices } from '@playwright/test'

const url = 'http://127.0.0.1:4173/gzclp-tracker/'
export default defineConfig({
  testDir: './tests/browser',
  timeout: 45000,
  use: {
    ...devices['Pixel 7'],
    baseURL: url,
    launchOptions: { executablePath: process.env.GZCLP_CHROME || undefined },
  },
  webServer: { command: 'npm run preview', url, reuseExistingServer: !process.env.CI },
})
