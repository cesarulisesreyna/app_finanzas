import { defineConfig, devices } from '@playwright/test';

/**
 * E2E locales: levantan `npm run dev:e2e` (MongoDB en memoria + auth de prueba).
 * El flujo con Clerk real (tests/e2e/clerk.spec.ts) solo corre si existen
 * E2E_BASE_URL y credenciales de un usuario de prueba de Clerk.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  // Un reintento por la carga del servidor de desarrollo; el reporte muestra si hubo reintentos.
  retries: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5174',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'iphone', use: { ...devices['iPhone 13'], browserName: 'chromium' } },
    { name: 'escritorio', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: 'npm run dev:e2e', url: 'http://localhost:5174/api/health', timeout: 180_000, reuseExistingServer: true },
});
