import { defineConfig, devices } from '@playwright/test';

const port = 3100;

/**
 * With E2E_SERVER=1 (the server stack running: `docker compose up`), the
 * server tests run, and the page tool tests run once more as "chromium-server"
 * with a 1-byte device limit, so every option goes through the server fallback.
 */
const server = !!process.env.E2E_SERVER;
const serverOnly = /\/server\//;

/**
 * With E2E_ACCOUNTS=1 (the API running with the fake payment provider, see
 * e2e/OPERATIONS.md), only the accounts and billing tests run: they switch the
 * paywall for the whole site, so nothing else may run beside them.
 */
const accounts = !!process.env.E2E_ACCOUNTS;
const accountsOnly = /\/account\//;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: `http://localhost:${port}` },
  testIgnore: accounts ? undefined : server ? accountsOnly : [serverOnly, accountsOnly],
  projects: accounts
    ? [
        {
          name: 'accounts',
          testMatch: /\/account\/.*\.spec\.ts/,
          use: { ...devices['Desktop Chrome'] },
        },
      ]
    : [
        { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
        { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
        { name: 'webkit', use: { ...devices['Desktop Safari'] } },
        { name: 'mobile', use: { ...devices['Pixel 7'] } },
        ...(server
          ? [
              {
                name: 'chromium-server',
                testMatch: /\/tools\/.*\.spec\.ts/,
                use: {
                  ...devices['Desktop Chrome'],
                  storageState: {
                    cookies: [],
                    origins: [
                      {
                        origin: `http://localhost:${port}`,
                        localStorage: [{ name: 'ope.deviceMaxBytes', value: '1' }],
                      },
                    ],
                  },
                },
              },
            ]
          : []),
      ],
  webServer: {
    command: `pnpm start --port ${port}`,
    url: `http://localhost:${port}/en`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
