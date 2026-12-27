import { expect } from '@playwright/test';
import { test } from './helpers';

test('o app pode ser instalado (FE-150)', async ({ page, baseURL }) => {
  await page.goto('/entrar');
  // Pela página: o `request` do Playwright não passa pelo endereço trocado do navegador e iria ao site no ar.
  const contentType = (path: string) =>
    page.evaluate(async (url) => (await fetch(url)).headers.get('Content-Type'), path);
  // Atrás do proxy de produção, um arquivo que faltasse voltaria como o index.html.
  if (baseURL?.startsWith('https:')) {
    expect(await contentType('/manifest.webmanifest')).toContain('application/manifest+json');
  }
  expect(await contentType('/icons/apple-touch-icon-180.png')).toBe('image/png');

  const session = await page.context().newCDPSession(page);
  const { url, errors } = await session.send('Page.getAppManifest');
  expect(url).toBe(new URL('/manifest.webmanifest', baseURL).href);
  expect(errors).toEqual([]);
  // Confere o manifesto e baixa os ícones.
  const { installabilityErrors } = await session.send('Page.getInstallabilityErrors');
  // A janela do teste é anônima, e nela o Chrome nunca instala.
  expect(installabilityErrors.filter((e) => e.errorId !== 'in-incognito')).toEqual([]);
});
