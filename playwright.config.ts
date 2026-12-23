import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const isCI = Boolean(process.env.CI);

/**
 * Teste de ponta a ponta (FE-105): o build de produção do app contra a API real, que já precisa
 * estar no ar em `API_PROXY_TARGET` (padrão: `http://localhost:3000`, a do `docker compose`).
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  forbidOnly: isCI,
  // Sem repetição: um teste que só passa na segunda vez esconde um problema.
  retries: 0,
  reporter: isCI ? [['github'], ['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    actionTimeout: 10_000,
    screenshot: 'only-on-failure',
    video: isCI ? 'retain-on-failure' : 'off',
    trace: isCI ? 'retain-on-failure' : 'off',
  },
  projects: [
    { name: 'computador', use: { ...devices['Desktop Chrome'] } },
    { name: 'celular', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    // `/v1` na mesma origem do app, para o cookie `SameSite=Strict` funcionar como em produção.
    command: `npx vite build && npx vite preview --port ${PORT} --strictPort`,
    // O `/health` passa pelo proxy: só começa com o app e a API de pé.
    url: `http://localhost:${PORT}/health`,
    env: {
      VITE_API_URL: '/',
      VITE_USE_MOCKS: 'false',
      API_PROXY_TARGET: process.env.API_PROXY_TARGET ?? 'http://localhost:3000',
    },
    reuseExistingServer: !isCI,
    timeout: 120_000,
  },
});
