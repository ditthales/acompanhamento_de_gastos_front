import { expect, test } from '@playwright/test';

test('o app pode ser instalado (FE-150)', async ({ page, request, baseURL }) => {
  // Atrás do proxy de produção, um arquivo que faltasse voltaria como o index.html.
  const manifest = await request.get('/manifest.webmanifest');
  if (baseURL?.startsWith('https:')) {
    expect(manifest.headers()['content-type']).toContain('application/manifest+json');
  }
  const { icons } = (await manifest.json()) as { icons: { src: string }[] };
  for (const { src } of icons) {
    expect((await request.get(src)).headers()['content-type'], src).toBe('image/png');
  }

  await page.goto('/entrar');
  const session = await page.context().newCDPSession(page);
  const { url, errors } = await session.send('Page.getAppManifest');
  expect(url).toBe(new URL('/manifest.webmanifest', baseURL).href);
  expect(errors).toEqual([]);
  const { installabilityErrors } = await session.send('Page.getInstallabilityErrors');
  // A janela do teste é anônima, e nela o Chrome nunca instala.
  expect(installabilityErrors.filter((e) => e.errorId !== 'in-incognito')).toEqual([]);
});
